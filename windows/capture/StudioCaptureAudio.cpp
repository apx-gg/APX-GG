#include "StudioCaptureAudio.h"
#include "StudioCaptureCheck.h"
#include <mfapi.h>
#include <functiondiscoverykeys_devpkey.h>
#include <algorithm>
#include <iostream>

using Microsoft::WRL::ComPtr;

namespace {
constexpr LONGLONG units = 10'000'000;

std::wstring ReadSetting(const wchar_t* name) {
    const auto size = GetEnvironmentVariableW(name, nullptr, 0);
    if (!size) return {};
    std::wstring value(size, L'\0');
    const auto written = GetEnvironmentVariableW(name, value.data(), size);
    if (written >= size) return {};
    value.resize(written);
    return value;
}

std::wstring EndpointId(IMMDevice* device) {
    LPWSTR id = nullptr;
    if (!device || FAILED(device->GetId(&id))) return {};
    const std::wstring result(id);
    CoTaskMemFree(id);
    return result;
}

std::string ToUtf8(const std::wstring& value) {
    const auto length = static_cast<int>(value.size());
    if (length == 0) return {};
    const int size = WideCharToMultiByte(CP_UTF8, 0, value.data(), length, nullptr, 0, nullptr, nullptr);
    std::string utf8(static_cast<size_t>(size), '\0');
    if (size > 0) WideCharToMultiByte(CP_UTF8, 0, value.data(), length, utf8.data(), size, nullptr, nullptr);
    return utf8;
}
}

void PrintAudioEndpoints() {
    ComPtr<IMMDeviceEnumerator> enumerator;
    Check(CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL, IID_PPV_ARGS(&enumerator)), "Enumerate WASAPI endpoints");
    for (const auto flow : {eRender, eCapture}) {
        ComPtr<IMMDevice> multimedia;
        ComPtr<IMMDevice> communications;
        enumerator->GetDefaultAudioEndpoint(flow, eMultimedia, &multimedia);
        enumerator->GetDefaultAudioEndpoint(flow, eCommunications, &communications);
        const auto multimediaId = EndpointId(multimedia.Get());
        const auto communicationsId = EndpointId(communications.Get());
        ComPtr<IMMDeviceCollection> endpoints;
        Check(enumerator->EnumAudioEndpoints(flow, DEVICE_STATE_ACTIVE, &endpoints), "List active WASAPI endpoints");
        UINT count = 0;
        Check(endpoints->GetCount(&count), "Count WASAPI endpoints");
        for (UINT index = 0; index < count; ++index) {
            ComPtr<IMMDevice> endpoint;
            if (FAILED(endpoints->Item(index, &endpoint))) continue;
            const auto id = EndpointId(endpoint.Get());
            ComPtr<IPropertyStore> properties;
            PROPVARIANT label{};
            std::wstring name;
            if (SUCCEEDED(endpoint->OpenPropertyStore(STGM_READ, &properties)) &&
                SUCCEEDED(properties->GetValue(PKEY_Device_FriendlyName, &label)) && label.vt == VT_LPWSTR && label.pwszVal) {
                name = label.pwszVal;
            }
            PropVariantClear(&label);
            if (name.empty()) name = flow == eRender ? L"Audio output" : L"Audio input";
            for (auto& character : name) if (character == L'\n' || character == L'\r' || character == L'\t') character = L' ';
            std::cout << (flow == eRender ? "output" : "input") << '\t' << (!id.empty() && multimediaId == id)
                << '\t' << (!id.empty() && communicationsId == id) << '\t' << ToUtf8(id) << '\t' << ToUtf8(name) << '\n';
        }
    }
}

StudioCaptureAudio::StudioCaptureAudio() {
    const auto mode = ReadSetting(L"APX_NATIVE_AUDIO");
    inputs[0].enabled = mode == L"system" || mode == L"system+mic";
    inputs[1].enabled = mode == L"mic" || mode == L"system+mic";
    enabled = inputs[0].enabled || inputs[1].enabled;
    if (!enabled) return;
    inputs[0].loopback = true;
    inputs[0].id = ReadSetting(L"APX_NATIVE_SYSTEM_DEVICE");
    inputs[1].id = ReadSetting(L"APX_NATIVE_MIC_DEVICE");
    Check(CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL, IID_PPV_ARGS(&enumerator)), "Enumerate WASAPI endpoints");
    for (auto& input : inputs) {
        if (!input.enabled) continue;
        input.slots.resize(capacity);
        input.Open(enumerator.Get());
    }
}

void StudioCaptureAudio::Input::Open(IMMDeviceEnumerator* enumerator) {
    ComPtr<IMMDevice> device;
    const auto endpoint = !id.empty() ? enumerator->GetDevice(id.c_str(), &device)
        : enumerator->GetDefaultAudioEndpoint(loopback ? eRender : eCapture, eMultimedia, &device);
    Check(endpoint, loopback ? "Open system playback endpoint" : "Open microphone endpoint");
    if (id.empty()) {
        LPWSTR stableId = nullptr;
        Check(device->GetId(&stableId), "Identify the selected audio endpoint");
        id.assign(stableId);
        CoTaskMemFree(stableId);
    }
    ComPtr<IAudioClient> opened;
    Check(device->Activate(__uuidof(IAudioClient), CLSCTX_ALL, nullptr, reinterpret_cast<void**>(opened.GetAddressOf())), "Activate WASAPI client");
    WAVEFORMATEX format{WAVE_FORMAT_PCM, channels, rate, rate * sizeof(Frame), sizeof(Frame), 16, 0};
    const DWORD flags = AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY
        | (loopback ? AUDCLNT_STREAMFLAGS_LOOPBACK : 0u);
    Check(opened->Initialize(AUDCLNT_SHAREMODE_SHARED, flags, units / 4, 0, &format, nullptr), "Configure shared 48 kHz WASAPI stream");
    ComPtr<IAudioCaptureClient> reader;
    Check(opened->GetService(IID_PPV_ARGS(&reader)), "Get WASAPI packet reader");
    Check(opened->Start(), "Start WASAPI capture");
    client = std::move(opened);
    capture = std::move(reader);
    nextPosition = -1;
}

HRESULT StudioCaptureAudio::Input::Read(LONGLONG epoch, LONGLONG written) {
    for (unsigned packet = 0; packet < 64; ++packet) {
        UINT32 queued = 0;
        auto result = capture->GetNextPacketSize(&queued);
        if (FAILED(result) || !queued) return result;
        BYTE* data = nullptr;
        UINT32 count = 0;
        DWORD flags = 0;
        UINT64 qpc = 0;
        result = capture->GetBuffer(&data, &count, &flags, nullptr, &qpc);
        if (FAILED(result) || !count) return result;
        const auto elapsed = static_cast<LONGLONG>(qpc) - epoch;
        auto first = elapsed / units * rate + elapsed % units * rate / units;
        if (flags & AUDCLNT_BUFFERFLAGS_TIMESTAMP_ERROR) first = nextPosition;
        if (nextPosition >= 0 && !(flags & AUDCLNT_BUFFERFLAGS_DATA_DISCONTINUITY)) {
            // Remove small timestamp jitter while limiting correction to one frame per packet.
            first = nextPosition + std::clamp<LONGLONG>(first - nextPosition, -1, 1);
        }
        if (!(flags & AUDCLNT_BUFFERFLAGS_TIMESTAMP_ERROR) || nextPosition >= 0) {
            const auto* samples = reinterpret_cast<const Frame*>(data);
            for (UINT32 i = 0; i < count; ++i) {
                const auto position = first + i;
                if (position < written || position >= written + capacity) continue;
                slots[static_cast<size_t>(position % capacity)] = {position, flags & AUDCLNT_BUFFERFLAGS_SILENT ? Frame{} : samples[i]};
            }
            nextPosition = first + count;
        }
        result = capture->ReleaseBuffer(count);
        if (FAILED(result)) return result;
    }
    return S_OK;
}

StudioCaptureAudio::Frame StudioCaptureAudio::Input::Take(LONGLONG position) const {
    if (!enabled) return {};
    const auto& slot = slots[static_cast<size_t>(position % capacity)];
    return slot.position == position ? slot.frame : Frame{};
}

DWORD StudioCaptureAudio::AddTrack(IMFSinkWriter* writer) {
    auto create = [](const GUID& codec) {
        ComPtr<IMFMediaType> type;
        Check(MFCreateMediaType(&type), "Create audio media type");
        Check(type->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Audio), "Configure audio type");
        Check(type->SetGUID(MF_MT_SUBTYPE, codec), "Configure audio codec");
        Check(type->SetUINT32(MF_MT_AUDIO_NUM_CHANNELS, channels), "Set stereo audio");
        Check(type->SetUINT32(MF_MT_AUDIO_SAMPLES_PER_SECOND, rate), "Set audio sample rate");
        Check(type->SetUINT32(MF_MT_AUDIO_BITS_PER_SAMPLE, 16), "Set audio bit depth");
        return type;
    };
    auto aac = create(MFAudioFormat_AAC);
    Check(aac->SetUINT32(MF_MT_AUDIO_AVG_BYTES_PER_SECOND, 24'000), "Set AAC bitrate");
    Check(aac->SetUINT32(MF_MT_AAC_PAYLOAD_TYPE, 0), "Set raw AAC payload");
    DWORD index = 0;
    Check(writer->AddStream(aac.Get(), &index), "Add AAC recording track");
    const auto pcm = create(MFAudioFormat_PCM);
    Check(pcm->SetUINT32(MF_MT_AUDIO_BLOCK_ALIGNMENT, sizeof(Frame)), "Set PCM alignment");
    Check(pcm->SetUINT32(MF_MT_AUDIO_AVG_BYTES_PER_SECOND, rate * sizeof(Frame)), "Set PCM rate");
    Check(writer->SetInputMediaType(index, pcm.Get(), nullptr), "Set PCM recording input");
    return index;
}

void StudioCaptureAudio::Configure(IMFSinkWriter* writer) {
    if (!enabled) return;
    mix = AddTrack(writer);
    for (auto& input : inputs) if (input.enabled) input.stream = AddTrack(writer);
}

unsigned StudioCaptureAudio::TrackCount() const {
    return enabled ? 1u + static_cast<unsigned>(inputs[0].enabled) + static_cast<unsigned>(inputs[1].enabled) : 0u;
}

void StudioCaptureAudio::Pause() {
    for (auto& input : inputs) {
        if (!input.enabled) continue;
        if (input.client) input.client->Stop();
        input.capture.Reset();
        input.client.Reset();
        input.nextPosition = -1;
        std::fill(input.slots.begin(), input.slots.end(), Slot{});
    }
}

void StudioCaptureAudio::Resume(LONGLONG videoEnd) {
    for (auto& input : inputs) {
        if (!input.enabled) continue;
        input.nextRetry = videoEnd + units;
        try {
            input.Open(enumerator.Get());
        } catch (const Failure&) {
            std::cout << "audio_state=interrupted; input=" << (input.loopback ? "system" : "microphone") << std::endl;
        }
    }
}

void StudioCaptureAudio::Write(IMFSinkWriter* writer, DWORD stream, const Frame* frames, LONGLONG position, DWORD count) {
    ComPtr<IMFMediaBuffer> buffer;
    const DWORD bytes = count * sizeof(Frame);
    Check(MFCreateMemoryBuffer(bytes, &buffer), "Allocate audio sample");
    BYTE* memory = nullptr;
    Check(buffer->Lock(&memory, nullptr, nullptr), "Access audio sample");
    memcpy(memory, frames, bytes);
    Check(buffer->Unlock(), "Release audio sample");
    Check(buffer->SetCurrentLength(bytes), "Set audio sample size");
    ComPtr<IMFSample> sample;
    Check(MFCreateSample(&sample), "Create audio sample");
    Check(sample->AddBuffer(buffer.Get()), "Attach PCM data");
    const auto timestamp = position * units / rate;
    Check(sample->SetSampleTime(timestamp), "Timestamp audio sample");
    Check(sample->SetSampleDuration((position + count) * units / rate - timestamp), "Set audio sample duration");
    Check(writer->WriteSample(stream, sample.Get()), "Write AAC input sample");
}

void StudioCaptureAudio::Poll(IMFSinkWriter* writer, LONGLONG epoch, LONGLONG videoEnd, bool finishing) {
    if (!enabled) return;
    for (auto& input : inputs) {
        if (!input.enabled) continue;
        if (!input.capture && !finishing && videoEnd >= input.nextRetry) {
            input.nextRetry = videoEnd + units;
            try {
                input.Open(enumerator.Get());
                std::cout << "audio_state=reconnected; input=" << (input.loopback ? "system" : "microphone") << std::endl;
            } catch (const Failure&) { /* Retry on the next interval. */ }
        }
        if (input.capture && FAILED(input.Read(epoch, written))) {
            input.client->Stop();
            input.capture.Reset();
            input.client.Reset();
            input.nextRetry = videoEnd + units;
            std::cout << "audio_state=interrupted; input=" << (input.loopback ? "system" : "microphone") << std::endl;
        }
    }
    const auto ready = std::max<LONGLONG>(0, videoEnd - (finishing ? 0 : units * 12 / 100)) * rate / units;
    std::array<Frame, block> system{}, microphone{}, mixed{};
    while (written + block <= ready || (finishing && written < ready)) {
        const auto count = static_cast<DWORD>(std::min<LONGLONG>(block, ready - written));
        for (DWORD i = 0; i < count; ++i) {
            system[i] = inputs[0].Take(written + i);
            microphone[i] = inputs[1].Take(written + i);
            for (size_t channel = 0; channel < channels; ++channel) {
                mixed[i][channel] = static_cast<int16_t>(std::clamp(
                    static_cast<int>(system[i][channel]) + microphone[i][channel], -32768, 32767));
            }
        }
        Write(writer, mix, mixed.data(), written, count);
        if (inputs[0].enabled) Write(writer, inputs[0].stream, system.data(), written, count);
        if (inputs[1].enabled) Write(writer, inputs[1].stream, microphone.data(), written, count);
        written += count;
    }
}
