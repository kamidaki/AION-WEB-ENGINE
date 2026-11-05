# Engenharia Reversa e Arquitetura da Version.dll
## Interceptação, Modo Dual e Gerenciamento de Janelas Offscreen

Este documento detalha o funcionamento interno da biblioteca `version.dll` utilizada como proxy pelo executável `Aion.bin` para viabilizar a execução do cliente no ecossistema **AION WEB ENGINE**.

---

## 1. Visão Geral e Arquitetura da DLL de Compatibilidade

A `version.dll` é carregada pela técnica de encadeamento de DLLs (*DLL Proxying*), posicionando-se no diretório `bin64/` do cliente para interceptar chamadas ao subsistema de versão do Windows (`GetFileVersionInfo*`, `VerQueryValue*`) e redirecioná-las à DLL genuína em `System32`.

### Papel Duplo e Adaptativo:
1. **Modo Convencional Windows:** Ativo quando o cliente é iniciado sem a flag `-webPort`. Cria a janela normal, suporte completo à resolução de monitores, aceleração de hardware e ciclo de vida padrão do Windows.
2. **Modo WebPort:** Ativo quando a flag `-webPort` é identificada na linha de comando. Modifica a apresentação gráfica para janela oculta offscreen (`-32000, -32000`, `SW_HIDE`), exporta `IsWebPortClient()` e intercepta chamadas de encerramento acidental de processo (`ExitProcess`, `TerminateProcess`).

---

## 2. Detalhes das Interceptações C++

### 2.1 Detecção do Parâmetro `-webPort`
A DLL hooka `GetCommandLineA` e `GetCommandLineW` utilizando Microsoft Detours:

```cpp
static bool s_isWebPort = false;

extern "C" __declspec(dllexport) bool WINAPI IsWebPortClient() {
    return s_isWebPort;
}

static decltype(GetCommandLineW)* real_GetCommandLineW = GetCommandLineW;
static LPWSTR WINAPI zzGetCommandLineW() {
    static std::wstring s_hookedCmdW;
    static std::once_flag s_flagW;
    std::call_once(s_flagW, []() {
        LPWSTR cmd = real_GetCommandLineW();
        s_hookedCmdW = cmd ? cmd : L"";

        std::wstring lowerCmdW = s_hookedCmdW;
        std::transform(lowerCmdW.begin(), lowerCmdW.end(), lowerCmdW.begin(), ::tolower);
        if (lowerCmdW.find(L"-webport") != std::wstring::npos) {
            s_isWebPort = true;
            OutputDebugStringA("[AION_VERSION_DLL] WebPort execution mode ACTIVE.\n");
        }
    });
    return const_cast<LPWSTR>(s_hookedCmdW.c_str());
}
```

### 2.2 Ocultação e Posicionamento Offscreen da Janela
Em modo WebPort, a criação da janela pela CryEngine é interceptada:

```cpp
static decltype(CreateWindowExA)* real_CreateWindowExA = CreateWindowExA;
static HWND WINAPI zzCreateWindowExA(
    DWORD dwExStyle, LPCSTR lpClassName, LPCSTR lpWindowName, DWORD dwStyle,
    int X, int Y, int nWidth, int nHeight,
    HWND hWndParent, HMENU hMenu, HINSTANCE hInstance, LPVOID lpParam
) {
    if (s_isWebPort && !hWndParent) {
        dwStyle &= ~WS_VISIBLE;
        dwStyle |= WS_POPUP;
        dwExStyle |= WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE;
        X = -32000;
        Y = -32000;
    }
    HWND hWnd = real_CreateWindowExA(dwExStyle, lpClassName, lpWindowName, dwStyle, X, Y, nWidth, nHeight, hWndParent, hMenu, hInstance, lpParam);
    if (s_isWebPort && !hWndParent && hWnd) {
        s_hGameWindow = hWnd;
    }
    return hWnd;
}

static decltype(ShowWindow)* real_ShowWindow = ShowWindow;
static BOOL WINAPI zzShowWindow(HWND hWnd, int nCmdShow) {
    if (s_isWebPort && (hWnd == s_hGameWindow || !s_hGameWindow)) {
        return real_ShowWindow(hWnd, SW_HIDE);
    }
    return real_ShowWindow(hWnd, nCmdShow);
}
```

### 2.3 Interceptação de `ExitProcess` e `TerminateProcess`
Para proteger o processo hospedeiro quando um jogador fecha o navegador ou desconecta:

```cpp
static decltype(ExitProcess)* real_ExitProcess = ExitProcess;
static void WINAPI zzExitProcess(UINT uExitCode) {
    if (s_isWebPort) {
        // Falhas críticas e crashes (código != 0) são repassados ao sistema operacional
        if (uExitCode != 0) {
            OutputDebugStringA("[AION_VERSION_DLL] WebPort: Fatal non-zero exit code. Forwarding to ExitProcess.\n");
            real_ExitProcess(uExitCode);
            return;
        }

        // Logout limpo de usuário (uExitCode == 0):
        // ExitProcess é [[noreturn]]; retornar corromperia a pilha do chamador.
        // Em vez disso, finaliza a thread chamadora preservando o processo compartilhado Aion.bin.
        OutputDebugStringA("[AION_VERSION_DLL] WebPort: Intercepted clean ExitProcess(0). Preserving shared host.\n");
        ExitThread(0);
        return;
    }
    real_ExitProcess(uExitCode);
}
```

### 2.4 Encerramento Administrativo Seguro (`RequestHostShutdown`)
Exportação pública para que o servidor Node.js ou ferramentas administrativas solicitem a parada voluntária do hospedeiro:

```cpp
extern "C" __declspec(dllexport) void WINAPI RequestHostShutdown(UINT uExitCode) {
    OutputDebugStringA("[AION_VERSION_DLL] WebPort: Administrative Host Shutdown requested.\n");
    if (real_ExitProcess) {
        real_ExitProcess(uExitCode);
    } else {
        ExitProcess(uExitCode);
    }
}
```

---

## 3. Tabela de Exportações PE (Auditada com REA)

A compilação x64 da DLL gera a seguinte tabela de exportações canônicas:

```yaml
exports[18]:
  - GetFileVersionInfoA (ordinal 1)
  - GetFileVersionInfoExA (ordinal 2)
  - GetFileVersionInfoExW (ordinal 3)
  - GetFileVersionInfoSizeA (ordinal 4)
  - GetFileVersionInfoSizeExA (ordinal 5)
  - GetFileVersionInfoSizeExW (ordinal 6)
  - GetFileVersionInfoSizeW (ordinal 7)
  - GetFileVersionInfoW (ordinal 8)
  - VerFindFileA (ordinal 9)
  - VerFindFileW (ordinal 10)
  - VerInstallFileA (ordinal 11)
  - VerInstallFileW (ordinal 12)
  - VerLanguageNameA (ordinal 13)
  - VerLanguageNameW (ordinal 14)
  - VerQueryValueA (ordinal 15)
  - VerQueryValueW (ordinal 16)
  - IsWebPortClient (ordinal 17)
  - RequestHostShutdown (ordinal 18)
```
