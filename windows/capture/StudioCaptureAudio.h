#pragma once

#include <audioclient.h>
#include <mmdeviceapi.h>
#include <mfidl.h>
#include <mfreadwrite.h>
#include <wrl/client.h>
#include <array>
#include <cstdint>
#include <string>
#include <vector>

void PrintAudioEndpoints();

class StudioCaptureAudio {
public:
    StudioCaptureAudio();
    unsigned TrackCount() const;
    void Configure(IMFSinkWriter* writer);
    void Poll(IMFSinkWriter* writer, LONGLONG epoch, LONGLONG videoEnd, bool finishing);
    void Pause();
    void Resume(LONGLONG videoEnd);

private:
    static constexpr int rate = 48'000;
    static constexpr int channels = 2;
    static constexpr int block = 960;
    static constexpr int capacity = rate * 2;
    using Frame = std::array<int16_t, channels>;
    struct Slot { LONGLONG position = -1; Frame frame{}; };
    struct Input {
        bool enabled = false;
        bool loopback = false;
        std::wstring id;
        Microsoft::WRL::ComPtr<IAudioClient> client;
        Microsoft::WRL::ComPtr<IAudioCaptureClient> capture;
        std::vector<Slot> slots;
        DWORD stream = 0;
        LONGLONG nextRetry = 0;
        LONGLONG nextPosition = -1;
        void Open(IMMDeviceEnumerator* enumerator);
        HRESULT Read(LONGLONG epoch, LONGLONG written);
        Frame Take(LONGLONG position) const;
    };
    Microsoft::WRL::ComPtr<IMMDeviceEnumerator> enumerator;
    std::array<Input, 2> inputs;
    DWORD mix = 0;
    LONGLONG written = 0;
    bool enabled = false;

    static DWORD AddTrack(IMFSinkWriter* writer);
    static void Write(IMFSinkWriter* writer, DWORD stream, const Frame* frames, LONGLONG position, DWORD count);
};
