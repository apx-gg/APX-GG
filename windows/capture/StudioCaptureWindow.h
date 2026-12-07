#pragma once

#include <d3d11.h>
#include <functional>

struct CaptureWindowResult {
    unsigned frames;
    unsigned emptyPolls;
    unsigned heldFrames;
    unsigned resizes;
    bool sourceClosed;
};

LONGLONG CaptureClock();
CaptureWindowResult CaptureDiagnosticWindow(ID3D11Device* device,
    const std::function<void(ID3D11Texture2D*, LONGLONG, LONGLONG, bool)>& onFrame, HWND selectedWindow = nullptr,
    const wchar_t* stopFile = nullptr, unsigned maximumSeconds = 5);
