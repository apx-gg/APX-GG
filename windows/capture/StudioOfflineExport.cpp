#include "StudioCaptureCheck.h"

#include <d3d11_4.h>
#include <mfapi.h>
#include <mferror.h>
#include <mfidl.h>
#include <mfreadwrite.h>
#include <wrl/client.h>
#include <chrono>
#include <iostream>

using Microsoft::WRL::ComPtr;

namespace {
struct Track {
    DWORD input = 0;
    DWORD output = 0;
    ComPtr<IMFMediaType> sourceType;
    bool ended = false;
    unsigned samples = 0;
    LONGLONG firstTime = 0;
    LONGLONG lastEnd = 0;
};

void CopyVideoAttributes(IMFMediaType* source, IMFMediaType* target) {
    const GUID attributes[] = { MF_MT_FRAME_SIZE, MF_MT_FRAME_RATE, MF_MT_PIXEL_ASPECT_RATIO,
        MF_MT_INTERLACE_MODE, MF_MT_VIDEO_PRIMARIES, MF_MT_TRANSFER_FUNCTION,
        MF_MT_YUV_MATRIX, MF_MT_VIDEO_NOMINAL_RANGE, MF_MT_VIDEO_CHROMA_SITING };
    for (const auto& attribute : attributes) {
        PROPVARIANT value;
        PropVariantInit(&value);
        if (SUCCEEDED(source->GetItem(attribute, &value))) {
            const HRESULT result = target->SetItem(attribute, value);
            PropVariantClear(&value);
            Check(result, "Preserve source video metadata");
        }
    }
}

bool IsGpuSurface(IMFSample* sample, ID3D11Device* device) {
    ComPtr<IMFMediaBuffer> buffer;
    ComPtr<IMFDXGIBuffer> dxgi;
    ComPtr<ID3D11Texture2D> texture;
    if (FAILED(sample->GetBufferByIndex(0, &buffer)) || FAILED(buffer.As(&dxgi)) ||
        FAILED(dxgi->GetResource(IID_PPV_ARGS(&texture)))) return false;
    ComPtr<ID3D11Device> owner;
    texture->GetDevice(&owner);
    D3D11_TEXTURE2D_DESC description{};
    texture->GetDesc(&description);
    return owner.Get() == device && description.Format == DXGI_FORMAT_NV12;
}
}

void OfflineExport(const wchar_t* source, const wchar_t* destination) {
    const auto started = std::chrono::steady_clock::now();
    ComPtr<ID3D11Device> device;
    ComPtr<ID3D11DeviceContext> context;
    Check(D3D11CreateDevice(nullptr, D3D_DRIVER_TYPE_HARDWARE, nullptr,
        D3D11_CREATE_DEVICE_VIDEO_SUPPORT, nullptr, 0, D3D11_SDK_VERSION,
        &device, nullptr, &context), "Create hardware D3D11 device");
    ComPtr<ID3D11Multithread> multithread;
    Check(context.As(&multithread), "Get D3D11 synchronization interface");
    multithread->SetMultithreadProtected(TRUE);

    UINT token = 0;
    ComPtr<IMFDXGIDeviceManager> manager;
    Check(MFCreateDXGIDeviceManager(&token, &manager), "Create DXGI manager");
    Check(manager->ResetDevice(device.Get(), token), "Bind the D3D11 device");
    ComPtr<IMFAttributes> readerAttributes;
    Check(MFCreateAttributes(&readerAttributes, 2), "Create source reader attributes");
    Check(readerAttributes->SetUnknown(MF_SOURCE_READER_D3D_MANAGER, manager.Get()), "Enable DXGI decode surfaces");
    Check(readerAttributes->SetUINT32(MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, TRUE), "Enable source hardware transforms");
    ComPtr<IMFSourceReader> reader;
    Check(MFCreateSourceReaderFromURL(source, readerAttributes.Get(), &reader), "Open source media");
    Check(reader->SetStreamSelection(static_cast<DWORD>(MF_SOURCE_READER_ALL_STREAMS), FALSE), "Clear source stream selection");

    Track video, audio;
    for (DWORD index = 0; ; ++index) {
        ComPtr<IMFMediaType> type;
        const HRESULT result = reader->GetNativeMediaType(index, 0, &type);
        if (result == MF_E_INVALIDSTREAMNUMBER) break;
        Check(result, "Read source stream format");
        GUID major{}, subtype{};
        Check(type->GetGUID(MF_MT_MAJOR_TYPE, &major), "Read stream kind");
        Check(type->GetGUID(MF_MT_SUBTYPE, &subtype), "Read stream codec");
        auto* track = major == MFMediaType_Video && subtype == MFVideoFormat_H264 ? &video
            : major == MFMediaType_Audio && subtype == MFAudioFormat_AAC ? &audio : nullptr;
        if (!track || track->sourceType) throw Failure{"Expected one H.264 video track and optional AAC audio", MF_E_INVALIDMEDIATYPE};
        track->input = index;
        track->sourceType = type;
        Check(reader->SetStreamSelection(index, TRUE), "Select source stream");
    }
    if (!video.sourceType) throw Failure{"Expected H.264 video", MF_E_INVALIDMEDIATYPE};
    ComPtr<IMFMediaType> decoded;
    Check(MFCreateMediaType(&decoded), "Create NV12 output media type");
    Check(decoded->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Video), "Set video major type");
    Check(decoded->SetGUID(MF_MT_SUBTYPE, MFVideoFormat_NV12), "Select NV12 decode");
    Check(reader->SetCurrentMediaType(video.input, nullptr, decoded.Get()), "Configure NV12 decode");
    decoded.Reset();
    Check(reader->GetCurrentMediaType(video.input, &decoded), "Read negotiated NV12 type");

    ComPtr<IMFAttributes> writerAttributes;
    Check(MFCreateAttributes(&writerAttributes, 3), "Create MP4 writer attributes");
    Check(writerAttributes->SetUnknown(MF_SINK_WRITER_D3D_MANAGER, manager.Get()), "Share the decode device with the encoder");
    Check(writerAttributes->SetUINT32(MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, TRUE), "Enable writer hardware transforms");
    Check(writerAttributes->SetGUID(MF_TRANSCODE_CONTAINERTYPE, MFTranscodeContainerType_MPEG4), "Select MP4");

    ComPtr<IMFByteStream> bytes;
    Check(MFCreateFile(MF_ACCESSMODE_WRITE, MF_OPENMODE_FAIL_IF_EXIST, MF_FILEFLAGS_NONE, destination, &bytes), "Create a new output");
    try {
        ComPtr<IMFSinkWriter> writer;
        Check(MFCreateSinkWriterFromURL(nullptr, bytes.Get(), writerAttributes.Get(), &writer), "Open MP4 writer");
        ComPtr<IMFMediaType> encoded;
        Check(MFCreateMediaType(&encoded), "Create H.264 media type");
        Check(encoded->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Video), "Set video major type");
        Check(encoded->SetGUID(MF_MT_SUBTYPE, MFVideoFormat_H264), "Select H.264");
        Check(encoded->SetUINT32(MF_MT_AVG_BITRATE, 8'000'000), "Set requested bitrate");
        CopyVideoAttributes(decoded.Get(), encoded.Get());
        CopyVideoAttributes(video.sourceType.Get(), encoded.Get());
        Check(writer->AddStream(encoded.Get(), &video.output), "Configure H.264 output");
        Check(writer->SetInputMediaType(video.output, decoded.Get(), nullptr), "Connect NV12 to H.264");
        if (audio.sourceType) {
            Check(writer->AddStream(audio.sourceType.Get(), &audio.output), "Configure AAC output");
            Check(writer->SetInputMediaType(audio.output, audio.sourceType.Get(), nullptr), "Enable AAC passthrough");
        } else audio.ended = true;
        Check(writer->BeginWriting(), "Begin offline encoding");
        std::cout << "PID=" << GetCurrentProcessId() << std::endl;
        while (!video.ended || !audio.ended) {
            DWORD stream = 0, status = 0;
            LONGLONG time = 0;
            ComPtr<IMFSample> sample;
            Check(reader->ReadSample(static_cast<DWORD>(MF_SOURCE_READER_ANY_STREAM), 0, &stream, &status, &time, &sample), "Read source sample");
            auto& track = stream == video.input ? video : audio;
            if (status & (MF_SOURCE_READERF_ERROR | MF_SOURCE_READERF_NATIVEMEDIATYPECHANGED | MF_SOURCE_READERF_NEWSTREAM)) {
                std::cerr << "Reader status=" << status << "; stream=" << stream << "; time=" << time << '\n';
                throw Failure{"Source changed during export", MF_E_INVALIDMEDIATYPE};
            }
            if (status & MF_SOURCE_READERF_CURRENTMEDIATYPECHANGED) {
                ComPtr<IMFMediaType> current;
                Check(reader->GetCurrentMediaType(stream, &current), "Check updated source media type");
                BOOL matches = FALSE;
                Check((stream == video.input ? decoded.Get() : audio.sourceType.Get())->Compare(
                    current.Get(), MF_ATTRIBUTES_MATCH_OUR_ITEMS, &matches), "Compare source media types");
                if (!matches) {
                    GUID subtype{};
                    Check(current->GetGUID(MF_MT_SUBTYPE, &subtype), "Check updated source codec");
                    UINT32 width = 0, height = 0, codedWidth = 0, codedHeight = 0;
                    Check(MFGetAttributeSize(decoded.Get(), MF_MT_FRAME_SIZE, &width, &height), "Read original frame geometry");
                    Check(MFGetAttributeSize(current.Get(), MF_MT_FRAME_SIZE, &codedWidth, &codedHeight), "Read updated frame geometry");
                    // H.264 decoding may expose macroblock padding beyond the display height.
                    if (stream != video.input || subtype != MFVideoFormat_NV12 || width != codedWidth ||
                        (codedHeight != height && codedHeight != ((height + 15) & ~15U))) {
                        throw Failure{"Unexpected media format change", MF_E_INVALIDMEDIATYPE};
                    }
                }
            }
            if (status & MF_SOURCE_READERF_ENDOFSTREAM) {
                track.ended = true;
                Check(reader->SetStreamSelection(stream, FALSE), "Stop reading completed stream");
            }
            if (status & MF_SOURCE_READERF_STREAMTICK) Check(writer->SendStreamTick(track.output, time), "Preserve stream gap");
            if (!sample) continue;
            if (stream == video.input && !IsGpuSurface(sample.Get(), device.Get())) {
                throw Failure{"Decoded frame was not a same-device NV12 GPU surface", MF_E_INVALIDMEDIATYPE};
            }
            LONGLONG sampleTime = 0, sampleDuration = 0;
            Check(sample->GetSampleTime(&sampleTime), "Read decoded sample time");
            Check(sample->GetSampleDuration(&sampleDuration), "Read sample duration");
            if (!track.samples) track.firstTime = sampleTime;
            track.lastEnd = sampleTime + sampleDuration;
            Check(writer->WriteSample(track.output, sample.Get()), "Write timestamped media sample");
            ++track.samples;
        }
        if (!video.samples || (audio.sourceType && !audio.samples)) throw Failure{"Missing output media samples", MF_E_INVALIDMEDIATYPE};
        Check(writer->Finalize(), "Finalize MP4");
    } catch (...) {
        bytes.Reset();
        DeleteFileW(destination);
        throw;
    }
    std::cout << "video_gpu_samples=" << video.samples << "; audio_aac_samples=" << audio.samples
        << "; wall_ms=" << std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now() - started).count() << '\n';
    std::cout << "reader_video_start_100ns=" << video.firstTime << "; reader_video_end_100ns=" << video.lastEnd
        << "; reader_audio_start_100ns=" << audio.firstTime << "; reader_audio_end_100ns=" << audio.lastEnd << '\n';
}
