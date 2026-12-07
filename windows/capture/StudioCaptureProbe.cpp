#include "StudioCaptureCheck.h"
#include "StudioCaptureWindow.h"
#include "StudioCaptureAudio.h"
#include <d3d11.h>
#include <dxgi1_2.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mftransform.h>
#include <wrl/client.h>
#include <iostream>
#include <string_view>

using Microsoft::WRL::ComPtr;

void EncodeTest(const wchar_t* destination);
void PreviewCaptureSource(HWND window, const wchar_t* stopFile, const wchar_t* monitor);
void EncodeCaptureWindow(const wchar_t* destination, HWND window, const wchar_t* stopFile, unsigned maximumSeconds,
    const wchar_t* monitor = nullptr);
void OfflineExport(const wchar_t* source, const wchar_t* destination);

struct MediaFoundation {
    MediaFoundation() {
        Check(CoInitializeEx(nullptr, COINIT_MULTITHREADED), "COM initialization");
        const auto result = MFStartup(MF_VERSION);
        if (FAILED(result)) {
            CoUninitialize();
            Check(result, "Media Foundation startup");
        }
    }

    ~MediaFoundation() {
        MFShutdown();
        CoUninitialize();
    }
};

struct ActivationList {
    IMFActivate** entries = nullptr;
    UINT32 count = 0;

    ~ActivationList() {
        for (UINT32 index = 0; index < count; ++index) entries[index]->Release();
        CoTaskMemFree(entries);
    }
};

static void ProbeEncoder(const wchar_t* codec, const GUID& subtype) {
    const MFT_REGISTER_TYPE_INFO output{MFMediaType_Video, subtype};
    ActivationList candidates;
    Check(MFTEnumEx(MFT_CATEGORY_VIDEO_ENCODER, MFT_ENUM_FLAG_HARDWARE | MFT_ENUM_FLAG_SORTANDFILTER,
        nullptr, &output, &candidates.entries, &candidates.count), "Hardware encoder enumeration");
    std::wcout << codec << L": " << candidates.count << L" hardware transform(s)\n";
    for (UINT32 index = 0; index < candidates.count; ++index) {
        auto* activation = candidates.entries[index];
        wchar_t* name = nullptr;
        activation->GetAllocatedString(MFT_FRIENDLY_NAME_Attribute, &name, nullptr);
        std::wcout << L"  " << (name ? name : L"Unnamed transform");
        CoTaskMemFree(name);
        ComPtr<IMFTransform> transform;
        const auto result = activation->ActivateObject(IID_PPV_ARGS(&transform));
        UINT32 d3dAware = 0;
        if (SUCCEEDED(result)) {
            ComPtr<IMFAttributes> attributes;
            if (SUCCEEDED(transform->GetAttributes(&attributes))) attributes->GetUINT32(MF_SA_D3D11_AWARE, &d3dAware);
        }
        std::wcout << L" | activation=0x" << std::hex << static_cast<unsigned long>(result) << std::dec
            << L" | D3D11-aware=" << d3dAware << L'\n';
        transform.Reset();
        if (SUCCEEDED(result)) activation->ShutdownObject();
    }
}

static void ProbeDesktop() {
    ComPtr<IDXGIFactory1> factory;
    Check(CreateDXGIFactory1(IID_PPV_ARGS(&factory)), "DXGI factory creation");
    for (UINT adapterIndex = 0;; ++adapterIndex) {
        ComPtr<IDXGIAdapter1> adapter;
        const auto result = factory->EnumAdapters1(adapterIndex, &adapter);
        if (result == DXGI_ERROR_NOT_FOUND) break;
        Check(result, "DXGI adapter enumeration");
        for (UINT outputIndex = 0;; ++outputIndex) {
            ComPtr<IDXGIOutput> output;
            const auto enumerated = adapter->EnumOutputs(outputIndex, &output);
            if (enumerated == DXGI_ERROR_NOT_FOUND) break;
            Check(enumerated, "DXGI output enumeration");
            DXGI_OUTPUT_DESC outputDescription{};
            Check(output->GetDesc(&outputDescription), "DXGI output description");
            if (!outputDescription.AttachedToDesktop) continue;
            DXGI_ADAPTER_DESC1 adapterDescription{};
            Check(adapter->GetDesc1(&adapterDescription), "DXGI adapter description");
            ComPtr<ID3D11Device> device;
            Check(D3D11CreateDevice(adapter.Get(), D3D_DRIVER_TYPE_UNKNOWN, nullptr, D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                nullptr, 0, D3D11_SDK_VERSION, &device, nullptr, nullptr), "D3D11 display-adapter device creation");
            ComPtr<IDXGIOutput1> duplicable;
            Check(output.As(&duplicable), "DXGI duplication interface");
            ComPtr<IDXGIOutputDuplication> duplicator;
            Check(duplicable->DuplicateOutput(device.Get(), &duplicator), "Desktop duplication");
            DXGI_OUTDUPL_FRAME_INFO frame{};
            ComPtr<IDXGIResource> resource;
            Check(duplicator->AcquireNextFrame(2500, &frame, &resource), "Acquire desktop frame");
            ComPtr<ID3D11Texture2D> texture;
            const auto textureResult = resource.As(&texture);
            D3D11_TEXTURE2D_DESC description{};
            if (SUCCEEDED(textureResult)) texture->GetDesc(&description);
            texture.Reset();
            resource.Reset();
            Check(duplicator->ReleaseFrame(), "Release desktop frame");
            Check(textureResult, "Desktop frame texture");
            std::wcout << L"DXGI frame: " << description.Width << L" x " << description.Height
                << L" on " << adapterDescription.Description << L"; no CPU mapping or file output\n";
            return;
        }
    }
    throw Failure{"Find an attached DXGI display", DXGI_ERROR_NOT_FOUND};
}

int wmain(int argc, wchar_t** argv) {
    const auto mode = argc > 1 ? std::wstring_view(argv[1]) : std::wstring_view{};
    try {
        if (mode == L"--encoders" && argc == 2) {
            const MediaFoundation mediaFoundation;
            ProbeEncoder(L"H.264", MFVideoFormat_H264);
            ProbeEncoder(L"HEVC", MFVideoFormat_HEVC);
            ProbeEncoder(L"AV1", MFVideoFormat_AV1);
        } else if (mode == L"--display-frame" && argc == 2) {
            ProbeDesktop();
        } else if (mode == L"--monitors" && argc == 2) {
            for (const auto& monitor : CaptureMonitors()) {
                std::wcout << monitor.name << L'\t' << reinterpret_cast<UINT_PTR>(monitor.handle) << L'\t'
                    << monitor.width << L'\t' << monitor.height << L'\t' << monitor.refreshRate << L'\n';
            }
        } else if (mode == L"--audio-endpoints" && argc == 2) {
            const MediaFoundation mediaFoundation;
            PrintAudioEndpoints();
        } else if (mode == L"--encode-test" && argc == 3) {
            const auto output = std::wstring_view(argv[2]);
            if (output.size() < 4 || output.substr(output.size() - 4) != L".mp4") return 2;
            const MediaFoundation mediaFoundation;
            EncodeTest(argv[2]);
        } else if (mode == L"--offline-export" && argc == 4) {
            const auto output = std::wstring_view(argv[3]);
            if (output.size() < 4 || output.substr(output.size() - 4) != L".mp4") return 2;
            const MediaFoundation mediaFoundation;
            OfflineExport(argv[2], argv[3]);
        } else if (mode == L"--window-encode-test" && argc == 3) {
            const auto output = std::wstring_view(argv[2]);
            if (output.size() < 4 || output.substr(output.size() - 4) != L".mp4") return 2;
            const MediaFoundation mediaFoundation;
            EncodeCaptureWindow(argv[2], nullptr, nullptr, 5);
        } else if ((mode == L"--preview-window" || mode == L"--preview-display") && argc == 4) {
            wchar_t* end = nullptr;
            const auto handle = std::wcstoull(argv[2], &end, 10);
            if (!handle || (mode == L"--preview-window" ? *end != L'\0' : *end != L':')) return 2;
            const MediaFoundation mediaFoundation;
            PreviewCaptureSource(reinterpret_cast<HWND>(static_cast<UINT_PTR>(handle)), argv[3], mode == L"--preview-display" ? end + 1 : nullptr);
        } else if ((mode == L"--record-window" || mode == L"--record-display") && argc == 6) {
            wchar_t* end = nullptr;
            const auto handle = std::wcstoull(argv[2], &end, 10);
            if (!handle || (mode == L"--record-window" ? *end != L'\0' : *end != L':')) return 2;
            const auto* monitor = mode == L"--record-display" ? end + 1 : nullptr;
            const auto limit = std::wcstoul(argv[5], &end, 10);
            if (!limit || limit > 24 * 3600 || *end || !std::wstring_view(argv[3]).ends_with(L".mp4")) return 2;
            const MediaFoundation mediaFoundation;
            EncodeCaptureWindow(argv[3], reinterpret_cast<HWND>(static_cast<UINT_PTR>(handle)), argv[4], limit,
                monitor);
        } else {
            std::wcerr << L"Usage: StudioCaptureProbe.exe --encoders | --monitors | --display-frame | --encode-test <new-file.mp4> | --window-encode-test <new-file.mp4> | --offline-export <source.mp4> <new-file.mp4> | --record-window <HWND> <new-file.mp4> <stop-file> <max-seconds> | --record-display <device> <new-file.mp4> <stop-file> <max-seconds>\n";
            return 2;
        }
        return 0;
    } catch (const Failure& error) {
        std::cerr << error.operation << " failed (HRESULT 0x" << std::hex << static_cast<unsigned long>(error.code) << ")\n";
        return 1;
    }
}
