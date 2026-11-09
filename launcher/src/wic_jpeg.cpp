#include <windows.h>
#include <wincodec.h>
#include <cstdint>

#pragma comment(lib, "ole32.lib")
#pragma comment(lib, "windowscodecs.lib")
#pragma comment(lib, "oleaut32.lib")

static IWICImagingFactory* g_pWicFactory = nullptr;
static CRITICAL_SECTION g_wicCs;
static bool g_wicInitialized = false;

static void EnsureWicInitialized() {
    if (!g_wicInitialized) {
        InitializeCriticalSection(&g_wicCs);
        CoInitializeEx(NULL, COINIT_MULTITHREADED);
        CoCreateInstance(
            CLSID_WICImagingFactory,
            NULL,
            CLSCTX_INPROC_SERVER,
            IID_PPV_ARGS(&g_pWicFactory)
        );
        g_wicInitialized = true;
    }
}

extern "C" int wic_encode_bgra_to_jpeg(
    const uint8_t* pBgra,
    uint32_t width,
    uint32_t height,
    uint32_t stride,
    uint8_t* pOutBuf,
    uint32_t outBufCapacity,
    float quality
) {
    if (!pBgra || width == 0 || height == 0 || stride == 0 || !pOutBuf || outBufCapacity == 0) {
        return 0;
    }

    EnsureWicInitialized();
    if (!g_pWicFactory) {
        return 0;
    }

    EnterCriticalSection(&g_wicCs);

    IStream* pStream = nullptr;
    HRESULT hr = CreateStreamOnHGlobal(NULL, TRUE, &pStream);
    if (FAILED(hr) || !pStream) {
        LeaveCriticalSection(&g_wicCs);
        return 0;
    }

    IWICBitmapEncoder* pEncoder = nullptr;
    hr = g_pWicFactory->CreateEncoder(GUID_ContainerFormatJpeg, NULL, &pEncoder);
    if (FAILED(hr) || !pEncoder) {
        pStream->Release();
        LeaveCriticalSection(&g_wicCs);
        return 0;
    }

    hr = pEncoder->Initialize(pStream, WICBitmapEncoderNoCache);
    if (FAILED(hr)) {
        pEncoder->Release();
        pStream->Release();
        LeaveCriticalSection(&g_wicCs);
        return 0;
    }

    IWICBitmapFrameEncode* pFrame = nullptr;
    IPropertyBag2* pPropertyBag = nullptr;
    hr = pEncoder->CreateNewFrame(&pFrame, &pPropertyBag);
    if (FAILED(hr) || !pFrame) {
        pEncoder->Release();
        pStream->Release();
        LeaveCriticalSection(&g_wicCs);
        return 0;
    }

    if (pPropertyBag && quality > 0.0f && quality <= 1.0f) {
        PROPBAG2 option = { 0 };
        option.pstrName = (LPOLESTR)L"ImageQuality";
        VARIANT varValue;
        VariantInit(&varValue);
        varValue.vt = VT_R4;
        varValue.fltVal = quality;
        pPropertyBag->Write(1, &option, &varValue);
    }

    pFrame->Initialize(pPropertyBag);
    pFrame->SetSize(width, height);

    WICPixelFormatGUID targetFormat = GUID_WICPixelFormat24bppBGR;
    pFrame->SetPixelFormat(&targetFormat);

    uint32_t bufferSize = stride * height;
    IWICBitmap* pBitmap = nullptr;
    hr = g_pWicFactory->CreateBitmapFromMemory(
        width,
        height,
        GUID_WICPixelFormat32bppBGRA,
        stride,
        bufferSize,
        (BYTE*)pBgra,
        &pBitmap
    );

    IWICFormatConverter* pConverter = nullptr;
    if (SUCCEEDED(hr) && pBitmap) {
        hr = g_pWicFactory->CreateFormatConverter(&pConverter);
        if (SUCCEEDED(hr) && pConverter) {
            hr = pConverter->Initialize(
                pBitmap,
                GUID_WICPixelFormat24bppBGR,
                WICBitmapDitherTypeNone,
                NULL,
                0.0,
                WICBitmapPaletteTypeCustom
            );
        }
    }

    if (SUCCEEDED(hr) && pConverter) {
        hr = pFrame->WriteSource(pConverter, NULL);
        if (SUCCEEDED(hr)) {
            pFrame->Commit();
            pEncoder->Commit();
        }
    }

    int encodedBytes = 0;
    if (SUCCEEDED(hr)) {
        HGLOBAL hMem = NULL;
        if (SUCCEEDED(GetHGlobalFromStream(pStream, &hMem)) && hMem) {
            size_t dataSize = GlobalSize(hMem);
            if (dataSize > 0 && dataSize <= outBufCapacity) {
                void* pData = GlobalLock(hMem);
                if (pData) {
                    memcpy(pOutBuf, pData, dataSize);
                    GlobalUnlock(hMem);
                    encodedBytes = (int)dataSize;
                }
            }
        }
    }

    if (pConverter) pConverter->Release();
    if (pBitmap) pBitmap->Release();

    if (pPropertyBag) pPropertyBag->Release();
    pFrame->Release();
    pEncoder->Release();
    pStream->Release();

    LeaveCriticalSection(&g_wicCs);
    return encodedBytes;
}
