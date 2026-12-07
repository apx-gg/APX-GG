#include "StudioCaptureCheck.h"
#include "StudioCaptureWindow.h"

#include <windows.graphics.capture.interop.h>
#include <windows.graphics.directx.direct3d11.interop.h>
#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.Graphics.Capture.h>
#include <winrt/Windows.Graphics.DirectX.Direct3D11.h>
#include <chrono>
#include <atomic>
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

struct ParentProcess {
    HANDLE handle = nullptr;
    ParentProcess() {
        wchar_t value[16]{};
        const auto count = GetEnvironmentVariableW(L"APX_NATIVE_OWNER_PID", value, ARRAYSIZE(value));
        if (!count || count >= ARRAYSIZE(value)) return;
        wchar_t* end = nullptr;
        const auto pid = std::wcstoul(value, &end, 10);
        if (pid && !*end) {
            handle = OpenProcess(SYNCHRONIZE, FALSE, pid);
            if (!handle) throw Failure{"Open the recording owner process", HRESULT_FROM_WIN32(GetLastError())};
        }
    }
    ~ParentProcess() { if (handle) CloseHandle(handle); }
    bool Exited() const { return handle && WaitForSingleObject(handle, 0) == WAIT_OBJECT_0; }
};
}

std::vector<CaptureMonitor> CaptureMonitors() {
    std::vector<CaptureMonitor> monitors;
    const auto collect = [](HMONITOR monitor, HDC, LPRECT, LPARAM data) -> BOOL {
        MONITORINFOEXW info{};
        info.cbSize = sizeof(info);
        if (!GetMonitorInfoW(monitor, &info)) return TRUE;
        DEVMODEW mode{};
        mode.dmSize = sizeof(mode);
        if (!EnumDisplaySettingsW(info.szDevice, ENUM_CURRENT_SETTINGS, &mode)) return TRUE;
        DISPLAY_DEVICEW physical{};
        physical.cb = sizeof(physical);
        EnumDisplayDevicesW(info.szDevice, 0, &physical, EDD_GET_DEVICE_INTERFACE_NAME);
        auto& entries = *reinterpret_cast<std::vector<CaptureMonitor>*>(data);
        entries.push_back({info.szDevice, physical.DeviceID, monitor, mode.dmPelsWidth, mode.dmPelsHeight,
            mode.dmDisplayFrequency > 1 ? mode.dmDisplayFrequency : 0});
        return TRUE;
    };
    Check(EnumDisplayMonitors(nullptr, nullptr, collect, reinterpret_cast<LPARAM>(&monitors))
        ? S_OK : HRESULT_FROM_WIN32(GetLastError()), "Enumerate attached capture monitors");
    return monitors;
}

LONGLONG CaptureClock() {
    static const auto frequency = [] { LARGE_INTEGER rate{}; QueryPerformanceFrequency(&rate); return rate.QuadPart; }();
    LARGE_INTEGER counter{};
    QueryPerformanceCounter(&counter);
    return counter.QuadPart / frequency * 10'000'000 + counter.QuadPart % frequency * 10'000'000 / frequency;
}

CaptureWindowResult CaptureDiagnosticWindow(ID3D11Device* device,
    const std::function<void(ID3D11Texture2D*, LONGLONG, LONGLONG, bool)>& onFrame, HWND selectedWindow,
    const wchar_t* stopFile, unsigned maximumSeconds, const wchar_t* monitorName, unsigned frameRate) try {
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
    const Window window{selectedWindow || monitorName ? nullptr : CreateWindowExW(WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE, windowClass,
        L"APX Studio native capture test", WS_POPUP, 64, 64, width, height,
        nullptr, nullptr, instance, nullptr)};
    const HWND target = selectedWindow ? selectedWindow : window.handle;
    if (!monitorName && (!IsWindow(target) || (selectedWindow && !IsWindowVisible(target)))) {
        throw Failure{"Open selected capture window", E_INVALIDARG};
    }
    if (window.handle) {
        ShowWindow(window.handle, SW_SHOWNOACTIVATE);
        UpdateWindow(window.handle);
    }

    auto factory = winrt::get_activation_factory<GraphicsCaptureItem, IGraphicsCaptureItemInterop>();
    GraphicsCaptureItem item{nullptr};
    HMONITOR monitor = nullptr;
    std::wstring monitorDevice;
    std::wstring monitorDisplayName;
    if (monitorName) {
        for (const auto& entry : CaptureMonitors()) {
            if (entry.name == monitorName && entry.handle == reinterpret_cast<HMONITOR>(selectedWindow)) {
                monitor = entry.handle;
                monitorDevice = entry.devicePath;
                monitorDisplayName = entry.name;
            }
        }
        if (!monitor) throw Failure{"The selected display is disconnected", HRESULT_FROM_WIN32(ERROR_DEVICE_NOT_CONNECTED)};
        Check(factory->CreateForMonitor(monitor, winrt::guid_of<GraphicsCaptureItem>(), winrt::put_abi(item)),
            "Select the capture display");
    } else {
        Check(factory->CreateForWindow(target, winrt::guid_of<GraphicsCaptureItem>(), winrt::put_abi(item)),
            "Select the capture window");
    }
    auto closed = std::make_shared<std::atomic_bool>(false);
    auto closedSubscription = item.Closed(winrt::auto_revoke, [closed](auto&&, auto&&) { closed->store(true); });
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
    const ParentProcess owner;
    winrt::Windows::Graphics::SizeInt32 pendingSize{};
    unsigned resizeAttempts = 0;
    auto retryResizeAt = steady_clock::time_point{};
    const auto firstFrameDeadline = steady_clock::now() + seconds(3);
    const auto deadline = steady_clock::now() + seconds(maximumSeconds + 2);
    auto checkSourceAt = steady_clock::time_point{};
    auto reconnectUntil = steady_clock::time_point{};
    for (;;) {
        if (stopFile && GetFileAttributesW(stopFile) != INVALID_FILE_ATTRIBUTES) break;
        const auto now = steady_clock::now();
        bool disconnected = false;
        if (monitor && now >= checkSourceAt) {
            MONITORINFOEXW current{};
            current.cbSize = sizeof(current);
            disconnected = !GetMonitorInfoW(monitor, &current) || current.szDevice != monitorDisplayName;
            checkSourceAt = now + seconds(1);
        }
        const bool ownerExited = owner.Exited();
        if (monitor && !ownerExited && (closed->load() || disconnected) && retained && !monitorDevice.empty()
            && reconnectUntil == steady_clock::time_point{}) {
            session.Close();
            pool.Close();
            reconnectUntil = now + seconds(8);
            checkSourceAt = now;
            std::cout << "capture_state=display_reconnecting" << std::endl;
        }
        const bool reconnecting = reconnectUntil != steady_clock::time_point{};
        if (reconnecting && !ownerExited && now < reconnectUntil && now >= checkSourceAt) {
            checkSourceAt = now + milliseconds(500);
            const auto monitors = CaptureMonitors();
            for (const auto& entry : monitors) {
                if (entry.devicePath != monitorDevice) continue;
                GraphicsCaptureItem candidate{nullptr};
                if (FAILED(factory->CreateForMonitor(entry.handle, winrt::guid_of<GraphicsCaptureItem>(), winrt::put_abi(candidate)))) break;
                try {
                    const auto newSize = candidate.Size();
                    auto newPool = Direct3D11CaptureFramePool::CreateFreeThreaded(deviceForCapture,
                        DirectXPixelFormat::B8G8R8A8UIntNormalized, 3, newSize);
                    auto newSession = newPool.CreateCaptureSession(candidate);
                    auto newClosed = std::make_shared<std::atomic_bool>(false);
                    auto newSubscription = candidate.Closed(winrt::auto_revoke, [newClosed](auto&&, auto&&) { newClosed->store(true); });
                    newSession.IsCursorCaptureEnabled(false);
                    newSession.StartCapture();
                    monitor = entry.handle;
                    monitorDisplayName = entry.name;
                    closedSubscription = std::move(newSubscription);
                    item = std::move(candidate);
                    closed = std::move(newClosed);
                    pool = std::move(newPool);
                    session = std::move(newSession);
                    size = newSize;
                    pendingSize = {};
                    resizeAttempts = 0;
                    reconnectUntil = {};
                    disconnected = false;
                    std::cout << "capture_state=display_reconnected" << std::endl;
                } catch (const winrt::hresult_error&) { /* Retry when WGC can reopen this monitor. */ }
                break;
            }
        }
        const bool awaitingDisplay = reconnectUntil != steady_clock::time_point{} && now < reconnectUntil;
        const bool reconnectExpired = reconnectUntil != steady_clock::time_point{} && !awaitingDisplay;
        if (ownerExited || (!awaitingDisplay && (closed->load() || disconnected || reconnectExpired))
            || (!monitorName && !IsWindow(target))) {
            result.sourceClosed = true;
            const char* state = monitorName ? "display_disconnected" : "source_closed";
            if (ownerExited) state = "owner_exited";
            std::cout << "capture_state=" << state << std::endl;
            break;
        }
        if (now >= deadline) break;
        if (!retained && now >= firstFrameDeadline) throw Failure{"Wait for the first capture frame", HRESULT_FROM_WIN32(WAIT_TIMEOUT)};
        const bool isMinimized = !monitorName && IsIconic(target) != FALSE;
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
        if (!awaitingDisplay && pendingSize.Width > 0 && !minimized && now >= retryResizeAt) {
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
        auto frame = awaitingDisplay || pendingSize.Width > 0 ? Direct3D11CaptureFrame{nullptr} : pool.TryGetNextFrame();
        if (frame && !minimized) {
            const auto content = frame.ContentSize();
            if (content.Width > 0 && content.Height > 0 && (content.Width != size.Width || content.Height != size.Height)) {
                frame.Close();
                pendingSize = content;
                retryResizeAt = now;
                std::cout << "capture_state=recovering_resize; width=" << content.Width << "; height=" << content.Height << std::endl;
            } else if (content.Width > 0 && content.Height > 0 && frame.SystemRelativeTime().count() > lastTime &&
                (frameRate == 60 || epoch < 0 || CaptureClock() - epoch >= nextTick * 10'000'000 / frameRate)) {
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
            const auto currentTick = elapsed * frameRate / 10'000'000;
            if (currentTick >= nextTick) {
                if (!fresh) ++result.heldFrames;
                onFrame(retained.get(), (currentTick * 10'000'000 + frameRate - 1) / frameRate, epoch, fresh);
                nextTick = currentTick + 1;
                fresh = false;
            }
        }
        if (frameRate == 60) timer.Wait();
        else std::this_thread::sleep_for(milliseconds(16));
    }
    if (reconnectUntil == steady_clock::time_point{}) {
        session.Close();
        pool.Close();
    }
    return result;
} catch (const winrt::hresult_error& error) {
    throw Failure{"Initialize or read Windows Graphics Capture", error.code()};
}
