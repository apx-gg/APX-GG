// Hidden D3D11 presentation timing control. No game, hooks, or external process access.
#include <windows.h>
#include <d3d11.h>
#include <cstdio>
#include <wrl/client.h>
using Microsoft::WRL::ComPtr;
#include <cstring>
int main(int argc, char** argv) {
  const bool lab = argc==2 && std::strcmp(argv[1],"--lab")==0;
  HWND hwnd = CreateWindowW(L"STATIC", L"APX timing control", WS_POPUP, 0,0,320,240,nullptr,nullptr,nullptr,nullptr);
  if (!hwnd) return 1;
  DXGI_SWAP_CHAIN_DESC d{};
  d.BufferDesc.Width=320; d.BufferDesc.Height=240;
  d.BufferDesc.Format=DXGI_FORMAT_R8G8B8A8_UNORM;
  d.SampleDesc.Count=1; d.BufferUsage=DXGI_USAGE_RENDER_TARGET_OUTPUT;
  d.BufferCount=2; d.OutputWindow=hwnd; d.Windowed=TRUE;
  d.SwapEffect=DXGI_SWAP_EFFECT_FLIP_DISCARD;
  ComPtr<ID3D11Device> device;
  ComPtr<ID3D11DeviceContext> context;
  ComPtr<IDXGISwapChain> swap;
  if (FAILED(D3D11CreateDeviceAndSwapChain(nullptr,D3D_DRIVER_TYPE_HARDWARE,nullptr,0,nullptr,0,D3D11_SDK_VERSION,&d,&swap,&device,nullptr,&context))) return 2;
  ComPtr<ID3D11Texture2D> texture;
  ComPtr<ID3D11RenderTargetView> target;
  if (FAILED(swap->GetBuffer(0,IID_PPV_ARGS(&texture))) || FAILED(device->CreateRenderTargetView(texture.Get(),nullptr,&target))) return 3;
  LARGE_INTEGER frequency, t;
  QueryPerformanceFrequency(&frequency);
  Sleep(3500);
  printf("pid,index,qpc,frequency,hresult\n");
  for(int i=0;i<(lab ? 4200 : 1350);i++){
    MSG msg;
    while(PeekMessage(&msg,nullptr,0,0,PM_REMOVE)) DispatchMessage(&msg);
    float c[]={float(i%200)/200,0,0,1};
    context->ClearRenderTargetView(target.Get(),c);
    QueryPerformanceCounter(&t);
    HRESULT result=swap->Present(0,0);
    printf("%lu,%d,%lld,%lld,%ld\n",GetCurrentProcessId(),i,t.QuadPart,frequency.QuadPart,result);
    if(FAILED(result)) return 4;
    Sleep(i==1099 ? 400 : 7);
  }
  Sleep(1200);
  return 0;
}
