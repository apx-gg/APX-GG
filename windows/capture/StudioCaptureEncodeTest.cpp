#include "StudioCaptureCheck.h"
#include "StudioCaptureWindow.h"
#include "StudioCaptureAudio.h"

#include <d3d11_4.h>
#include <dxgi1_2.h>
#include <mfapi.h>
#include <mferror.h>
#include <mfidl.h>
#include <mfreadwrite.h>
#include <wrl/client.h>
#include <algorithm>
#include <chrono>
#include <iostream>
#include <string>
#include <thread>

using Microsoft::WRL::ComPtr;
using namespace std::chrono;

namespace {
constexpr UINT width = 1920;
constexpr UINT height = 1080;
constexpr UINT fps = 60;
constexpr UINT frames = 300;

struct GpuVideoConverter {
    ComPtr<ID3D11VideoDevice> videoDevice;
    ComPtr<ID3D11VideoContext> videoContext;
    ComPtr<ID3D11VideoProcessorEnumerator> enumerator;
    ComPtr<ID3D11VideoProcessor> processor;
    UINT inputWidth = 0;
    UINT inputHeight = 0;

    void Initialize(ID3D11Device* device, ID3D11DeviceContext* context, UINT sourceWidth, UINT sourceHeight);
    void Convert(ID3D11Texture2D* bgra, ID3D11Texture2D* nv12, UINT subresource = 0);
};

void GpuVideoConverter::Initialize(ID3D11Device* device, ID3D11DeviceContext* context, UINT sourceWidth, UINT sourceHeight) {
    Check(device->QueryInterface(IID_PPV_ARGS(&videoDevice)), "D3D11 video device");
    Check(context->QueryInterface(IID_PPV_ARGS(&videoContext)), "D3D11 video context");
    D3D11_VIDEO_PROCESSOR_CONTENT_DESC content{};
    content.InputFrameFormat = D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE;
    content.InputWidth = sourceWidth;
    content.InputHeight = sourceHeight;
    content.OutputWidth = width;
    content.OutputHeight = height;
    content.InputFrameRate = content.OutputFrameRate = {fps, 1};
    content.Usage = D3D11_VIDEO_USAGE_PLAYBACK_NORMAL;
    Check(videoDevice->CreateVideoProcessorEnumerator(&content, &enumerator), "Enumerate GPU video processing formats");
    UINT inputFlags = 0;
    UINT outputFlags = 0;
    Check(enumerator->CheckVideoProcessorFormat(DXGI_FORMAT_B8G8R8A8_UNORM, &inputFlags), "BGRA format support");
    Check(enumerator->CheckVideoProcessorFormat(DXGI_FORMAT_NV12, &outputFlags), "NV12 format support");
    if (!(inputFlags & D3D11_VIDEO_PROCESSOR_FORMAT_SUPPORT_INPUT) || !(outputFlags & D3D11_VIDEO_PROCESSOR_FORMAT_SUPPORT_OUTPUT)) {
        Check(MF_E_INVALIDMEDIATYPE, "GPU BGRA to NV12 conversion");
    }
    Check(videoDevice->CreateVideoProcessor(enumerator.Get(), 0, &processor), "Create GPU video processor");
    inputWidth = sourceWidth;
    inputHeight = sourceHeight;
    const LONG fittedWidth = static_cast<LONG>(std::max<UINT64>(1, std::min<UINT64>(width, static_cast<UINT64>(sourceWidth) * height / sourceHeight)));
    const LONG fittedHeight = static_cast<LONG>(std::max<UINT64>(1, std::min<UINT64>(height, static_cast<UINT64>(sourceHeight) * width / sourceWidth)));
    const LONG left = (static_cast<LONG>(width) - fittedWidth) / 2;
    const LONG top = (static_cast<LONG>(height) - fittedHeight) / 2;
    const RECT fit{left, top, left + fittedWidth, top + fittedHeight};
    videoContext->VideoProcessorSetStreamDestRect(processor.Get(), 0, TRUE, &fit);
}

void GpuVideoConverter::Convert(ID3D11Texture2D* bgra, ID3D11Texture2D* nv12, UINT subresource) {
    D3D11_TEXTURE2D_DESC description{};
    nv12->GetDesc(&description);
    D3D11_VIDEO_PROCESSOR_INPUT_VIEW_DESC inputDescription{};
    inputDescription.ViewDimension = D3D11_VPIV_DIMENSION_TEXTURE2D;
    D3D11_VIDEO_PROCESSOR_OUTPUT_VIEW_DESC outputDescription{};
    if (description.ArraySize > 1) {
        outputDescription.ViewDimension = D3D11_VPOV_DIMENSION_TEXTURE2DARRAY;
        outputDescription.Texture2DArray.FirstArraySlice = subresource;
        outputDescription.Texture2DArray.ArraySize = 1;
    } else outputDescription.ViewDimension = D3D11_VPOV_DIMENSION_TEXTURE2D;
    ComPtr<ID3D11VideoProcessorInputView> input;
    ComPtr<ID3D11VideoProcessorOutputView> output;
    Check(videoDevice->CreateVideoProcessorInputView(bgra, enumerator.Get(), &inputDescription, &input), "Bind BGRA processor input");
    Check(videoDevice->CreateVideoProcessorOutputView(nv12, enumerator.Get(), &outputDescription, &output), "Bind NV12 processor output");
    D3D11_VIDEO_PROCESSOR_STREAM stream{};
    stream.Enable = TRUE;
    stream.pInputSurface = input.Get();
    Check(videoContext->VideoProcessorBlt(processor.Get(), output.Get(), 0, 1, &stream), "GPU BGRA to NV12 conversion");
}

ComPtr<ID3D11Texture2D> CreateTestSurface(ID3D11Device* device, ID3D11DeviceContext* context) {
    D3D11_TEXTURE2D_DESC description{};
    description.Width = width;
    description.Height = height;
    description.MipLevels = 1;
    description.ArraySize = 1;
    description.Format = DXGI_FORMAT_B8G8R8A8_UNORM;
    description.SampleDesc.Count = 1;
    description.Usage = D3D11_USAGE_DEFAULT;
    description.BindFlags = D3D11_BIND_RENDER_TARGET;
    ComPtr<ID3D11Texture2D> bgra;
    Check(device->CreateTexture2D(&description, nullptr, &bgra), "Create GPU color surface");
    ComPtr<ID3D11RenderTargetView> target;
    Check(device->CreateRenderTargetView(bgra.Get(), nullptr, &target), "Create GPU render target");
    const float color[]{.70f, .15f, .25f, 1.0f};
    context->ClearRenderTargetView(target.Get(), color);
    description.Format = DXGI_FORMAT_NV12;
    ComPtr<ID3D11Texture2D> nv12;
    Check(device->CreateTexture2D(&description, nullptr, &nv12), "Create NV12 GPU surface");
    GpuVideoConverter converter;
    converter.Initialize(device, context, width, height);
    converter.Convert(bgra.Get(), nv12.Get());
    return nv12;
}

ComPtr<IMFMediaType> VideoType(const GUID& subtype) {
    ComPtr<IMFMediaType> type;
    Check(MFCreateMediaType(&type), "Create video media type");
    Check(type->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Video), "Set video major type");
    Check(type->SetGUID(MF_MT_SUBTYPE, subtype), "Set video subtype");
    Check(MFSetAttributeSize(type.Get(), MF_MT_FRAME_SIZE, width, height), "Set frame size");
    Check(MFSetAttributeRatio(type.Get(), MF_MT_FRAME_RATE, fps, 1), "Set frame rate");
    Check(MFSetAttributeRatio(type.Get(), MF_MT_PIXEL_ASPECT_RATIO, 1, 1), "Set pixel aspect ratio");
    Check(type->SetUINT32(MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive), "Set progressive scan");
    return type;
}
void CreateCaptureDevice(ComPtr<ID3D11Device>& device, ComPtr<ID3D11DeviceContext>& context) {
    Check(D3D11CreateDevice(nullptr, D3D_DRIVER_TYPE_HARDWARE, nullptr,
        D3D11_CREATE_DEVICE_BGRA_SUPPORT | D3D11_CREATE_DEVICE_VIDEO_SUPPORT,
        nullptr, 0, D3D11_SDK_VERSION, &device, nullptr, &context), "Create hardware D3D11 device");
    ComPtr<ID3D11Multithread> multithread;
    Check(context.As(&multithread), "D3D11 context synchronization interface");
    multithread->SetMultithreadProtected(TRUE);
}

ComPtr<IMFDXGIDeviceManager> CreateDeviceManager(ID3D11Device* device) {
    UINT resetToken = 0;
    ComPtr<IMFDXGIDeviceManager> manager;
    Check(MFCreateDXGIDeviceManager(&resetToken, &manager), "Create Media Foundation DXGI device manager");
    Check(manager->ResetDevice(device, resetToken), "Bind GPU to Media Foundation");
    return manager;
}

struct CaptureSink {
    ComPtr<IMFByteStream> bytes;
    ComPtr<IMFSinkWriter> writer;
    DWORD index = 0;
};

CaptureSink OpenCaptureSink(IMFDXGIDeviceManager* manager, const wchar_t* destination, StudioCaptureAudio* audio = nullptr) {
    ComPtr<IMFAttributes> settings;
    Check(MFCreateAttributes(&settings, 4), "Create MP4 writer settings");
    Check(settings->SetUnknown(MF_SINK_WRITER_D3D_MANAGER, manager), "Pass GPU device to MP4 writer");
    Check(settings->SetUINT32(MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, TRUE), "Enable driver hardware transforms");
    if (audio) Check(settings->SetUINT32(MF_SINK_WRITER_DISABLE_THROTTLING, TRUE), "Use the recording clock to pace sample submission");
    Check(settings->SetGUID(MF_TRANSCODE_CONTAINERTYPE, MFTranscodeContainerType_MPEG4), "Select MP4 container");
    CaptureSink sink;
    Check(MFCreateFile(MF_ACCESSMODE_WRITE, MF_OPENMODE_FAIL_IF_EXIST, MF_FILEFLAGS_NONE, destination, &sink.bytes), "Create new MP4 test file");
    Check(MFCreateSinkWriterFromURL(nullptr, sink.bytes.Get(), settings.Get(), &sink.writer), "Open MP4 output");
    auto h264 = VideoType(MFVideoFormat_H264);
    Check(h264->SetUINT32(MF_MT_AVG_BITRATE, 8'000'000), "Set H.264 bitrate");
    Check(sink.writer->AddStream(h264.Get(), &sink.index), "Configure H.264 stream");
    const auto nv12 = VideoType(MFVideoFormat_NV12);
    Check(sink.writer->SetInputMediaType(sink.index, nv12.Get(), nullptr), "Set GPU NV12 input type");
    if (audio) audio->Configure(sink.writer.Get());
    Check(sink.writer->BeginWriting(), "Start H.264 encoding");
    return sink;
}

void SetBufferLength(IMFMediaBuffer* buffer) {
    ComPtr<IMF2DBuffer> image;
    Check(buffer->QueryInterface(IID_PPV_ARGS(&image)), "Get GPU buffer dimensions");
    DWORD bufferLength = 0;
    Check(image->GetContiguousLength(&bufferLength), "Get NV12 buffer length");
    Check(buffer->SetCurrentLength(bufferLength), "Set NV12 sample length");
}
}

void EncodeTest(const wchar_t* destination) {
    ComPtr<ID3D11Device> device;
    ComPtr<ID3D11DeviceContext> context;
    CreateCaptureDevice(device, context);
    const auto surface = CreateTestSurface(device.Get(), context.Get());
    const auto manager = CreateDeviceManager(device.Get());
    const auto sink = OpenCaptureSink(manager.Get(), destination);
    std::cout << "PID=" << GetCurrentProcessId() << "; input=D3D11 GPU NV12; output=H.264 MP4" << std::endl;
    const auto started = steady_clock::now();
    LONGLONG maximumSubmitUs = 0;
    for (UINT frame = 0; frame < frames; ++frame) {
        std::this_thread::sleep_until(started + nanoseconds(frame * 1'000'000'000LL / fps));
        ComPtr<IMFMediaBuffer> buffer;
        Check(MFCreateDXGISurfaceBuffer(__uuidof(ID3D11Texture2D), surface.Get(), 0, FALSE, &buffer), "Wrap GPU texture in a media buffer");
        SetBufferLength(buffer.Get());
        ComPtr<IMFSample> sample;
        Check(MFCreateSample(&sample), "Create timed media sample");
        Check(sample->AddBuffer(buffer.Get()), "Attach GPU texture");
        const auto timestamp = frame * 10'000'000LL / fps;
        Check(sample->SetSampleTime(timestamp), "Set frame timestamp");
        Check(sample->SetSampleDuration((frame + 1) * 10'000'000LL / fps - timestamp), "Set frame duration");
        const auto before = steady_clock::now();
        Check(sink.writer->WriteSample(sink.index, sample.Get()), "Encode GPU video sample");
        const auto elapsed = duration_cast<microseconds>(steady_clock::now() - before).count();
        if (elapsed > maximumSubmitUs) maximumSubmitUs = elapsed;
    }
    Check(sink.writer->Finalize(), "Finalize MP4");
    std::cout << "Frames submitted=" << frames << "; sequence_ms=" << frames * 1000 / fps
        << "; max_WriteSample_us=" << maximumSubmitUs
        << "; wall_ms=" << duration_cast<milliseconds>(steady_clock::now() - started).count() << '\n';
}

void EncodeCaptureWindow(const wchar_t* destination, HWND selectedWindow, const wchar_t* stopFile, unsigned maximumSeconds) {
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    if (GetFileAttributesW(destination) != INVALID_FILE_ATTRIBUTES) {
        throw Failure{"Destination already exists", HRESULT_FROM_WIN32(ERROR_FILE_EXISTS)};
    }
    const std::wstring staging = std::wstring(destination) + L"." + std::to_wstring(GetCurrentProcessId()) + L".partial.mp4";
    ComPtr<ID3D11Device> device;
    ComPtr<ID3D11DeviceContext> context;
    CreateCaptureDevice(device, context);
    const auto manager = CreateDeviceManager(device.Get());
    ComPtr<IMFVideoSampleAllocatorEx> allocator;
    Check(MFCreateVideoSampleAllocatorEx(IID_PPV_ARGS(&allocator)), "Create bounded GPU sample allocator");
    Check(allocator->SetDirectXManager(manager.Get()), "Attach GPU device to samples");
    auto nv12 = VideoType(MFVideoFormat_NV12);
    ComPtr<IMFAttributes> attributes;
    Check(MFCreateAttributes(&attributes, 1), "Create sample allocator settings");
    Check(attributes->SetUINT32(MF_SA_D3D11_BINDFLAGS, D3D11_BIND_RENDER_TARGET), "Enable GPU conversion into encode surfaces");
    Check(allocator->InitializeSampleAllocatorEx(4, 12, attributes.Get(), nv12.Get()), "Allocate bounded NV12 GPU surfaces");
    GpuVideoConverter converter;
    ComPtr<ID3D11Texture2D> encodedSurface;
    bool dirty = true;
    unsigned submitted = 0;
    unsigned throttled = 0;
    unsigned dropped = 0;
    LONGLONG previousTick = -1;
    CaptureWindowResult capture{};
    StudioCaptureAudio audio;
    {
        const auto sink = OpenCaptureSink(manager.Get(), staging.c_str(), &audio);
        LONGLONG sessionEpoch = 0;
        LONGLONG videoEnd = 0;
        std::cout << "PID=" << GetCurrentProcessId() << "; source=Windows Graphics Capture window; output=H.264 MP4" << std::endl;
        const auto submit = [&](ID3D11Texture2D* texture, LONGLONG relativeTime, LONGLONG epoch, bool fresh) {
            dirty = dirty || fresh;
            const auto tick = (relativeTime * fps + 5'000'000) / 10'000'000;
            if (tick == previousTick || tick >= static_cast<LONGLONG>(maximumSeconds) * fps) {
                ++throttled;
                return;
            }
            ComPtr<IMFSample> sample;
            const auto allocated = allocator->AllocateSample(&sample);
            if (allocated == MF_E_SAMPLEALLOCATOR_EMPTY) {
                ++dropped;
                return;
            }
            Check(allocated, "Acquire GPU encode sample");
            D3D11_TEXTURE2D_DESC input{};
            texture->GetDesc(&input);
            if (converter.inputWidth != input.Width || converter.inputHeight != input.Height) {
                converter.Initialize(device.Get(), context.Get(), input.Width, input.Height);
            }
            ComPtr<IMFMediaBuffer> buffer;
            Check(sample->GetBufferByIndex(0, &buffer), "Get GPU encode buffer");
            ComPtr<IMFDXGIBuffer> gpuBuffer;
            Check(buffer.As(&gpuBuffer), "Verify a GPU-backed encode buffer");
            ComPtr<ID3D11Texture2D> output;
            UINT subresource = 0;
            Check(gpuBuffer->GetResource(IID_PPV_ARGS(&output)), "Get NV12 GPU texture");
            Check(gpuBuffer->GetSubresourceIndex(&subresource), "Get NV12 texture slice");
            if (!encodedSurface) {
                D3D11_TEXTURE2D_DESC description{};
                output->GetDesc(&description);
                description.ArraySize = 1;
                Check(device->CreateTexture2D(&description, nullptr, &encodedSurface), "Allocate retained NV12 frame");
            }
            if (dirty) {
                converter.Convert(texture, encodedSurface.Get());
                dirty = false;
            }
            context->CopySubresourceRegion(output.Get(), subresource, 0, 0, 0, encodedSurface.Get(), 0, nullptr);
            SetBufferLength(buffer.Get());
            const auto time = tick * 10'000'000 / fps;
            const auto sampleEnd = (tick + 1) * 10'000'000 / fps;
            sessionEpoch = epoch;
            Check(sample->SetSampleTime(time), "Set capture frame timestamp");
            Check(sample->SetSampleDuration(sampleEnd - time), "Set capture frame duration");
            Check(sink.writer->WriteSample(sink.index, sample.Get()), "Submit native window frame");
            if (!submitted) std::cout << "capture_state=recording" << std::endl;
            videoEnd = sampleEnd;
            previousTick = tick;
            ++submitted;
            audio.Poll(sink.writer.Get(), sessionEpoch, videoEnd, false);
        };
        try {
            capture = CaptureDiagnosticWindow(device.Get(), submit, selectedWindow, stopFile, maximumSeconds);
        } catch (const Failure& failure) {
            if (!submitted) throw;
            capture.sourceClosed = true;
            std::cout << "capture_state=interrupted; operation=" << failure.operation << "; code="
                << std::hex << static_cast<unsigned long>(failure.code) << std::dec << std::endl;
        }
        if (!submitted) throw Failure{"No captured video reached the encoder", MF_E_INVALIDMEDIATYPE};
        audio.Poll(sink.writer.Get(), sessionEpoch, videoEnd, true);
        Check(sink.writer->Finalize(), "Finalize captured MP4");
    }
    Check(allocator->UninitializeSampleAllocator(), "Release sample pool");
    {
        ComPtr<IMFSourceReader> reader;
        Check(MFCreateSourceReaderFromURL(staging.c_str(), nullptr, &reader), "Reopen finalized recording");
        ComPtr<IMFMediaType> type;
        Check(reader->GetNativeMediaType(static_cast<DWORD>(MF_SOURCE_READER_FIRST_VIDEO_STREAM), 0, &type), "Check finalized recording stream");
        GUID codec{};
        Check(type->GetGUID(MF_MT_SUBTYPE, &codec), "Read finalized recording codec");
        UINT actualWidth = 0, actualHeight = 0;
        Check(MFGetAttributeSize(type.Get(), MF_MT_FRAME_SIZE, &actualWidth, &actualHeight), "Read finalized recording dimensions");
        if (codec != MFVideoFormat_H264 || actualWidth != width || actualHeight != height) {
            throw Failure{"The finalized recording has unexpected metadata", MF_E_INVALIDMEDIATYPE};
        }
        PROPVARIANT duration;
        PropVariantInit(&duration);
        const HRESULT durationResult = reader->GetPresentationAttribute(static_cast<DWORD>(MF_SOURCE_READER_MEDIASOURCE), MF_PD_DURATION, &duration);
        const bool validDuration = SUCCEEDED(durationResult) && duration.vt == VT_UI8 &&
            duration.uhVal.QuadPart > 0 && duration.uhVal.QuadPart <= (static_cast<ULONGLONG>(maximumSeconds) + 1) * 10'000'000ULL;
        PropVariantClear(&duration);
        if (!validDuration) throw Failure{"The finalized recording has an invalid duration", MF_E_INVALIDMEDIATYPE};
        DWORD flags = 0;
        ComPtr<IMFSample> first;
        Check(reader->ReadSample(static_cast<DWORD>(MF_SOURCE_READER_FIRST_VIDEO_STREAM), 0, nullptr, &flags, nullptr, &first),
            "Read the first finalized capture sample");
        if (!first || (flags & (MF_SOURCE_READERF_ERROR | MF_SOURCE_READERF_ENDOFSTREAM))) {
            throw Failure{"The finalized recording has no readable video sample", MF_E_INVALIDMEDIATYPE};
        }
        unsigned verifiedAudio = 0;
        for (DWORD index = 0; index <= audio.TrackCount(); ++index) {
            ComPtr<IMFMediaType> stream;
            Check(reader->GetNativeMediaType(index, 0, &stream), "Read finalized track metadata");
            GUID subtype{};
            Check(stream->GetGUID(MF_MT_SUBTYPE, &subtype), "Read finalized track codec");
            if (subtype == MFAudioFormat_AAC) ++verifiedAudio;
        }
        if (verifiedAudio != audio.TrackCount()) {
            throw Failure{"The finalized recording is missing an expected AAC track", MF_E_INVALIDMEDIATYPE};
        }
    }
    Check(MoveFileExW(staging.c_str(), destination, MOVEFILE_WRITE_THROUGH) ? S_OK : HRESULT_FROM_WIN32(GetLastError()),
        "Publish verified capture without replacing a file");
    if (stopFile) {
        const auto marker = std::wstring(stopFile) + L".verified";
        const HANDLE verified = CreateFileW(marker.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_NEW, FILE_ATTRIBUTE_NORMAL, nullptr);
        if (verified != INVALID_HANDLE_VALUE) CloseHandle(verified);
    }
    std::cout << "Captured=" << capture.frames << "; submitted=" << submitted << "; rate_limited=" << throttled
        << "; pool_drops=" << dropped << "; held_frames=" << capture.heldFrames << "; resizes=" << capture.resizes
        << "; source_closed=" << capture.sourceClosed << "; empty_polls=" << capture.emptyPolls << '\n';
}
