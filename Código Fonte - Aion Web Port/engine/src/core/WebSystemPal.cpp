// engine/src/core/WebSystemPal.cpp
// Cry3DEngineBase statics, CWebLog, CWebSystem lifecycle, and GetISystem() entrypoint.
#include "WebSystemPal.h"
#include <Cry_Camera.h>
#include <cstdarg>
#include <cstdio>
#include <cstring>

// Static storage for Cry3DEngineBase (defined once across static WASM binary)
ISystem*          Cry3DEngineBase::m_pSys = nullptr;
IRenderer*        Cry3DEngineBase::m_pRenderer = nullptr;
ITimer*           Cry3DEngineBase::m_pTimer = nullptr;
ILog*             Cry3DEngineBase::m_pLog = nullptr;
IPhysicalWorld*   Cry3DEngineBase::m_pPhysicalWorld = nullptr;
IConsole*         Cry3DEngineBase::m_pConsole = nullptr;
I3DEngine*        Cry3DEngineBase::m_p3DEngine = nullptr;
CVars*            Cry3DEngineBase::m_pCVars = nullptr;
ICryPak*          Cry3DEngineBase::m_pCryPak = nullptr;
int               Cry3DEngineBase::m_nRenderStackLevel = 0;
int               Cry3DEngineBase::m_dwRecursionDrawFlags[2] = {0, 0};
int               Cry3DEngineBase::m_nRenderFrameID = 0;
bool              Cry3DEngineBase::m_bProfilerEnabled = false;
float             Cry3DEngineBase::m_fPreloadStartTime = 0.0f;
int               Cry3DEngineBase::m_CpuFlags = 0;
double            Cry3DEngineBase::m_SecondsPerCycle = 1e-6;
ESystemConfigSpec Cry3DEngineBase::m_configSpec = CONFIG_VERYHIGH_SPEC;
ESystemConfigSpec Cry3DEngineBase::m_LightConfigSpec = CONFIG_VERYHIGH_SPEC;
bool              Cry3DEngineBase::m_bIgnoreFakeMaterialsInCGF = false;
bool              Cry3DEngineBase::m_bEditorMode = false;

void Cry3DEngineBase::Warning(int flags, const char* file, const char* format, ...) {
  (void)flags;
  if (!m_pLog || !format) return;
  char msg[1024];
  va_list args;
  va_start(args, format);
  vsnprintf(msg, sizeof(msg), format, args);
  va_end(args);
  if (file) {
    m_pLog->LogWarning("[%s] %s", file, msg);
  } else {
    m_pLog->LogWarning("%s", msg);
  }
}

static aion_wasm::CWebSystem g_webSystemInstance;

ISystem* GetISystem() {
  return &g_webSystemInstance;
}

namespace aion_wasm {


// ---------- CWebLog ----------
void CWebLog::LogV(const ELogType nType, const char* szFormat, va_list args) {
  if (!szFormat) return;
  char line[1024];
  vsnprintf(line, sizeof(line), szFormat, args);
  const char* prefix = (nType == eError || nType == eErrorAlways) ? "[ERR] " :
                       (nType == eWarning || nType == eWarningAlways) ? "[WRN] " : "[CRY] ";
  m_buffer += prefix;
  m_buffer += line;
  m_buffer += '\n';
  if (m_buffer.size() > 16384) {
    m_buffer.erase(0, m_buffer.size() - 8192);
  }
}

void CWebLog::Log(const char* fmt, ...) { va_list a; va_start(a, fmt); LogV(eMessage, fmt, a); va_end(a); }
void CWebLog::LogWarning(const char* fmt, ...) { va_list a; va_start(a, fmt); LogV(eWarning, fmt, a); va_end(a); }
void CWebLog::LogError(const char* fmt, ...) { va_list a; va_start(a, fmt); LogV(eError, fmt, a); va_end(a); }
void CWebLog::LogPlus(const char* fmt, ...) { va_list a; va_start(a, fmt); LogV(eMessage, fmt, a); va_end(a); }
void CWebLog::LogToFile(const char* fmt, ...) { va_list a; va_start(a, fmt); LogV(eMessage, fmt, a); va_end(a); }
void CWebLog::LogToFilePlus(const char* fmt, ...) { va_list a; va_start(a, fmt); LogV(eMessage, fmt, a); va_end(a); }
void CWebLog::LogToConsole(const char* fmt, ...) { va_list a; va_start(a, fmt); LogV(eMessage, fmt, a); va_end(a); }
void CWebLog::LogToConsolePlus(const char* fmt, ...) { va_list a; va_start(a, fmt); LogV(eMessage, fmt, a); va_end(a); }


// ---------- CWebSystem ----------
CWebSystem::CWebSystem() : m_version("5.0.2.6") {
  static CCamera s_dummyCamera;
  m_pDummyCamera = &s_dummyCamera;
}

void CWebSystem::Error(const char* sFormat, ...) {
  if (!sFormat) return;
  va_list args;
  va_start(args, sFormat);
  m_log.LogV(IMiniLog::eError, sFormat, args);
  va_end(args);
}

void CWebSystem::Warning(int module, int severity, int flags, const char* file, const char* format, ...) {
  (void)module; (void)severity; (void)flags;
  if (!format) return;
  char msg[1024];
  va_list args;
  va_start(args, format);
  vsnprintf(msg, sizeof(msg), format, args);
  va_end(args);
  if (file) m_log.LogWarning("[%s] %s", file, msg);
  else m_log.LogWarning("%s", msg);
}

bool CWebSystem::Init(const SSystemInitParams& params) {
  (void)params;
  Cry3DEngineBase::m_pSys = this;
  Cry3DEngineBase::m_pCryPak = &m_pak;
  Cry3DEngineBase::m_pLog = &m_log;
  Cry3DEngineBase::m_pRenderer = nullptr;
  Cry3DEngineBase::m_pTimer = nullptr;
  Cry3DEngineBase::m_pConsole = nullptr;
  Cry3DEngineBase::m_p3DEngine = nullptr;
  Cry3DEngineBase::m_pPhysicalWorld = nullptr;
  CXFile::SetIPack(&m_pak);
  m_log.Log("AION Web CrySystem PAL initialized (version %d.%d.%d.%d)",
            m_version.v[3], m_version.v[2], m_version.v[1], m_version.v[0]);
  return true;
}

CWebSystem* InitWebCryEngineRuntime() {
  SSystemInitParams params{};
  g_webSystemInstance.Init(params);
  return &g_webSystemInstance;
}

CWebSystem* GetWebCrySystem() {
  return &g_webSystemInstance;
}

} // namespace aion_wasm
