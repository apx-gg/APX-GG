#include "StudioCaptureCheck.h"
#include "StudioCaptureWindow.h"

#include <windows.graphics.capture.interop.h>
#include <windows.graphics.directx.direct3d11.interop.h>
#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.Graphics.Capture.h>
#include <winrt/Windows.Graphics.DirectX.Direct3D11.h>
#include <chrono>
#include <iostream>
#include <thread>

using namespace std::chrono;
using namespace winrt::Windows::Graphics::Capture;
using namespace winrt::Windows::Graphics::DirectX;
using namespace winrt::Windows::Graphics::DirectX::Direct3D11;

namespace {
constexpr wchar_t windowClass[] = L"APXStudioCaptureDiagnostic";
constexpr int width = 960;
constexpr int height = 540;

LRESULT CALLBACK DiagnosticWindowProc(HWND window, UINT message, WPARAM wparam, LPARAM lparam) {
    if (message == WM_PAINT) {
        PAINTSTRUCT paint{};
        HDC canvas = BeginPaint(window, &paint);
        RECT bounds{};
        GetClientRect(window, &bounds);
        const auto elapsed = GetTickCount64();
        const COLORREF colors[] = { RGB(132, 18, 37), RGB(20, 98, 157), RGB(38, 120, 62) };
        HBRUSH background = CreateSolidBrush(colors[(elapsed / 700) % 3]);
        FillRect(canvas, &bounds, background);
        DeleteObject(background);
        const auto x = static_cast<LONG>((elapsed / 3) % (width - 100));
        RECT marker{x, 90, x + 100, 450};
        FillRect(canvas, &marker, static_cast<HBRUSH>(GetStockObject(WHITE_BRUSH)));
        EndPaint(window, &paint);
        return 0;
    }
    return DefWindowProcW(window, message, wparam, lparam);
}

struct Window {
    HWND handle;
    ~Window() { if (IsWindow(handle)) DestroyWindow(handle); }
};

struct CaptureTimer {
    HANDLE handle = CreateWaitableTimerExW(nullptr, nullptr, CREATE_WAITABLE_TIMER_HIGH_RESOLUTION, TIMER_ALL_ACCESS);
    ~CaptureTimer() { if (handle) CloseHandle(handle); }
    void Wait() const {
        LARGE_INTEGER until{};
        until.QuadPart = -10'000;
        if (handle && SetWaitableTimer(handle, &until, 0, nullptr, nullptr, FALSE)) WaitForSingleObject(handle, 20);
        else std::this_thread::sleep_for(milliseconds(1));
    }
};
}

LONGLONG CaptureClock() {
    static const auto frequency = [] { LARGE_INTEGER rate{}; QueryPerformanceFrequency(&rate); return rate.QuadPart; }();
    LARGE_INTEGER counter{};
    QueryPerformanceCounter(&counter);
    return counter.QuadPart / frequency * 10'000'000 + counter.QuadPart % frequency * 10'000'000 / frequency;
}

CaptureWindowResult CaptureDiagnosticWindow(ID3D11Device* device,
    const std::function<void(ID3D11Texture2D*, LONGLONG, LONGLONG, bool)>& onFrame, HWND selectedWindow,
    const wchar_t* stopFile, unsigned maximumSeconds) try {
    if (!GraphicsCaptureSession::IsSupported()) throw Failure{"Check Windows Graphics Capture availability", E_NOTIMPL};
    const HINSTANCE instance = GetModuleHandleW(nullptr);
    WNDCLASSW description{};
    description.lpfnWndProc = DiagnosticWindowProc;
    description.hInstance = instance;
    description.lpszClassName = windowClass;
    const auto registered = RegisterClassW(&description);
    if (!registered && GetLastError() != ERROR_CLASS_ALREADY_EXISTS) {
        throw Failure{"Register diagnostic window", HRESULT_FROM_WIN32(GetLastError())};
    }
    const Window window{selectedWindow ? nullptr : CreateWindowExW(WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE, windowClass,
        L"APX Studio native capture test", WS_POPUP, 64, 64, width, height,
        nullptr, nullptr, instance, nullptr)};
    const HWND target = selectedWindow ? selectedWindow : window.handle;
    if (!IsWindow(target) || (selectedWindow && !IsWindowVisible(target))) throw Failure{"Open selected capture window", E_INVALIDARG};
    if (window.handle) {
        ShowWindow(window.handle, SW_SHOWNOACTIVATE);
        UpdateWindow(window.handle);
    }

    auto factory = winrt::get_activation_factory<GraphicsCaptureItem, IGraphicsCaptureItemInterop>();
    GraphicsCaptureItem item{nullptr};
    Check(factory->CreateForWindow(target, winrt::guid_of<GraphicsCaptureItem>(), winrt::put_abi(item)),
        "Select the capture window");
    winrt::com_ptr<IInspectable> runtimeDevice;
    winrt::com_ptr<IDXGIDevice> dxgi;
    Check(device->QueryInterface(__uuidof(IDXGIDevice), dxgi.put_void()), "Get DXGI capture device");
    Check(CreateDirect3D11DeviceFromDXGIDevice(dxgi.get(), runtimeDevice.put()), "Create Windows Graphics Capture device");
    const auto deviceForCapture = runtimeDevice.as<IDirect3DDevice>();
    auto size = item.Size();
    auto pool = Direct3D11CaptureFramePool::CreateFreeThreaded(deviceForCapture,
        DirectXPixelFormat::B8G8R8A8UIntNormalized, 3, size);
    auto session = pool.CreateCaptureSession(item);
    session.IsCursorCaptureEnabled(false);
    session.StartCapture();

    CaptureWindowResult result{};
    auto nextPaint = steady_clock::now();
    winrt::com_ptr<ID3D11DeviceContext> context;
    device->GetImmediateContext(context.put());
    winrt::com_ptr<ID3D11Texture2D> retained;
    LONGLONG epoch = -1;
    LONGLONG lastTime = -1;
    LONGLONG nextTick = 0;
    bool fresh = false;
    bool minimized = false;
    const CaptureTimer timer;
    winrt::Windows::Graphics::SizeInt32 pendingSize{};
    unsigned resizeAttempts = 0;
    auto retryResizeAt = steady_clock::time_point{};
    const auto firstFrameDeadline = steady_clock::now() + seconds(3);
    const auto deadline = steady_clock::now() + seconds(maximumSeconds + 2);
    for (;;) {
        if (stopFile && GetFileAttributesW(stopFile) != INVALID_FILE_ATTRIBUTES) break;
        const auto now = steady_clock::now();
        if (!IsWindow(target)) {
            result.sourceClosed = true;
            std::cout << "capture_state=source_closed" << std::endl;
            break;
        }
        if (now >= deadline) break;
        if (!retained && now >= firstFrameDeadline) throw Failure{"Wait for the first capture frame", HRESULT_FROM_WIN32(WAIT_TIMEOUT)};
        const bool isMinimized = IsIconic(target) != FALSE;
        if (minimized != isMinimized) {
            minimized = isMinimized;
            std::cout << "capture_state=" << (minimized ? "holding_minimized" : "awaiting_restored_frame") << std::endl;
        }
        if (window.handle && now >= nextPaint) {
            RedrawWindow(window.handle, nullptr, nullptr, RDW_INVALIDATE | RDW_UPDATENOW);
            nextPaint = now + milliseconds(8);
        }
        MSG message{};
        while (PeekMessageW(&message, nullptr, 0, 0, PM_REMOVE)) DispatchMessageW(&message);
        if (pendingSize.Width > 0 && !minimized && now >= retryResizeAt) {
            try {
                pool.Recreate(deviceForCapture, DirectXPixelFormat::B8G8R8A8UIntNormalized, 3, pendingSize);
                if (size.Width != pendingSize.Width || size.Height != pendingSize.Height) ++result.resizes;
                size = pendingSize;
                pendingSize = {};
                resizeAttempts = 0;
            } catch (const winrt::hresult_error& error) {
                const auto removed = device->GetDeviceRemovedReason();
                if (FAILED(removed)) throw Failure{"The capture graphics device was removed", removed};
                if (++resizeAttempts >= 3) throw Failure{"Recreate capture pool after three attempts", error.code()};
                retryResizeAt = now + milliseconds(250);
            }
        }
        auto frame = pendingSize.Width > 0 ? Direct3D11CaptureFrame{nullptr} : pool.TryGetNextFrame();
        if (frame && !minimized) {
            const auto content = frame.ContentSize();
            if (content.Width > 0 && content.Height > 0 && (content.Width != size.Width || content.Height != size.Height)) {
                frame.Close();
                pendingSize = content;
                retryResizeAt = now;
                std::cout << "capture_state=recovering_resize; width=" << content.Width << "; height=" << content.Height << std::endl;
            } else if (content.Width > 0 && content.Height > 0 && frame.SystemRelativeTime().count() > lastTime) {
                const auto surface = frame.Surface().as<::Windows::Graphics::DirectX::Direct3D11::IDirect3DDxgiInterfaceAccess>();
                winrt::com_ptr<ID3D11Texture2D> texture;
                Check(surface->GetInterface(__uuidof(ID3D11Texture2D), texture.put_void()), "Get native capture texture");
                D3D11_TEXTURE2D_DESC textureDescription{};
                texture->GetDesc(&textureDescription);
                auto desired = textureDescription;
                desired.Width = static_cast<UINT>(size.Width);
                desired.Height = static_cast<UINT>(size.Height);
                if (textureDescription.Width >= desired.Width && textureDescription.Height >= desired.Height) {
                    D3D11_TEXTURE2D_DESC previous{};
                    if (retained) retained->GetDesc(&previous);
                    if (previous.Width != desired.Width || previous.Height != desired.Height) {
                        winrt::com_ptr<ID3D11Texture2D> replacement;
                        Check(device->CreateTexture2D(&desired, nullptr, replacement.put()), "Allocate retained GPU frame");
                        retained = std::move(replacement);
                    }
                    const D3D11_BOX visible{0, 0, 0, desired.Width, desired.Height, 1};
                    context->CopySubresourceRegion(retained.get(), 0, 0, 0, 0, texture.get(), 0, &visible);
                    if (epoch < 0) epoch = CaptureClock();
                    lastTime = frame.SystemRelativeTime().count();
                    fresh = true;
                    ++result.frames;
                }
            }
        } else {
            ++result.emptyPolls;
        }
        if (epoch >= 0) {
            const auto elapsed = CaptureClock() - epoch;
            if (elapsed >= static_cast<LONGLONG>(maximumSeconds) * 10'000'000LL) break;
            const auto currentTick = elapsed * 60 / 10'000'000;
            if (currentTick >= nextTick) {
                if (!fresh) ++result.heldFrames;
                onFrame(retained.get(), (currentTick * 10'000'000 + 59) / 60, epoch, fresh);
                nextTick = currentTick + 1;
                fresh = false;
            }
        }
        timer.Wait();
    }
    session.Close();
    pool.Close();
    return result;
} catch (const winrt::hresult_error& error) {
    throw Failure{"Initialize or read Windows Graphics Capture", error.code()};
}
