// server/native/aion_bridge.cpp
// Aion Classic 5.0 — Native C++ Execution Engine Bridge
// Developed by Lost Academy Group
//
// Layer: C++ (Núcleo Nativo de Execução do AION)
// Direct Win32 / COM native execution core:
// - Win32 Process Management & Job Object Coupling
// - Shared-Memory Frame Capture (Local\AionFrameBuffer) & WIC SIMD Hardware Accelerated JPEG Encoding
// - Zero-Delay Win32 Input Injection & Kernel-Space Cursor Alignment
// - Version.dll Shared Memory Synchronization (Local\AionWebPortInputState & Local\AionWebPortReturnToLoginEvent)
// - CryEngine CXConsole Memory CVar Manipulation (r_Fullscreen = 0)
// - Windows Core Audio (WASAPI) Session Mute Control

#define _WIN32_WINNT 0x0601
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef _CRT_SECURE_NO_WARNINGS
#define _CRT_SECURE_NO_WARNINGS
#endif

#include <windows.h>
#include <psapi.h>
#include <wincodec.h>
#include <mmdeviceapi.h>
#include <audiopolicy.h>
#include <endpointvolume.h>
#include <fcntl.h>
#include <io.h>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>
#include <chrono>
#include <thread>
#include <algorithm>
#include <sstream>
#include <mutex>
#include <unordered_map>

#pragma comment(lib, "kernel32.lib")
#pragma comment(lib, "user32.lib")
#pragma comment(lib, "gdi32.lib")
#pragma comment(lib, "ole32.lib")
#pragma comment(lib, "windowscodecs.lib")
#pragma comment(lib, "oleaut32.lib")
#pragma comment(lib, "psapi.lib")

// ── EXTERNAL WIC SIMD JPEG ENCODER (wic_jpeg.cpp) ────────────────────────────
extern "C" int wic_encode_bgra_to_jpeg(
    const uint8_t* pBgra,
    uint32_t width,
    uint32_t height,
    uint32_t stride,
    uint8_t* pOutBuf,
    uint32_t outBufCapacity,
    float quality
);

// ── VERSION AND CONSTANTS ───────────────────────────────────────────────────
static const char* BRIDGE_VERSION = "1.2.4";

#define JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE 0x00002000
#define SWP_NOSENDCHANGING 0x0400

// ── AION WEBPORT SHARED INPUT STATE (1024 BYTES) ─────────────────────────────
#pragma pack(push, 1)
struct AionWebPortInputState {
    uint32_t magic;                     // 0x41494E50 ('AINP')
    uint32_t version;                   // 1
    int32_t virtual_x;
    int32_t virtual_y;
    int32_t client_width;
    int32_t client_height;
    uint32_t mouse_buttons;
    uint32_t modifiers;
    uint8_t key_states[256];
    uint64_t active_hcursor;
    int32_t cursor_visible;
    uint32_t cursor_shape_id;
    uint32_t intercepted_exit_count;
    uint32_t last_exit_reason;
    uint32_t return_to_login_requested;
    uint32_t focus_isolated;
    uint64_t last_input_timestamp_ms;
    uint8_t active_session_id[64];
    uint32_t active_session_count;
    uint32_t voice_command_code;
    uint32_t voice_command_seq;
    char voice_target_spec[64];
    uint8_t reserved[556];
};
#pragma pack(pop)
static_assert(sizeof(AionWebPortInputState) == 1024, "AionWebPortInputState must be exactly 1024 bytes");

static AionWebPortInputState* GetSharedInputState(DWORD targetPid = 0, bool createIfMissing = true);

struct WebPortSessionInfo {
    std::string sessionId;
    uint64_t registeredTime;
    uint64_t lastActiveTime;
    int32_t width;
    int32_t height;
};

class WebPortSessionManager {
public:
    static WebPortSessionManager& Get() {
        static WebPortSessionManager s_mgr;
        return s_mgr;
    }

    bool Register(const std::string& sessionId, int32_t w = 1920, int32_t h = 1080, DWORD targetPid = 0) {
        if (sessionId.empty()) return false;
        std::lock_guard<std::mutex> lock(m_mutex);
        WebPortSessionInfo info;
        info.sessionId = sessionId;
        info.registeredTime = GetTickCount64();
        info.lastActiveTime = info.registeredTime;
        info.width = w;
        info.height = h;
        m_sessions[sessionId] = info;

        AionWebPortInputState* pState = GetSharedInputState(targetPid);
        if (pState) {
            pState->active_session_count = (uint32_t)m_sessions.size();
            size_t len = min(sessionId.size(), (size_t)63);
            memset(pState->active_session_id, 0, 64);
            memcpy(pState->active_session_id, sessionId.c_str(), len);
        }
        return true;
    }

    bool Unregister(const std::string& sessionId, DWORD targetPid = 0) {
        std::lock_guard<std::mutex> lock(m_mutex);
        m_sessions.erase(sessionId);
        AionWebPortInputState* pState = GetSharedInputState(targetPid);
        if (pState) {
            pState->active_session_count = (uint32_t)m_sessions.size();
        }
        return true;
    }

    uint32_t Count() {
        std::lock_guard<std::mutex> lock(m_mutex);
        return (uint32_t)m_sessions.size();
    }

    bool Has(const std::string& sessionId) {
        std::lock_guard<std::mutex> lock(m_mutex);
        return m_sessions.find(sessionId) != m_sessions.end();
    }

private:
    std::mutex m_mutex;
    std::unordered_map<std::string, WebPortSessionInfo> m_sessions;
};

struct SharedInputMapping {
    HANDLE hMap = NULL;
    AionWebPortInputState* pState = nullptr;
};

static std::mutex g_sharedInputMutex;
static std::unordered_map<DWORD, SharedInputMapping> g_sharedInputByPid;

static AionWebPortInputState* GetSharedInputState(DWORD targetPid, bool createIfMissing) {
    std::lock_guard<std::mutex> lock(g_sharedInputMutex);
    auto it = g_sharedInputByPid.find(targetPid);
    if (it != g_sharedInputByPid.end() && it->second.pState) {
        return it->second.pState;
    }

    char mapName[128] = { 0 };
    if (targetPid != 0) {
        sprintf_s(mapName, "Local\\AionWebPortInputState_%lu", targetPid);
    } else {
        strcpy_s(mapName, "Local\\AionWebPortInputState");
    }

    HANDLE hMap = OpenFileMappingA(FILE_MAP_ALL_ACCESS, FALSE, mapName);
    if (!hMap && createIfMissing) {
        hMap = CreateFileMappingA(
            INVALID_HANDLE_VALUE,
            NULL,
            PAGE_READWRITE,
            0,
            sizeof(AionWebPortInputState),
            mapName
        );
    }

    if (hMap) {
        void* pView = MapViewOfFile(hMap, FILE_MAP_ALL_ACCESS, 0, 0, sizeof(AionWebPortInputState));
        if (pView) {
            auto* pState = reinterpret_cast<AionWebPortInputState*>(pView);
            if (pState->magic != 0x41494E50) {
                memset(pState, 0, sizeof(AionWebPortInputState));
                pState->magic = 0x41494E50;
                pState->version = 1;
                pState->virtual_x = 960;
                pState->virtual_y = 540;
                pState->client_width = 1920;
                pState->client_height = 1080;
                pState->cursor_visible = 1;
                pState->cursor_shape_id = 1;
                pState->focus_isolated = 1;
            }
            g_sharedInputByPid[targetPid] = SharedInputMapping{ hMap, pState };
            return pState;
        }
        CloseHandle(hMap);
    }
    return NULL;
}

// ── DESKTOP & WINDOW DISCOVERY ───────────────────────────────────────────────
static std::unordered_map<DWORD, HWND> g_cachedHwndByPid;
static std::unordered_map<DWORD, HWND> g_lastFocusedHwndByPid;

static std::wstring ToWide(const std::string& str) {
    if (str.empty()) return L"";
    int size = MultiByteToWideChar(CP_UTF8, 0, str.c_str(), (int)str.size(), NULL, 0);
    std::wstring w(size, 0);
    MultiByteToWideChar(CP_UTF8, 0, str.c_str(), (int)str.size(), &w[0], size);
    return w;
}

static std::string ToLower(std::string s) {
    std::transform(s.begin(), s.end(), s.begin(), [](unsigned char c){ return (char)std::tolower(c); });
    return s;
}

static std::string GetProcessNameForPid(DWORD pid) {
    if (pid == 0) return "";
    HANDLE hProc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
    if (!hProc) return "";
    wchar_t buf[1024] = {0};
    DWORD size = 1024;
    std::string res;
    if (QueryFullProcessImageNameW(hProc, 0, buf, &size)) {
        char mb[2048] = {0};
        WideCharToMultiByte(CP_UTF8, 0, buf, size, mb, sizeof(mb) - 1, NULL, NULL);
        res = ToLower(mb);
    }
    CloseHandle(hProc);
    return res;
}

static std::string GetProcessNameForHwnd(HWND hwnd) {
    if (!hwnd || !IsWindow(hwnd)) return "";
    DWORD pid = 0;
    GetWindowThreadProcessId(hwnd, &pid);
    return GetProcessNameForPid(pid);
}

static bool IsProcessAliveByPid(DWORD pid) {
    if (pid == 0) return true;
    HANDLE hProc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
    if (!hProc) return false;
    DWORD exitCode = 0;
    BOOL ok = GetExitCodeProcess(hProc, &exitCode);
    CloseHandle(hProc);
    return (ok && exitCode == STILL_ACTIVE);
}

static bool IsAionBinaryName(const std::string& procName) {
    if (procName.empty()) return false;
    std::string base = procName;
    std::replace(base.begin(), base.end(), '\\', '/');
    size_t pos = base.rfind('/');
    std::string last = (pos != std::string::npos) ? base.substr(pos + 1) : base;

    static const char* ignored[] = {
        "chrome.exe", "msedge.exe", "firefox.exe", "brave.exe", "opera.exe",
        "electron.exe", "code.exe", "node.exe", "powershell.exe", "cmd.exe",
        "python.exe", "explorer.exe", "windowsterminal.exe", "antigravity.exe",
        "cursor.exe"
    };
    for (const char* ign : ignored) {
        if (last == ign) return false;
    }

    return (last == "aion.bin" || last == "aion.exe" ||
            last == "lostacademy.bin" || last == "lostacademy.exe" ||
            procName.find("aion.bin") != std::string::npos ||
            procName.find("lostacademy.bin") != std::string::npos);
}

static bool IsAionGameWindow(HWND hwnd) {
    if (!hwnd || !IsWindow(hwnd)) return false;
    RECT rect = {0};
    GetClientRect(hwnd, &rect);
    int w = rect.right - rect.left;
    int h = rect.bottom - rect.top;
    if (w < 300 || h < 300) return false;

    std::string procName = GetProcessNameForHwnd(hwnd);
    return IsAionBinaryName(procName);
}

struct FindPidContext {
    DWORD targetPid;
    HWND matched;
};

static BOOL CALLBACK EnumWndCallback(HWND hwnd, LPARAM lParam) {
    auto* ctx = reinterpret_cast<FindPidContext*>(lParam);
    if (!ctx) return TRUE;
    if (ctx->targetPid != 0) {
        DWORD wndPid = 0;
        GetWindowThreadProcessId(hwnd, &wndPid);
        if (wndPid != ctx->targetPid) return TRUE;
    }
    if (IsAionGameWindow(hwnd)) {
        ctx->matched = hwnd;
        return FALSE; // stop enumeration
    }
    return TRUE;
}

static BOOL CALLBACK EnumDesktopCallback(LPWSTR deskName, LPARAM lParam) {
    auto* ctx = reinterpret_cast<FindPidContext*>(lParam);
    HDESK hDesk = OpenDesktopW(deskName, 0, FALSE, 0x01FF);
    if (!hDesk) return TRUE;
    EnumDesktopWindows(hDesk, EnumWndCallback, lParam);
    if (ctx && ctx->matched) {
        SetThreadDesktop(hDesk);
        return FALSE;
    }
    CloseDesktop(hDesk);
    return TRUE;
}

static void EnsureInteractiveDesktop() {
    POINT pt = {0};
    if (!GetCursorPos(&pt)) {
        HDESK hDesk = OpenDesktopW(L"Default", 0, FALSE, 0x01FF);
        if (hDesk) SetThreadDesktop(hDesk);
    }
}

// ── SPLASH & POPUP WINDOW SUPPRESSION ───────────────────────────────────────
struct SuppressPidContext {
    DWORD targetPid;
    bool anyHidden;
};

static BOOL CALLBACK SuppressWindowCallback(HWND hwnd, LPARAM lParam) {
    if (!hwnd || !IsWindow(hwnd)) return TRUE;
    auto* ctx = reinterpret_cast<SuppressPidContext*>(lParam);
    DWORD wndPid = 0;
    GetWindowThreadProcessId(hwnd, &wndPid);
    if (wndPid == 0) return TRUE;

    bool match = false;
    if (ctx->targetPid != 0) {
        match = (wndPid == ctx->targetPid);
    } else {
        std::string procName = GetProcessNameForHwnd(hwnd);
        if (IsAionBinaryName(procName)) match = true;
    }

    if (match) {
        LONG_PTR style = GetWindowLongPtrW(hwnd, GWL_STYLE);
        LONG_PTR exStyle = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        RECT r = {0};
        GetWindowRect(hwnd, &r);
        bool isVis = (IsWindowVisible(hwnd) != 0) || ((style & WS_VISIBLE) != 0);
        bool onScreen = (r.left > -30000 && r.top > -30000 && (r.right - r.left > 0));

        if (isVis || onScreen) {
            ShowWindow(hwnd, SW_HIDE);
            SetWindowLongPtrW(hwnd, GWL_STYLE, style & ~WS_VISIBLE);
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, exStyle | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE);
            SetWindowPos(
                hwnd,
                HWND_BOTTOM,
                -32000,
                -32000,
                0,
                0,
                SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_HIDEWINDOW | SWP_NOSENDCHANGING
            );
            ctx->anyHidden = true;
        }
    }
    return TRUE;
}

static void SuppressAionSplashAndPopups(DWORD targetPid) {
    SuppressPidContext ctx{ targetPid, false };
    EnumWindows(SuppressWindowCallback, reinterpret_cast<LPARAM>(&ctx));

    HWINSTA hWinSta = OpenWindowStationW(L"WinSta0", FALSE, 0x037F);
    if (hWinSta) {
        EnumDesktopsW(hWinSta, [](LPWSTR deskName, LPARAM lP) -> BOOL {
            HDESK hDesk = OpenDesktopW(deskName, 0, FALSE, 0x01FF);
            if (hDesk) {
                EnumDesktopWindows(hDesk, SuppressWindowCallback, lP);
                CloseDesktop(hDesk);
            }
            return TRUE;
        }, reinterpret_cast<LPARAM>(&ctx));
        CloseWindowStation(hWinSta);
    }
}


static HWND FindAionWindow(DWORD targetPid = 0) {
    EnsureInteractiveDesktop();

    auto it = g_cachedHwndByPid.find(targetPid);
    if (it != g_cachedHwndByPid.end() && it->second && IsAionGameWindow(it->second)) {
        if (targetPid == 0) return it->second;
        DWORD cachedPid = 0;
        GetWindowThreadProcessId(it->second, &cachedPid);
        if (cachedPid == targetPid) return it->second;
    }

    // 1. Direct class search (enumerate all matching windows when targetPid is set)
    const wchar_t* classes[] = {
        L"AIONClientWndClass1.0", L"AION Client", L"CryENGINE", L"AIONClientWndClass1"
    };
    for (const wchar_t* cls : classes) {
        HWND h = NULL;
        while ((h = FindWindowExW(NULL, h, cls, NULL)) != NULL) {
            if (targetPid != 0) {
                DWORD pid = 0;
                GetWindowThreadProcessId(h, &pid);
                if (pid != targetPid) continue;
            }
            if (IsAionGameWindow(h)) {
                g_cachedHwndByPid[targetPid] = h;
                return h;
            }
        }
    }

    // 2. Desktop enumeration across WinSta0
    FindPidContext ctx{ targetPid, NULL };
    EnumWindows(EnumWndCallback, reinterpret_cast<LPARAM>(&ctx));
    if (!ctx.matched) {
        HWINSTA hWinSta = OpenWindowStationW(L"WinSta0", FALSE, 0x037F);
        if (hWinSta) {
            EnumDesktopsW(hWinSta, EnumDesktopCallback, reinterpret_cast<LPARAM>(&ctx));
            CloseWindowStation(hWinSta);
        }
    }

    if (ctx.matched) {
        g_cachedHwndByPid[targetPid] = ctx.matched;
        return ctx.matched;
    }

    return NULL;
}

// ── CRYENGINE CVAR RFULLSCREEN MEMORY CLEARING ──────────────────────────────
struct RFullscreenCacheEntry {
    uintptr_t valPtr = 0;
    uint32_t checkCounter = 0;
};
static std::unordered_map<DWORD, RFullscreenCacheEntry> g_rFullscreenByPid;

static uintptr_t ReadProcU64(HANDLE hProc, uintptr_t addr) {
    if (addr <= 0x10000) return 0;
    uint64_t val = 0;
    SIZE_T readBytes = 0;
    if (ReadProcessMemory(hProc, (LPCVOID)addr, &val, 8, &readBytes) && readBytes == 8) {
        return (uintptr_t)val;
    }
    return 0;
}

static void DisableRFullscreenCvar(HWND hwnd) {
    if (!hwnd) return;
    DWORD pid = 0;
    GetWindowThreadProcessId(hwnd, &pid);
    if (pid == 0) return;

    auto& entry = g_rFullscreenByPid[pid];
    if (entry.valPtr > 0x10000) {
        entry.checkCounter++;
        if ((entry.checkCounter & 0xFF) != 0) return;
    }

    HANDLE hProc = OpenProcess(PROCESS_VM_READ | PROCESS_VM_WRITE | PROCESS_VM_OPERATION | PROCESS_QUERY_INFORMATION, FALSE, pid);
    if (!hProc) return;

    if (entry.valPtr > 0x10000) {
        int curVal = 0;
        SIZE_T readBytes = 0;
        if (ReadProcessMemory(hProc, (LPCVOID)entry.valPtr, &curVal, 4, &readBytes) && readBytes == 4) {
            if (curVal != 0) {
                int zero = 0;
                SIZE_T written = 0;
                WriteProcessMemory(hProc, (LPVOID)entry.valPtr, &zero, 4, &written);
            }
            CloseHandle(hProc);
            return;
        }
        entry.valPtr = 0;
    }

    HMODULE hMod = NULL;
    DWORD needed = 0;
    uintptr_t aionBase = 0x140000000;
    if (K32EnumProcessModulesEx(hProc, &hMod, sizeof(hMod), &needed, 0x03) && hMod) {
        aionBase = (uintptr_t)hMod;
    }

    uintptr_t g_pISystem = ReadProcU64(hProc, aionBase + 0x1279d0);
    if (g_pISystem <= 0x10000) { CloseHandle(hProc); return; }

    uintptr_t pConsole = ReadProcU64(hProc, g_pISystem + 0x26f0);
    if (pConsole <= 0x10000) { CloseHandle(hProc); return; }

    uintptr_t mapHead = ReadProcU64(hProc, pConsole + 0x130);
    if (mapHead <= 0x10000) { CloseHandle(hProc); return; }

    uintptr_t root = ReadProcU64(hProc, mapHead + 0x08);
    if (root <= 0x10000 || root == mapHead) { CloseHandle(hProc); return; }

    std::vector<uintptr_t> stack;
    stack.reserve(64);
    stack.push_back(root);
    size_t visited = 0;

    while (!stack.empty()) {
        uintptr_t node = stack.back();
        stack.pop_back();

        if (node <= 0x10000 || node == mapHead || visited > 4096) continue;
        visited++;

        uint8_t nodeBuf[0x48] = {0};
        SIZE_T readBytes = 0;
        if (!ReadProcessMemory(hProc, (LPCVOID)node, nodeBuf, 0x48, &readBytes) || readBytes < 0x48) {
            continue;
        }

        if (nodeBuf[0x19] != 0) continue; // _Isnil

        uintptr_t left = *reinterpret_cast<uint64_t*>(&nodeBuf[0x00]);
        uintptr_t right = *reinterpret_cast<uint64_t*>(&nodeBuf[0x10]);
        uint64_t strSize = *reinterpret_cast<uint64_t*>(&nodeBuf[0x30]);
        uint64_t strCap = *reinterpret_cast<uint64_t*>(&nodeBuf[0x38]);
        uintptr_t icvar = *reinterpret_cast<uint64_t*>(&nodeBuf[0x40]);

        if (strSize == 12 && icvar > 0x10000) {
            char keyBytes[13] = {0};
            bool keyOk = false;
            if (strCap < 16) {
                memcpy(keyBytes, &nodeBuf[0x20], 12);
                keyOk = true;
            } else {
                uintptr_t strPtr = *reinterpret_cast<uint64_t*>(&nodeBuf[0x20]);
                if (strPtr > 0x10000) {
                    SIZE_T kRead = 0;
                    if (ReadProcessMemory(hProc, (LPCVOID)strPtr, keyBytes, 12, &kRead) && kRead == 12) {
                        keyOk = true;
                    }
                }
            }

            if (keyOk && _stricmp(keyBytes, "r_fullscreen") == 0) {
                uintptr_t valPtr = ReadProcU64(hProc, icvar + 0xa8);
                if (valPtr > 0x10000) {
                    int zero = 0;
                    SIZE_T written = 0;
                    WriteProcessMemory(hProc, (LPVOID)valPtr, &zero, 4, &written);
                    entry.valPtr = valPtr;
                    break;
                }
            }
        }

        if (right > 0x10000 && right != mapHead) stack.push_back(right);
        if (left > 0x10000 && left != mapHead) stack.push_back(left);
    }

    CloseHandle(hProc);
}

// ── KERNEL-SPACE CURSOR ALIGNMENT FOR OFFSCREEN WINDOWS ──────────────────────
struct AlignWinCache {
    int lastX = -999999;
    int lastY = -999999;
    uint32_t cvarCounter = 0;
};
static std::unordered_map<uintptr_t, AlignWinCache> g_alignWinCache;

static void AlignHiddenWindowToCursor(HWND hwnd, int clientX, int clientY) {
    if (!hwnd) return;
    auto& wc = g_alignWinCache[(uintptr_t)hwnd];

    if (++wc.cvarCounter % 32 == 0) {
        DisableRFullscreenCvar(hwnd);
    }

    if (IsWindowVisible(hwnd)) return;

    POINT curPt = {0};
    if (!GetCursorPos(&curPt)) return;

    RECT winRect = {0};
    POINT clientZero = {0};
    GetWindowRect(hwnd, &winRect);
    ClientToScreen(hwnd, &clientZero);

    int borderX = clientZero.x - winRect.left;
    int borderY = clientZero.y - winRect.top;

    int targetWinX = curPt.x - clientX - borderX;
    int targetWinY = curPt.y - clientY - borderY;

    if (abs(wc.lastX - targetWinX) > 1 || abs(wc.lastY - targetWinY) > 1) {
        SetWindowPos(
            hwnd,
            HWND_BOTTOM,
            targetWinX,
            targetWinY,
            0,
            0,
            SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_HIDEWINDOW | SWP_NOSENDCHANGING
        );
        wc.lastX = targetWinX;
        wc.lastY = targetWinY;
    }
}

static void FocusAionWindow(HWND hwnd, bool isVisible) {
    DisableRFullscreenCvar(hwnd);
    PostMessageW(hwnd, WM_ACTIVATEAPP, 1, 0);
    PostMessageW(hwnd, WM_ACTIVATE, 1, 0);
    PostMessageW(hwnd, WM_SETFOCUS, 0, 0);
}

static void TypeTextToHwnd(HWND hwnd, const std::string& text) {
    FocusAionWindow(hwnd, false);
    std::wstring wtext = ToWide(text);
    for (wchar_t ch : wtext) {
        PostMessageW(hwnd, WM_CHAR, (WPARAM)ch, 1);
        std::this_thread::sleep_for(std::chrono::milliseconds(18));
    }
}

static inline LPARAM MakeLparam(int x, int y) {
    return (LPARAM)(((y & 0xFFFF) << 16) | (x & 0xFFFF));
}

// ── FAST INLINE JSON PARSER FOR INPUT EVENTS ────────────────────────────────
struct JsonValue {
    std::string raw;

    std::string getString(const std::string& key, const std::string& defVal = "") const {
        std::string pattern = "\"" + key + "\"";
        size_t p = raw.find(pattern);
        if (p == std::string::npos) return defVal;
        p = raw.find(':', p + pattern.size());
        if (p == std::string::npos) return defVal;
        p = raw.find_first_not_of(" \t\r\n", p + 1);
        if (p == std::string::npos || raw[p] != '"') return defVal;
        size_t end = raw.find('"', p + 1);
        if (end == std::string::npos) return defVal;
        return raw.substr(p + 1, end - (p + 1));
    }

    double getDouble(const std::string& key, double defVal = 0.0) const {
        std::string pattern = "\"" + key + "\"";
        size_t p = raw.find(pattern);
        if (p == std::string::npos) return defVal;
        p = raw.find(':', p + pattern.size());
        if (p == std::string::npos) return defVal;
        p = raw.find_first_not_of(" \t\r\n", p + 1);
        if (p == std::string::npos) return defVal;
        char* endPtr = nullptr;
        double val = strtod(&raw[p], &endPtr);
        if (endPtr == &raw[p]) return defVal;
        return val;
    }

    int64_t getInt(const std::string& key, int64_t defVal = 0) const {
        std::string pattern = "\"" + key + "\"";
        size_t p = raw.find(pattern);
        if (p == std::string::npos) return defVal;
        p = raw.find(':', p + pattern.size());
        if (p == std::string::npos) return defVal;
        p = raw.find_first_not_of(" \t\r\n", p + 1);
        if (p == std::string::npos) return defVal;
        char* endPtr = nullptr;
        int64_t val = _strtoi64(&raw[p], &endPtr, 10);
        if (endPtr == &raw[p]) return defVal;
        return val;
    }

    bool getBool(const std::string& key, bool defVal = false) const {
        std::string pattern = "\"" + key + "\"";
        size_t p = raw.find(pattern);
        if (p == std::string::npos) return defVal;
        p = raw.find(':', p + pattern.size());
        if (p == std::string::npos) return defVal;
        p = raw.find_first_not_of(" \t\r\n", p + 1);
        if (p == std::string::npos) return defVal;
        if (raw.compare(p, 4, "true") == 0) return true;
        if (raw.compare(p, 5, "false") == 0) return false;
        if (raw[p] == '1') return true;
        if (raw[p] == '0') return false;
        return defVal;
    }

    bool hasKey(const std::string& key) const {
        std::string pattern = "\"" + key + "\"";
        return raw.find(pattern) != std::string::npos;
    }
};

static uint32_t ResolveKeyCode(const JsonValue& ev) {
    int64_t kc = ev.getInt("keyCode", 0);
    if (kc > 0) return (uint32_t)kc;

    std::string keyStr = ev.getString("key");
    if (keyStr.size() == 1) {
        wchar_t wch = (wchar_t)keyStr[0];
        SHORT v = VkKeyScanW(wch);
        if (v != -1 && (v & 0xFF) > 0) {
            return (uint32_t)(v & 0xFF);
        }
    }

    std::string codeStr = ev.getString("code");
    if (codeStr.rfind("Key", 0) == 0 && codeStr.size() == 4) {
        return (uint32_t)toupper(codeStr[3]);
    }
    if (codeStr.rfind("Digit", 0) == 0 && codeStr.size() == 6) {
        return (uint32_t)codeStr[5];
    }
    if (codeStr == "Space") return 0x20;
    if (codeStr == "Enter" || codeStr == "NumpadEnter") return 0x0D;
    if (codeStr == "Escape") return 0x1B;
    if (codeStr == "Tab") return 0x09;
    if (codeStr == "Backspace") return 0x08;
    if (codeStr == "Delete") return 0x2E;
    if (codeStr == "Insert") return 0x2D;
    if (codeStr == "Home") return 0x24;
    if (codeStr == "End") return 0x23;
    if (codeStr == "PageUp") return 0x21;
    if (codeStr == "PageDown") return 0x22;
    if (codeStr == "ArrowLeft") return 0x25;
    if (codeStr == "ArrowUp") return 0x26;
    if (codeStr == "ArrowRight") return 0x27;
    if (codeStr == "ArrowDown") return 0x28;
    if (codeStr == "ShiftLeft" || codeStr == "ShiftRight") return 0x10;
    if (codeStr == "ControlLeft" || codeStr == "ControlRight") return 0x11;
    if (codeStr == "AltLeft" || codeStr == "AltRight") return 0x12;

    if (codeStr.size() >= 2 && codeStr[0] == 'F') {
        int fnum = atoi(codeStr.c_str() + 1);
        if (fnum >= 1 && fnum <= 12) {
            return 0x70 + (fnum - 1);
        }
    }

    return 0;
}

// ── CORE AUDIO WASAPI SESSION MUTE ──────────────────────────────────────────
static bool SetAionAudioMute(bool mute, DWORD targetPid = 0) {
    HWND hwnd = FindAionWindow(targetPid);
    DWORD resolvedPid = targetPid;
    if (hwnd) {
        if (resolvedPid == 0) GetWindowThreadProcessId(hwnd, &resolvedPid);
        if (!mute) FocusAionWindow(hwnd, false);
    }

    CoInitializeEx(NULL, COINIT_MULTITHREADED);
    IMMDeviceEnumerator* pEnum = NULL;
    HRESULT hr = CoCreateInstance(__uuidof(MMDeviceEnumerator), NULL, CLSCTX_ALL, __uuidof(IMMDeviceEnumerator), (void**)&pEnum);
    if (FAILED(hr) || !pEnum) return false;

    bool mutedAny = false;
    for (int role = 0; role <= 2; ++role) {
        IMMDevice* pDevice = NULL;
        if (SUCCEEDED(pEnum->GetDefaultAudioEndpoint(eRender, (ERole)role, &pDevice)) && pDevice) {
            IAudioSessionManager2* pMgr2 = NULL;
            if (SUCCEEDED(pDevice->Activate(__uuidof(IAudioSessionManager2), CLSCTX_ALL, NULL, (void**)&pMgr2)) && pMgr2) {
                IAudioSessionEnumerator* pSessEnum = NULL;
                if (SUCCEEDED(pMgr2->GetSessionEnumerator(&pSessEnum)) && pSessEnum) {
                    int count = 0;
                    if (SUCCEEDED(pSessEnum->GetCount(&count))) {
                        for (int i = 0; i < count; ++i) {
                            IAudioSessionControl* pCtrl = NULL;
                            if (SUCCEEDED(pSessEnum->GetSession(i, &pCtrl)) && pCtrl) {
                                IAudioSessionControl2* pCtrl2 = NULL;
                                if (SUCCEEDED(pCtrl->QueryInterface(__uuidof(IAudioSessionControl2), (void**)&pCtrl2)) && pCtrl2) {
                                    DWORD sessPid = 0;
                                    if (SUCCEEDED(pCtrl2->GetProcessId(&sessPid)) && sessPid != 0) {
                                        bool isMatch = false;
                                        if (targetPid != 0) {
                                            isMatch = (sessPid == targetPid);
                                        } else {
                                            std::string procName = GetProcessNameForPid(sessPid);
                                            isMatch = ((resolvedPid != 0 && sessPid == resolvedPid) || IsAionBinaryName(procName));
                                        }
                                        if (isMatch) {
                                            ISimpleAudioVolume* pVol = NULL;
                                            if (SUCCEEDED(pCtrl->QueryInterface(__uuidof(ISimpleAudioVolume), (void**)&pVol)) && pVol) {
                                                if (SUCCEEDED(pVol->SetMute(mute ? TRUE : FALSE, NULL))) {
                                                    mutedAny = true;
                                                }
                                                pVol->Release();
                                            }
                                        }
                                    }
                                    pCtrl2->Release();
                                }
                                pCtrl->Release();
                            }
                        }
                    }
                    pSessEnum->Release();
                }
                pMgr2->Release();
            }
            pDevice->Release();
        }
    }
    pEnum->Release();
    return mutedAny;
}

// ── SHARED STATUS REPORTING ─────────────────────────────────────────────────
static void PrintSharedStatus(bool ackExit, DWORD targetPid = 0) {
    DWORD resolvedPid = targetPid;
    if (resolvedPid == 0) {
        HWND hwnd = FindAionWindow(0);
        if (hwnd) GetWindowThreadProcessId(hwnd, &resolvedPid);
    }

    AionWebPortInputState* pState = GetSharedInputState(resolvedPid, targetPid == 0);
    if (!pState) {
        printf("{\"active\":false,\"pid\":%lu}\n", resolvedPid);
        fflush(stdout);
        return;
    }

    uint32_t cursorShapeId = pState->cursor_shape_id;
    uint64_t activeHcursor = pState->active_hcursor;
    uint32_t interceptedExitCount = pState->intercepted_exit_count;
    uint32_t lastExitReason = pState->last_exit_reason;
    bool returnToLogin = (pState->return_to_login_requested != 0);
    bool focusIsolated = (pState->focus_isolated != 0);
    int32_t vx = pState->virtual_x;
    int32_t vy = pState->virtual_y;

    if (ackExit) {
        pState->return_to_login_requested = 0;
        char evName[128] = { 0 };
        if (resolvedPid != 0) {
            sprintf_s(evName, "Local\\AionWebPortReturnToLoginEvent_%lu", resolvedPid);
        } else {
            strcpy_s(evName, "Local\\AionWebPortReturnToLoginEvent");
        }
        HANDLE hEv = OpenEventA(EVENT_MODIFY_STATE, FALSE, evName);
        if (hEv) {
            ResetEvent(hEv);
            CloseHandle(hEv);
        }
    }

    char sessStr[65] = {0};
    memcpy(sessStr, pState->active_session_id, 64);
    sessStr[64] = '\0';

    printf(
        "{\"active\":true,\"pid\":%lu,\"cursorShapeId\":%u,\"activeHCursor\":%llu,\"interceptedExitCount\":%u,\"lastExitReason\":%u,\"returnToLoginRequested\":%s,\"focusIsolated\":%s,\"virtualX\":%d,\"virtualY\":%d,\"activeSessionId\":\"%s\"}\n",
        resolvedPid,
        cursorShapeId,
        (unsigned long long)activeHcursor,
        interceptedExitCount,
        lastExitReason,
        returnToLogin ? "true" : "false",
        focusIsolated ? "true" : "false",
        vx,
        vy,
        sessStr
    );
    fflush(stdout);
}

// ── INPUT DISPATCHER ─────────────────────────────────────────────────────────
static bool DispatchEvent(const JsonValue& ev, DWORD defaultPid = 0) {
    std::string evType = ev.getString("type");
    if (evType.empty()) return false;

    DWORD targetPid = (DWORD)ev.getInt("pid", (int64_t)defaultPid);

    if (evType == "status") {
        bool ack = ev.getBool("ackExit", false);
        PrintSharedStatus(ack, targetPid);
        return true;
    }

    if (evType == "audio_mute") {
        bool muted = ev.getBool("muted", false);
        return SetAionAudioMute(muted, targetPid);
    }

    HWND hwnd = FindAionWindow(targetPid);
    if (!hwnd) return false;

    DWORD resolvedPid = targetPid;
    if (resolvedPid == 0) {
        GetWindowThreadProcessId(hwnd, &resolvedPid);
    }

    AionWebPortInputState* pState = GetSharedInputState(resolvedPid);
    if (pState && ev.hasKey("sessionId")) {
        std::string sessId = ev.getString("sessionId");
        size_t len = min(sessId.size(), (size_t)63);
        memset(pState->active_session_id, 0, 64);
        memcpy(pState->active_session_id, sessId.c_str(), len);
    }

    if (evType == "blur" || evType == "release_all") {
        int vx = 960, vy = 540;
        if (pState) {
            vx = pState->virtual_x;
            vy = pState->virtual_y;
            pState->focus_isolated = 0;
            pState->mouse_buttons = 0;
            pState->modifiers = 0;
            uint8_t prevKeys[256];
            memcpy(prevKeys, pState->key_states, 256);
            memset(pState->key_states, 0, 256);
            for (int k = 0; k < 256; ++k) {
                if (prevKeys[k] != 0) {
                    UINT scan = MapVirtualKeyW((UINT)k, 0);
                    LPARAM lpK = (LPARAM)(1u | (scan << 16) | (1u << 30) | (1u << 31));
                    PostMessageW(hwnd, WM_KEYUP, (WPARAM)k, lpK);
                }
            }
        }
        LPARAM lp = MakeLparam(vx, vy);
        PostMessageW(hwnd, WM_LBUTTONUP, 0, lp);
        PostMessageW(hwnd, WM_RBUTTONUP, 0, lp);
        PostMessageW(hwnd, WM_MBUTTONUP, 0, lp);
        const UINT commonVks[] = { 0x10, 0x11, 0x12, 0x57, 0x41, 0x53, 0x44, 0x51, 0x45, 0x20 };
        for (UINT vk : commonVks) {
            UINT scan = MapVirtualKeyW(vk, 0);
            LPARAM lpK = (LPARAM)(1u | (scan << 16) | (1u << 30) | (1u << 31));
            PostMessageW(hwnd, WM_KEYUP, (WPARAM)vk, lpK);
        }
        return true;
    }

    if (evType == "focus") {
        if (pState) pState->focus_isolated = 1;
        bool isVis = (IsWindowVisible(hwnd) != 0);
        FocusAionWindow(hwnd, isVis);
        g_lastFocusedHwndByPid[resolvedPid] = hwnd;
        return true;
    }

    if (evType == "voice_command") {
        FocusAionWindow(hwnd, false);
        std::string cmd = ev.getString("command");
        std::string spec = ev.getString("spec");
        if (spec.empty()) spec = ev.getString("transcript");

        if (pState) {
            uint32_t code = 0;
            if (cmd == "attack") code = 1;
            else if (cmd == "target") code = 2;
            else if (cmd == "jump") code = 3;
            else if (cmd == "sit_stand") code = 4;
            else if (cmd == "skill1") code = 5;
            pState->voice_command_code = code;
            pState->voice_command_seq++;
            size_t slen = min(spec.size(), (size_t)63);
            memset(pState->voice_target_spec, 0, 64);
            memcpy(pState->voice_target_spec, spec.c_str(), slen);
        }

        UINT vk = 0;
        if (cmd == "attack") vk = 0x43;         // KeyC (Attack)
        else if (cmd == "target") vk = 0x09;     // Tab (Target Cycle)
        else if (cmd == "jump") vk = 0x20;       // Space (Jump)
        else if (cmd == "sit_stand") vk = 0x58;  // KeyX (Sit / Stand)
        else if (cmd == "skill1") vk = 0x31;     // Digit1 (Skill 1)
        
        if (vk != 0) {
            UINT scan = MapVirtualKeyW(vk, 0);
            PostMessageW(hwnd, WM_KEYDOWN, (WPARAM)vk, (LPARAM)(1u | (scan << 16)));
            std::this_thread::sleep_for(std::chrono::milliseconds(25));
            PostMessageW(hwnd, WM_KEYUP, (WPARAM)vk, (LPARAM)(0xC0000000u | (scan << 16) | 1));
            return true;
        }
        return false;
    }

    if (evType == "login") {
        std::string u = ev.getString("username");
        std::string p = ev.getString("password");
        if (u.empty() || p.empty()) return false;

        RECT r = {0};
        GetClientRect(hwnd, &r);
        int gw = max(1, (int)(r.right - r.left));
        int gh = max(1, (int)(r.bottom - r.top));

        FocusAionWindow(hwnd, false);

        int accX = (int)(0.5208 * gw);
        int accY = (int)(0.4444 * gh);
        AlignHiddenWindowToCursor(hwnd, accX, accY);
        LPARAM lpAcc = MakeLparam(accX, accY);
        PostMessageW(hwnd, WM_MOUSEMOVE, 0, lpAcc);
        std::this_thread::sleep_for(std::chrono::milliseconds(30));
        PostMessageW(hwnd, WM_LBUTTONDOWN, MK_LBUTTON, lpAcc);
        std::this_thread::sleep_for(std::chrono::milliseconds(30));
        PostMessageW(hwnd, WM_LBUTTONUP, 0, lpAcc);
        std::this_thread::sleep_for(std::chrono::milliseconds(60));

        UINT endScan = MapVirtualKeyW(0x23, 0);
        PostMessageW(hwnd, WM_KEYDOWN, 0x23, (LPARAM)((endScan << 16) | 1));
        PostMessageW(hwnd, WM_KEYUP, 0x23, (LPARAM)(0xC0000000u | (endScan << 16) | 1));
        std::this_thread::sleep_for(std::chrono::milliseconds(15));
        UINT bsScan = MapVirtualKeyW(0x08, 0);
        for (int i = 0; i < 24; ++i) {
            PostMessageW(hwnd, WM_KEYDOWN, 0x08, (LPARAM)((bsScan << 16) | 1));
            PostMessageW(hwnd, WM_KEYUP, 0x08, (LPARAM)(0xC0000000u | (bsScan << 16) | 1));
            std::this_thread::sleep_for(std::chrono::milliseconds(5));
        }
        std::this_thread::sleep_for(std::chrono::milliseconds(40));
        TypeTextToHwnd(hwnd, u);
        std::this_thread::sleep_for(std::chrono::milliseconds(60));

        int pwdX = (int)(0.5208 * gw);
        int pwdY = (int)(0.4676 * gh);
        AlignHiddenWindowToCursor(hwnd, pwdX, pwdY);
        LPARAM lpPwd = MakeLparam(pwdX, pwdY);
        PostMessageW(hwnd, WM_MOUSEMOVE, 0, lpPwd);
        std::this_thread::sleep_for(std::chrono::milliseconds(30));
        PostMessageW(hwnd, WM_LBUTTONDOWN, MK_LBUTTON, lpPwd);
        std::this_thread::sleep_for(std::chrono::milliseconds(30));
        PostMessageW(hwnd, WM_LBUTTONUP, 0, lpPwd);
        std::this_thread::sleep_for(std::chrono::milliseconds(60));

        PostMessageW(hwnd, WM_KEYDOWN, 0x23, (LPARAM)((endScan << 16) | 1));
        PostMessageW(hwnd, WM_KEYUP, 0x23, (LPARAM)(0xC0000000u | (endScan << 16) | 1));
        std::this_thread::sleep_for(std::chrono::milliseconds(15));
        for (int i = 0; i < 24; ++i) {
            PostMessageW(hwnd, WM_KEYDOWN, 0x08, (LPARAM)((bsScan << 16) | 1));
            PostMessageW(hwnd, WM_KEYUP, 0x08, (LPARAM)(0xC0000000u | (bsScan << 16) | 1));
            std::this_thread::sleep_for(std::chrono::milliseconds(5));
        }
        std::this_thread::sleep_for(std::chrono::milliseconds(40));
        TypeTextToHwnd(hwnd, p);
        std::this_thread::sleep_for(std::chrono::milliseconds(80));

        int okX = (int)(0.5000 * gw);
        int okY = (int)(0.4981 * gh);
        AlignHiddenWindowToCursor(hwnd, okX, okY);
        LPARAM lpOk = MakeLparam(okX, okY);
        PostMessageW(hwnd, WM_MOUSEMOVE, 0, lpOk);
        std::this_thread::sleep_for(std::chrono::milliseconds(30));
        PostMessageW(hwnd, WM_LBUTTONDOWN, MK_LBUTTON, lpOk);
        std::this_thread::sleep_for(std::chrono::milliseconds(30));
        PostMessageW(hwnd, WM_LBUTTONUP, 0, lpOk);
        std::this_thread::sleep_for(std::chrono::milliseconds(40));

        UINT enterScan = MapVirtualKeyW(0x0D, 0);
        PostMessageW(hwnd, WM_KEYDOWN, 0x0D, (LPARAM)((enterScan << 16) | 1));
        std::this_thread::sleep_for(std::chrono::milliseconds(30));
        PostMessageW(hwnd, WM_KEYUP, 0x0D, (LPARAM)(0xC0000000u | (enterScan << 16) | 1));
        return true;
    }

    if (evType == "type_text") {
        std::string txt = ev.getString("text");
        if (!txt.empty()) {
            TypeTextToHwnd(hwnd, txt);
            return true;
        }
        return false;
    }

    if (evType == "char") {
        std::string chStr = ev.getString("char");
        if (chStr.empty()) chStr = ev.getString("key");
        if (!chStr.empty()) {
            std::wstring w = ToWide(chStr);
            if (!w.empty()) {
                if (g_lastFocusedHwndByPid[resolvedPid] != hwnd) {
                    FocusAionWindow(hwnd, false);
                    g_lastFocusedHwndByPid[resolvedPid] = hwnd;
                }
                PostMessageW(hwnd, WM_CHAR, (WPARAM)w[0], 1);
                return true;
            }
        }
        return false;
    }

    if (evType == "logout_player") {
        if (pState) {
            pState->return_to_login_requested = 1;
            pState->mouse_buttons = 0;
            pState->modifiers = 0;
            memset(pState->key_states, 0, 256);
        }
        UINT escScan = MapVirtualKeyW(0x1B, 0);
        if (g_lastFocusedHwndByPid[resolvedPid] != hwnd) {
            FocusAionWindow(hwnd, false);
            g_lastFocusedHwndByPid[resolvedPid] = hwnd;
        }
        PostMessageW(hwnd, WM_KEYDOWN, 0x1B, (LPARAM)((escScan << 16) | 1));
        PostMessageW(hwnd, WM_KEYUP, 0x1B, (LPARAM)(0xC0000000u | (escScan << 16) | 1));
        return true;
    }

    bool isVis = (IsWindowVisible(hwnd) != 0);
    RECT rect = {0};
    GetClientRect(hwnd, &rect);
    int gameW = max(1, (int)(rect.right - rect.left));
    int gameH = max(1, (int)(rect.bottom - rect.top));

    int x = 0, y = 0;
    if (ev.hasKey("normX") && ev.hasKey("normY")) {
        double nx = max(0.0, min(1.0, ev.getDouble("normX")));
        double ny = max(0.0, min(1.0, ev.getDouble("normY")));
        x = max(0, min(gameW - 1, (int)round(nx * gameW)));
        y = max(0, min(gameH - 1, (int)round(ny * gameH)));
    } else {
        x = (int)ev.getInt("x", 0);
        y = (int)ev.getInt("y", 0);
    }

    LPARAM lp = MakeLparam(x, y);

    if (pState) {
        pState->focus_isolated = 1;
        pState->client_width = gameW;
        pState->client_height = gameH;
        if (evType == "mousemove" || evType == "mousedown" || evType == "mouseup" || evType == "wheel" || evType == "world_click") {
            pState->virtual_x = x;
            pState->virtual_y = y;
        }
        uint32_t mods = 0;
        if (ev.getBool("shiftKey", false)) mods |= 1;
        if (ev.getBool("ctrlKey", false)) mods |= 2;
        if (ev.getBool("altKey", false)) mods |= 4;
        pState->modifiers = mods;
    }

    if (evType == "mousemove") {
        if (g_lastFocusedHwndByPid[resolvedPid] != hwnd) {
            FocusAionWindow(hwnd, isVis);
            g_lastFocusedHwndByPid[resolvedPid] = hwnd;
        } else {
            AlignHiddenWindowToCursor(hwnd, x, y);
        }
        uint32_t buttons = (uint32_t)ev.getInt("buttons", 0);
        if (pState) pState->mouse_buttons = (buttons & 0x07);
        WPARAM wp = 0;
        if (buttons & 1) wp |= MK_LBUTTON;
        if (buttons & 2) wp |= MK_RBUTTON;
        if (buttons & 4) wp |= MK_MBUTTON;
        PostMessageW(hwnd, WM_MOUSEMOVE, wp, lp);
        return true;
    }

    if (evType == "mousedown") {
        if (g_lastFocusedHwndByPid[resolvedPid] != hwnd) {
            FocusAionWindow(hwnd, isVis);
            g_lastFocusedHwndByPid[resolvedPid] = hwnd;
        } else {
            AlignHiddenWindowToCursor(hwnd, x, y);
        }
        int btn = (int)ev.getInt("button", 0);
        uint32_t curBtns = pState ? pState->mouse_buttons : 0;
        if (btn == 2) curBtns |= 2;
        else if (btn == 1) curBtns |= 4;
        else curBtns |= 1;
        if (pState) pState->mouse_buttons = curBtns;

        PostMessageW(hwnd, WM_MOUSEMOVE, 0, lp);
        if (btn == 2) PostMessageW(hwnd, WM_RBUTTONDOWN, MK_RBUTTON, lp);
        else if (btn == 1) PostMessageW(hwnd, WM_MBUTTONDOWN, MK_MBUTTON, lp);
        else PostMessageW(hwnd, WM_LBUTTONDOWN, MK_LBUTTON, lp);
        return true;
    }

    if (evType == "mouseup") {
        AlignHiddenWindowToCursor(hwnd, x, y);
        int btn = (int)ev.getInt("button", 0);
        uint32_t curBtns = pState ? pState->mouse_buttons : 0;
        if (btn == 2) {
            curBtns &= ~2;
            if (pState) pState->mouse_buttons = curBtns;
            PostMessageW(hwnd, WM_RBUTTONUP, 0, lp);
        } else if (btn == 1) {
            curBtns &= ~4;
            if (pState) pState->mouse_buttons = curBtns;
            PostMessageW(hwnd, WM_MBUTTONUP, 0, lp);
        } else {
            curBtns &= ~1;
            if (pState) pState->mouse_buttons = curBtns;
            PostMessageW(hwnd, WM_LBUTTONUP, 0, lp);
        }
        return true;
    }

    if (evType == "world_click") {
        if (g_lastFocusedHwndByPid[resolvedPid] != hwnd) {
            FocusAionWindow(hwnd, isVis);
            g_lastFocusedHwndByPid[resolvedPid] = hwnd;
        } else {
            AlignHiddenWindowToCursor(hwnd, x, y);
        }
        if (pState) {
            pState->virtual_x = x;
            pState->virtual_y = y;
            pState->mouse_buttons |= 1;
        }
        PostMessageW(hwnd, WM_MOUSEMOVE, 0, lp);
        PostMessageW(hwnd, WM_LBUTTONDOWN, MK_LBUTTON, lp);
        if (pState) pState->mouse_buttons &= ~1;
        PostMessageW(hwnd, WM_LBUTTONUP, 0, lp);
        return true;
    }

    if (evType == "wheel") {
        AlignHiddenWindowToCursor(hwnd, x, y);
        PostMessageW(hwnd, WM_MOUSEMOVE, 0, lp);
        double delta = ev.getDouble("deltaY", 0.0);
        int wheelAmt = (fabs(delta) <= 10.0) ? (int)(-delta * 120.0) : (int)(-delta);
        WPARAM wp = (WPARAM)(((uint32_t)(uint16_t)(int16_t)wheelAmt) << 16);
        PostMessageW(hwnd, WM_MOUSEWHEEL, wp, lp);
        return true;
    }

    if (evType == "keydown" || evType == "keyup") {
        if (g_lastFocusedHwndByPid[resolvedPid] != hwnd) {
            FocusAionWindow(hwnd, isVis);
            g_lastFocusedHwndByPid[resolvedPid] = hwnd;
        }
        bool ctrl = ev.getBool("ctrlKey", false);
        bool alt = ev.getBool("altKey", false);

        uint32_t keyCode = ResolveKeyCode(ev);
        if (pState && keyCode > 0 && keyCode < 256) {
            pState->key_states[keyCode] = (evType == "keydown") ? 0x80 : 0x00;
        }

        // Unshifted keys receive WM_CHAR via TranslateMessage in Aion's message pump.
        // Special/shifted symbols without standard scan codes are dispatched as WM_CHAR.
        if (evType == "keydown" && !ctrl && !alt) {
            std::string chStr = ev.getString("char");
            if (chStr.empty()) chStr = ev.getString("key");
            if (chStr.size() == 1) {
                char ch = chStr[0];
                bool isUnshifted = (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9') || ch == ' ';
                if (!iscntrl((unsigned char)ch) && !isUnshifted) {
                    std::wstring w = ToWide(chStr);
                    if (!w.empty()) {
                        PostMessageW(hwnd, WM_CHAR, (WPARAM)w[0], 1);
                        return true;
                    }
                }
            }
        }

        if (keyCode > 0) {
            UINT scan = MapVirtualKeyW(keyCode, 0);
            if (evType == "keydown") {
                LPARAM lpK = (LPARAM)(1u | (scan << 16));
                PostMessageW(hwnd, WM_KEYDOWN, (WPARAM)keyCode, lpK);
            } else {
                LPARAM lpK = (LPARAM)(1u | (scan << 16) | (1u << 30) | (1u << 31));
                PostMessageW(hwnd, WM_KEYUP, (WPARAM)keyCode, lpK);
            }
        }
        return true;
    }

    return false;
}

// ── FRAME CAPTURE & PRESENTATION ─────────────────────────────────────────────
struct CapturePidCache {
    uint32_t lastFrameSeq = 0;
    std::vector<uint8_t> lastEncodedJpeg;
};
static std::unordered_map<DWORD, CapturePidCache> g_captureCacheByPid;
static bool g_lastFrameIsNew = true;

static bool CaptureFromSharedMemory(DWORD targetPid, std::vector<uint8_t>& outJpeg, float quality = 0.80f) {
    DWORD resolvedPid = targetPid;
    if (resolvedPid == 0) {
        HWND hwnd = FindAionWindow(0);
        if (hwnd) GetWindowThreadProcessId(hwnd, &resolvedPid);
    }

    HANDLE hMap = NULL;
    if (resolvedPid != 0) {
        char mapName[128] = { 0 };
        sprintf_s(mapName, "Local\\AionFrameBuffer_%lu", resolvedPid);
        hMap = OpenFileMappingA(FILE_MAP_READ, FALSE, mapName);
    }
    if (!hMap && targetPid == 0) {
        hMap = OpenFileMappingA(FILE_MAP_READ, FALSE, "Local\\AionFrameBuffer");
    }
    if (!hMap) return false;

    void* pHdr = MapViewOfFile(hMap, FILE_MAP_READ, 0, 0, 36);
    if (!pHdr) {
        CloseHandle(hMap);
        return false;
    }

    const uint8_t* hdr = reinterpret_cast<const uint8_t*>(pHdr);
    uint32_t magic = *reinterpret_cast<const uint32_t*>(&hdr[0]);
    uint32_t width = *reinterpret_cast<const uint32_t*>(&hdr[4]);
    uint32_t height = *reinterpret_cast<const uint32_t*>(&hdr[8]);
    uint32_t frameSeq = *reinterpret_cast<const uint32_t*>(&hdr[20]);
    uint32_t dataSize = *reinterpret_cast<const uint32_t*>(&hdr[32]);

    if (magic != 0x41494F4E || width == 0 || height == 0 || dataSize == 0) {
        UnmapViewOfFile(pHdr);
        CloseHandle(hMap);
        return false;
    }

    auto& cache = g_captureCacheByPid[resolvedPid];
    if (frameSeq != 0 && frameSeq == cache.lastFrameSeq && !cache.lastEncodedJpeg.empty()) {
        g_lastFrameIsNew = false;
        outJpeg = cache.lastEncodedJpeg;
        UnmapViewOfFile(pHdr);
        CloseHandle(hMap);
        return true;
    }

    size_t totalSize = 36 + dataSize;
    UnmapViewOfFile(pHdr);

    void* pFull = MapViewOfFile(hMap, FILE_MAP_READ, 0, 0, totalSize);
    if (!pFull) {
        CloseHandle(hMap);
        return false;
    }

    const uint8_t* pixelPtr = reinterpret_cast<const uint8_t*>(pFull) + 36;
    uint32_t stride = width * 4;

    size_t cap = max((size_t)(width * height), (size_t)(2 * 1024 * 1024));
    std::vector<uint8_t> jpegBuf(cap);
    float clampedQuality = max(0.10f, min(1.0f, quality));

    int written = wic_encode_bgra_to_jpeg(
        pixelPtr,
        width,
        height,
        stride,
        jpegBuf.data(),
        (uint32_t)jpegBuf.size(),
        clampedQuality
    );

    UnmapViewOfFile(pFull);
    CloseHandle(hMap);

    if (written <= 0) return false;

    jpegBuf.resize(written);
    cache.lastFrameSeq = frameSeq;
    g_lastFrameIsNew = true;
    cache.lastEncodedJpeg = jpegBuf;
    outJpeg = std::move(jpegBuf);
    return true;
}

static bool CaptureWindowGdi(DWORD targetPid, std::vector<uint8_t>& outJpeg, float quality = 0.80f) {
    HWND hwnd = FindAionWindow(targetPid);
    if (!hwnd) return false;

    RECT rect = {0};
    GetClientRect(hwnd, &rect);
    int width = rect.right - rect.left;
    int height = rect.bottom - rect.top;
    if (width <= 0 || height <= 0) return false;

    HDC hwndDc = GetDC(hwnd);
    if (!hwndDc) return false;
    HDC memDc = CreateCompatibleDC(hwndDc);
    HBITMAP bitmap = CreateCompatibleBitmap(hwndDc, width, height);
    HGDIOBJ oldBmp = SelectObject(memDc, bitmap);

    BOOL printed = PrintWindow(hwnd, memDc, 2);
    if (!printed) printed = PrintWindow(hwnd, memDc, 1);
    if (!printed) BitBlt(memDc, 0, 0, width, height, hwndDc, 0, 0, SRCCOPY);

    BITMAPINFOHEADER bmi = {0};
    bmi.biSize = sizeof(BITMAPINFOHEADER);
    bmi.biWidth = width;
    bmi.biHeight = -height; // top-down
    bmi.biPlanes = 1;
    bmi.biBitCount = 32;

    std::vector<uint8_t> buffer((size_t)width * height * 4);
    GetDIBits(memDc, bitmap, 0, height, buffer.data(), (BITMAPINFO*)&bmi, DIB_RGB_COLORS);

    SelectObject(memDc, oldBmp);
    DeleteObject(bitmap);
    DeleteDC(memDc);
    ReleaseDC(hwnd, hwndDc);

    uint32_t stride = width * 4;
    size_t cap = max((size_t)(width * height), (size_t)(2 * 1024 * 1024));
    std::vector<uint8_t> jpegBuf(cap);
    float clampedQuality = max(0.10f, min(1.0f, quality));

    int written = wic_encode_bgra_to_jpeg(
        buffer.data(),
        (uint32_t)width,
        (uint32_t)height,
        stride,
        jpegBuf.data(),
        (uint32_t)jpegBuf.size(),
        clampedQuality
    );

    if (written <= 0) return false;

    jpegBuf.resize(written);
    g_lastFrameIsNew = true;
    outJpeg = std::move(jpegBuf);
    return true;
}

static bool CaptureFrame(DWORD targetPid, std::vector<uint8_t>& outJpeg, float quality = 0.80f) {
    if (CaptureFromSharedMemory(targetPid, outJpeg, quality)) return true;
    g_lastFrameIsNew = true;
    return CaptureWindowGdi(targetPid, outJpeg, quality);
}

static void StreamFrames(uint32_t fps, DWORD targetPid = 0, float quality = 0.80f) {
    uint32_t targetFps = (fps < 1) ? 1 : ((fps > 240) ? 240 : fps);
    auto interval = std::chrono::duration<double>(1.0 / (double)targetFps);
    _setmode(_fileno(stdout), _O_BINARY);

    std::vector<uint8_t> frameData;
    uint32_t loopTick = 0;
    while (true) {
        if (targetPid != 0 && (loopTick % 15 == 0) && !IsProcessAliveByPid(targetPid)) {
            break;
        }
        if (++loopTick % 60 == 0) {
            SuppressAionSplashAndPopups(targetPid);
        }
        auto start = std::chrono::steady_clock::now();
        bool wrote = false;

        if (CaptureFrame(targetPid, frameData, quality)) {
            if (!frameData.empty() && g_lastFrameIsNew) {
                uint32_t len = (uint32_t)frameData.size();
                uint8_t lenBe[4] = {
                    (uint8_t)((len >> 24) & 0xFF),
                    (uint8_t)((len >> 16) & 0xFF),
                    (uint8_t)((len >> 8) & 0xFF),
                    (uint8_t)(len & 0xFF)
                };
                if (fwrite(lenBe, 1, 4, stdout) != 4 ||
                    fwrite(frameData.data(), 1, frameData.size(), stdout) != frameData.size() ||
                    fflush(stdout) != 0) {
                    break;
                }
                wrote = true;
            }
        }

        if (wrote) {
            auto elapsed = std::chrono::steady_clock::now() - start;
            if (elapsed < interval) {
                std::this_thread::sleep_for(interval - elapsed);
            }
        } else {
            std::this_thread::sleep_for(std::chrono::milliseconds(1));
        }
    }
}

// ── LAUNCH ENGINE ────────────────────────────────────────────────────────────
static std::string FindFirstValidClientPath(const std::string& inputPath) {
    if (!inputPath.empty() && GetFileAttributesA(inputPath.c_str()) != INVALID_FILE_ATTRIBUTES) {
        return inputPath;
    }

    char envClient[1024] = {0};
    if (GetEnvironmentVariableA("AION_CLIENT_PATH", envClient, sizeof(envClient)) > 0) {
        if (GetFileAttributesA(envClient) != INVALID_FILE_ATTRIBUTES) {
            return envClient;
        }
    }

    const char* candidates[] = {
        "D:\\GameForge\\aionclassic",
        "C:\\Program Files (x86)\\Gameforge\\aionclassic",
        "D:\\Aion Live Clássico - América do Sul",
        "C:\\Gameforge\\aionclassic"
    };
    for (const char* c : candidates) {
        if (GetFileAttributesA(c) != INVALID_FILE_ATTRIBUTES) {
            return c;
        }
    }

    return inputPath.empty() ? "aionclassic" : inputPath;
}

static DWORD LaunchGame(const std::string& clientPathInput, bool headless) {
    std::string clientPath = FindFirstValidClientPath(clientPathInput);

    if (GetFileAttributesA(clientPath.c_str()) == INVALID_FILE_ATTRIBUTES) {
        printf("FAILED:CLIENT_PATH_NOT_FOUND:%s\n", clientPath.c_str());
        fflush(stdout);
        return 0;
    }

    std::string rootDir = clientPath;
    std::string binPath = rootDir + "\\bin64\\Aion.bin";
    std::string workingDir = rootDir;

    if (GetFileAttributesA((rootDir + "\\LostAcademy\\LostAcademy.bin").c_str()) != INVALID_FILE_ATTRIBUTES) {
        binPath = rootDir + "\\LostAcademy\\LostAcademy.bin";
    } else if (GetFileAttributesA(binPath.c_str()) == INVALID_FILE_ATTRIBUTES) {
        if (GetFileAttributesA((rootDir + "\\bin32\\Aion.bin").c_str()) != INVALID_FILE_ATTRIBUTES) {
            binPath = rootDir + "\\bin32\\Aion.bin";
        } else if (GetFileAttributesA((rootDir + "\\Aion.bin").c_str()) != INVALID_FILE_ATTRIBUTES) {
            binPath = rootDir + "\\Aion.bin";
        }
    }

    std::string targetBin = binPath;
    char envCmd[2048] = {0};
    std::string cmdStr;
    if (GetEnvironmentVariableA("AION_BIN_START_COMMAND", envCmd, sizeof(envCmd)) > 0 && strlen(envCmd) > 0) {
        std::string rawCmd = envCmd;
        size_t first = rawCmd.find_first_not_of(" \t\r\n");
        size_t last = rawCmd.find_last_not_of(" \t\r\n");
        if (first != std::string::npos && last != std::string::npos) {
            rawCmd = rawCmd.substr(first, last - first + 1);
        }

        std::string exePart;
        std::string restArgs;
        if (rawCmd[0] == '"') {
            size_t endQuote = rawCmd.find('"', 1);
            if (endQuote != std::string::npos) {
                exePart = rawCmd.substr(1, endQuote - 1);
                restArgs = rawCmd.substr(endQuote + 1);
                size_t p = restArgs.find_first_not_of(" \t\r\n");
                restArgs = (p != std::string::npos) ? restArgs.substr(p) : "";
            } else {
                exePart = rawCmd.substr(1);
            }
        } else {
            size_t sp = rawCmd.find_first_of(" \t");
            if (sp != std::string::npos) {
                exePart = rawCmd.substr(0, sp);
                restArgs = rawCmd.substr(sp + 1);
                size_t p = restArgs.find_first_not_of(" \t\r\n");
                restArgs = (p != std::string::npos) ? restArgs.substr(p) : "";
            } else {
                exePart = rawCmd;
            }
        }

        std::string resolvedExe = exePart;
        if (exePart.find(":\\") == std::string::npos && exePart.rfind("\\\\", 0) != 0 && exePart.rfind("/", 0) != 0) {
            std::string candidates[] = {
                workingDir + "\\" + exePart,
                rootDir + "\\" + exePart,
                rootDir + "\\bin64\\" + exePart,
                rootDir + "\\bin32\\" + exePart,
                rootDir + "\\LostAcademy\\" + exePart
            };
            bool found = false;
            for (const auto& cand : candidates) {
                if (GetFileAttributesA(cand.c_str()) != INVALID_FILE_ATTRIBUTES) {
                    resolvedExe = cand;
                    found = true;
                    break;
                }
            }
            if (!found) {
                if (GetFileAttributesA(binPath.c_str()) != INVALID_FILE_ATTRIBUTES) {
                    resolvedExe = binPath;
                } else {
                    resolvedExe = workingDir + "\\" + exePart;
                }
            }
        }

        targetBin = resolvedExe;
        cmdStr = "\"" + resolvedExe + "\"";
        if (!restArgs.empty()) {
            cmdStr += " " + restArgs;
        }
        if (headless && cmdStr.find("-webPort") == std::string::npos) {
            cmdStr += " -webPort";
        }
    } else {
        auto getEnvOr = [](const char* name, const char* defVal) -> std::string {
            char buf[256] = {0};
            DWORD n = GetEnvironmentVariableA(name, buf, sizeof(buf));
            if (n > 0 && n < sizeof(buf) && buf[0] != '\0') return std::string(buf);
            return std::string(defVal);
        };
        std::string ip = getEnvOr("AION_SERVER_IP", "127.0.0.1");
        std::string port = getEnvOr("AION_LOGIN_PORT", "2106");
        std::string lang = getEnvOr("AION_LANG_PARAM", "BRA");
        std::string cc = getEnvOr("AION_CC_PARAM", "2");
        if (binPath.find("LostAcademy") != std::string::npos) {
            cmdStr = "\"" + binPath + "\" -ip:" + ip + " -port:" + port + " -cc:" + cc + " -lang:" + lang + " -noweb -noauthgg -charnname -f2p -ingameshop -multithread -unlimited";
        } else {
            cmdStr = "\"" + binPath + "\" -ip:" + ip + " -port:" + port + " -lang:" + lang + " -cc:" + cc + " -dss -dce -probability -multithread";
        }
        if (headless) cmdStr += " -webPort";
    }

    SetEnvironmentVariableA("DXVK_LOG_PATH", "none");

    STARTUPINFOW si = {0};
    si.cb = sizeof(si);
    si.dwFlags = STARTF_USESHOWWINDOW;
    si.wShowWindow = headless ? SW_HIDE : SW_SHOWNORMAL;

    PROCESS_INFORMATION pi = {0};
    std::wstring cmdW = ToWide(cmdStr);
    std::wstring workW = ToWide(workingDir);
    std::wstring targetBinW = ToWide(targetBin);

    DWORD creationFlags = CREATE_NEW_PROCESS_GROUP | CREATE_SUSPENDED;
    if (headless) creationFlags |= CREATE_NO_WINDOW;

    BOOL ok = CreateProcessW(
        NULL,
        &cmdW[0],
        NULL,
        NULL,
        FALSE,
        creationFlags,
        NULL,
        workW.c_str(),
        &si,
        &pi
    );

    if (!ok && GetFileAttributesA(targetBin.c_str()) != INVALID_FILE_ATTRIBUTES) {
        ok = CreateProcessW(
            targetBinW.c_str(),
            &cmdW[0],
            NULL,
            NULL,
            FALSE,
            creationFlags,
            NULL,
            workW.c_str(),
            &si,
            &pi
        );
    }

    if (!ok) {
        DWORD err = GetLastError();
        printf("FAILED:%u\n", err);
        fflush(stdout);
        return 0;
    }

    // Preload companion version.dll before WinMain so -webPort mutex, window,
    // and per-PID SHMEM hooks activate prior to AionUnloadMutex checks.
    bool isTarget64Bit = false;
    {
        HANDLE hPe = CreateFileW(targetBinW.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, NULL, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, NULL);
        if (hPe != INVALID_HANDLE_VALUE) {
            uint8_t peBuf[1024] = {0};
            DWORD bytesRead = 0;
            if (ReadFile(hPe, peBuf, sizeof(peBuf), &bytesRead, NULL) && bytesRead >= sizeof(IMAGE_DOS_HEADER)) {
                auto* dos = reinterpret_cast<const IMAGE_DOS_HEADER*>(peBuf);
                if (dos->e_magic == IMAGE_DOS_SIGNATURE && dos->e_lfanew >= 0 && (DWORD)dos->e_lfanew + sizeof(IMAGE_NT_HEADERS64) <= bytesRead) {
                    auto* nt = reinterpret_cast<const IMAGE_NT_HEADERS64*>(peBuf + dos->e_lfanew);
                    if (nt->Signature == IMAGE_NT_SIGNATURE && nt->FileHeader.Machine == IMAGE_FILE_MACHINE_AMD64) {
                        isTarget64Bit = true;
                    }
                }
            }
            CloseHandle(hPe);
        }
    }

    if (isTarget64Bit) {
        size_t slashPos = targetBinW.find_last_of(L"\\/");
        if (slashPos != std::wstring::npos) {
            std::wstring verDllW = targetBinW.substr(0, slashPos) + L"\\version.dll";
            if (GetFileAttributesW(verDllW.c_str()) != INVALID_FILE_ATTRIBUTES) {
                SIZE_T bytes = (verDllW.size() + 1) * sizeof(wchar_t);
                void* remotePath = VirtualAllocEx(pi.hProcess, NULL, bytes, MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE);
                if (remotePath) {
                    if (WriteProcessMemory(pi.hProcess, remotePath, verDllW.c_str(), bytes, NULL)) {
                        HMODULE hK32 = GetModuleHandleW(L"kernel32.dll");
                        if (hK32) {
                            FARPROC pLoadLibW = GetProcAddress(hK32, "LoadLibraryW");
                            if (pLoadLibW) {
                                QueueUserAPC(reinterpret_cast<PAPCFUNC>(pLoadLibW), pi.hThread, reinterpret_cast<ULONG_PTR>(remotePath));
                            }
                        }
                    }
                }
            }
        }
    }

    ResumeThread(pi.hThread);

    DWORD pid = pi.dwProcessId;
    CloseHandle(pi.hProcess);
    CloseHandle(pi.hThread);

    if (headless) {
        wchar_t myExe[MAX_PATH] = {0};
        GetModuleFileNameW(NULL, myExe, MAX_PATH);
        std::wstring supCmd = L"\"" + std::wstring(myExe) + L"\" suppress " + std::to_wstring(pid) + L" 45";
        STARTUPINFOW siSup = { sizeof(siSup) };
        siSup.dwFlags = STARTF_USESHOWWINDOW;
        siSup.wShowWindow = SW_HIDE;
        PROCESS_INFORMATION piSup = {0};
        if (CreateProcessW(NULL, &supCmd[0], NULL, NULL, FALSE, CREATE_NO_WINDOW | DETACHED_PROCESS, NULL, NULL, &siSup, &piSup)) {
            CloseHandle(piSup.hProcess);
            CloseHandle(piSup.hThread);
        }
        for (int i = 0; i < 5; ++i) {
            SuppressAionSplashAndPopups(pid);
            std::this_thread::sleep_for(std::chrono::milliseconds(10));
        }
    }

    printf("SUCCESS:%u\n", pid);
    fflush(stdout);
    return pid;
}

static DWORD ParsePidFlag(int argc, char* argv[], int startIdx = 2) {
    for (int i = startIdx; i < argc; ++i) {
        if (strncmp(argv[i], "--pid=", 6) == 0) {
            return (DWORD)strtoul(argv[i] + 6, nullptr, 10);
        }
    }
    return 0;
}

// ── MAIN ENTRY POINT ─────────────────────────────────────────────────────────
int main(int argc, char* argv[]) {
    EnsureInteractiveDesktop();

    if (argc < 2 || strcmp(argv[1], "--help") == 0 || strcmp(argv[1], "-h") == 0 || strcmp(argv[1], "help") == 0) {
        printf("Aion Native C++ Execution Engine Bridge v%s (Lost Academy Group)\n", BRIDGE_VERSION);
        printf("Usage: aion_bridge [launch|input|capture|status|session|suppress|audio-mute|version] [options]\n");
        return 0;
    }

    if (strcmp(argv[1], "--version") == 0 || strcmp(argv[1], "-v") == 0 || strcmp(argv[1], "version") == 0) {
        printf("aion_bridge %s\n", BRIDGE_VERSION);
        return 0;
    }

    std::string subcmd = argv[1];

    if (subcmd == "suppress") {
        DWORD targetPid = (argc >= 3) ? (DWORD)atoi(argv[2]) : 0;
        int seconds = (argc >= 4) ? atoi(argv[3]) : 45;
        if (seconds <= 0) seconds = 45;
        auto start = std::chrono::steady_clock::now();
        while (true) {
            if (targetPid != 0 && !IsProcessAliveByPid(targetPid)) break;
            auto elapsed = std::chrono::duration_cast<std::chrono::seconds>(std::chrono::steady_clock::now() - start).count();
            if (elapsed >= seconds) break;
            SuppressAionSplashAndPopups(targetPid);
            std::this_thread::sleep_for(std::chrono::milliseconds(25));
        }
        return 0;
    }

    if (subcmd == "session") {
        std::string action = (argc >= 3) ? argv[2] : "list";
        std::string sid = (argc >= 4 && argv[3][0] != '-') ? argv[3] : "";
        DWORD targetPid = ParsePidFlag(argc, argv, 2);
        if (action == "register") {
            WebPortSessionManager::Get().Register(sid, 1920, 1080, targetPid);
            printf("SESSION_REGISTERED:%s\n", sid.c_str());
            return 0;
        } else if (action == "unregister") {
            WebPortSessionManager::Get().Unregister(sid, targetPid);
            printf("SESSION_UNREGISTERED:%s\n", sid.c_str());
            return 0;
        } else if (action == "count") {
            printf("SESSION_COUNT:%u\n", WebPortSessionManager::Get().Count());
            return 0;
        } else {
            printf("SESSION_ACTIVE_COUNT:%u\n", WebPortSessionManager::Get().Count());
            return 0;
        }
    }

    if (subcmd == "launch") {
        std::string clientPath;
        bool headless = true;
        for (int i = 2; i < argc; ++i) {
            if (strcmp(argv[i], "--desktop") == 0) {
                headless = false;
            } else if (strncmp(argv[i], "--", 2) != 0 && clientPath.empty()) {
                clientPath = argv[i];
            }
        }
        DWORD pid = LaunchGame(clientPath, headless);
        return (pid != 0) ? 0 : 1;
    }

    if (subcmd == "status") {
        bool ack = false;
        DWORD targetPid = ParsePidFlag(argc, argv, 2);
        for (int i = 2; i < argc; ++i) {
            if (strcmp(argv[i], "--ack-exit") == 0) ack = true;
        }
        PrintSharedStatus(ack, targetPid);
        return 0;
    }

    if (subcmd == "input") {
        bool isDaemon = false;
        DWORD targetPid = ParsePidFlag(argc, argv, 2);
        std::string inlinePayload;
        for (int i = 2; i < argc; ++i) {
            if (strcmp(argv[i], "--daemon") == 0) {
                isDaemon = true;
            } else if (strncmp(argv[i], "--", 2) != 0 && inlinePayload.empty()) {
                inlinePayload = argv[i];
            }
        }

        if (isDaemon) {
            char lineBuf[8192];
            HANDLE hIn = GetStdHandle(STD_INPUT_HANDLE);
            while (fgets(lineBuf, sizeof(lineBuf), stdin)) {
                std::string s(lineBuf);
                size_t p1 = s.find_first_not_of(" \t\r\n");
                if (p1 != std::string::npos) {
                    std::string payload = s.substr(p1);
                    // Only coalesce mousemoves when daemon is bound to a single dedicated PID
                    // so sibling players' moves are never dropped when multiplexed.
                    if (targetPid != 0 &&
                        (payload.find("\"type\":\"mousemove\"") != std::string::npos ||
                         payload.find("\"type\": \"mousemove\"") != std::string::npos)) {
                        DWORD bytesAvail = 0;
                        if (PeekNamedPipe(hIn, NULL, 0, NULL, &bytesAvail, NULL) && bytesAvail > 0) {
                            continue;
                        }
                    }
                    JsonValue jv{ payload };
                    DispatchEvent(jv, targetPid);
                }
            }
            return 0;
        } else {
            std::string payload = inlinePayload;
            if (payload.empty()) {
                char buf[8192];
                while (fgets(buf, sizeof(buf), stdin)) payload += buf;
            }
            JsonValue jv{ payload };
            DispatchEvent(jv, targetPid);
            return 0;
        }
    }

    if (subcmd == "capture") {
        bool isDaemon = false;
        uint32_t fps = 120;
        float quality = 0.80f;
        DWORD targetPid = ParsePidFlag(argc, argv, 2);
        for (int i = 2; i < argc; ++i) {
            if (strcmp(argv[i], "--daemon") == 0 || strcmp(argv[i], "--stream") == 0) {
                isDaemon = true;
            }
            if (strncmp(argv[i], "--fps=", 6) == 0) {
                fps = (uint32_t)atoi(argv[i] + 6);
            }
            if (strncmp(argv[i], "--quality=", 10) == 0) {
                int qPct = atoi(argv[i] + 10);
                if (qPct >= 10 && qPct <= 100) {
                    quality = (float)qPct / 100.0f;
                }
            }
        }

        if (isDaemon) {
            StreamFrames(fps, targetPid, quality);
            return 0;
        } else {
            std::vector<uint8_t> jpeg;
            if (CaptureFrame(targetPid, jpeg, quality)) {
                _setmode(_fileno(stdout), _O_BINARY);
                fwrite(jpeg.data(), 1, jpeg.size(), stdout);
                fflush(stdout);
                return 0;
            }
            return 1;
        }
    }

    if (subcmd == "audio-mute") {
        bool mute = false;
        DWORD targetPid = ParsePidFlag(argc, argv, 2);
        for (int i = 2; i < argc; ++i) {
            if (strcmp(argv[i], "true") == 0 || strcmp(argv[i], "1") == 0) mute = true;
        }
        SetAionAudioMute(mute, targetPid);
        return 0;
    }

    fprintf(stderr, "Unknown subcommand: %s\n", subcmd.c_str());
    return 1;
}
