// engine-wasm/src/WebSystemPal.cpp
#include "WebSystemPal.h"
#include "ZipFileFormat.h"
#include "zlib.h"
#include <Cry_Camera.h>
#include <algorithm>
#include <cctype>
#include <cstdlib>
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

// Exact 1056-byte NCSOFT AION .pak XOR obfuscation key table (verified against server/PakExtractor.py & real client .pak files)
static const uint8_t kAionXorTable[1056] = {
  0x86, 0xfa, 0x1a, 0x1c, 0x07, 0xbd, 0xd8, 0x64, 0xce, 0xee, 0x59, 0x88, 0xcd, 0xa9, 0x1d, 0x06,
  0xf7, 0x3d, 0x31, 0x58, 0x83, 0xa1, 0x5c, 0x7e, 0xdf, 0xa6, 0x50, 0x9e, 0x89, 0xa8, 0x12, 0xd2,
  0x25, 0x49, 0x75, 0xe2, 0x07, 0x0f, 0xeb, 0x01, 0x97, 0x4a, 0x66, 0x35, 0xab, 0x32, 0x9d, 0xa7,
  0x4e, 0xa2, 0x89, 0x62, 0x0f, 0x55, 0x41, 0xc5, 0x52, 0x10, 0x1f, 0x47, 0xb0, 0xa0, 0x63, 0xa6,
  0xf0, 0x1c, 0x1c, 0x4c, 0x9b, 0x3c, 0xac, 0xe2, 0xb3, 0x4e, 0x9f, 0xf1, 0xa4, 0x91, 0x29, 0x82,
  0xe4, 0x76, 0x0d, 0x8d, 0x4f, 0xa3, 0x34, 0x4a, 0xcc, 0x1c, 0xc7, 0x18, 0x48, 0x8e, 0xfe, 0x18,
  0x79, 0x08, 0x87, 0x28, 0x8e, 0x24, 0xb7, 0x6b, 0x38, 0xf2, 0x58, 0x01, 0x2d, 0xa8, 0x58, 0x0e,
  0x9c, 0x54, 0x29, 0xcf, 0xa1, 0xae, 0x0a, 0xd2, 0x3b, 0x4a, 0x10, 0xf8, 0xd8, 0x19, 0x31, 0x7d,
  0xf3, 0xae, 0x1b, 0x90, 0xd2, 0x2f, 0x16, 0xc7, 0xe5, 0x3b, 0xcc, 0xef, 0xe1, 0xe1, 0x2c, 0x86,
  0x00, 0xdd, 0x35, 0x67, 0x8d, 0x25, 0xfc, 0xed, 0x32, 0x1f, 0xa9, 0x1a, 0x12, 0x6d, 0xb0, 0xf7,
  0x3d, 0xb6, 0x1f, 0xe8, 0x81, 0x4d, 0x36, 0xe7, 0x25, 0x30, 0x21, 0x90, 0x86, 0x30, 0x0e, 0xee,
  0x40, 0xbe, 0x6e, 0xda, 0xc1, 0x3a, 0xaf, 0xf2, 0xec, 0x28, 0x2c, 0xf1, 0xcd, 0x44, 0x98, 0x72,
  0xda, 0xcd, 0xc6, 0xd9, 0xdf, 0xf7, 0xee, 0x88, 0x04, 0xe1, 0x62, 0x00, 0x08, 0x0e, 0xcd, 0x16,
  0x37, 0xab, 0xf9, 0xf5, 0x14, 0xaa, 0x2e, 0x00, 0x4e, 0xf8, 0x18, 0x41, 0x0b, 0xd9, 0x6f, 0x9b,
  0xfa, 0xad, 0x2b, 0x54, 0x56, 0x2e, 0x7f, 0x2c, 0x3b, 0x6a, 0x82, 0xa1, 0x7c, 0x7c, 0xa6, 0x8f,
  0x66, 0x5e, 0xe7, 0xcf, 0x83, 0xb9, 0xea, 0xfc, 0xe2, 0x31, 0xd4, 0x10, 0xf3, 0xf4, 0x22, 0xec,
  0x73, 0x14, 0x4f, 0x94, 0x78, 0x79, 0x8f, 0x1e, 0x29, 0xea, 0x5f, 0x21, 0x1e, 0x08, 0x37, 0xb8,
  0xf6, 0x9a, 0x2d, 0xc5, 0x36, 0x34, 0xc1, 0x97, 0xdc, 0x75, 0xb2, 0xad, 0xd7, 0xe3, 0x04, 0xa7,
  0xc0, 0xc9, 0x1c, 0x1a, 0x00, 0xe9, 0x2d, 0x6f, 0xd6, 0x8d, 0xbc, 0x73, 0x52, 0xc0, 0x8a, 0xb6,
  0xba, 0x2c, 0xa6, 0x7d, 0x7b, 0x6f, 0xf4, 0x47, 0x1a, 0x72, 0xe9, 0xb2, 0x30, 0x7d, 0xd4, 0xd3,
  0x09, 0x9c, 0x65, 0xb0, 0xd0, 0x17, 0xcf, 0xfc, 0xf2, 0xff, 0x46, 0xd2, 0xa6, 0x43, 0x11, 0x76,
  0x2b, 0xe5, 0x1d, 0xe5, 0xc9, 0x47, 0x2f, 0x4b, 0x1b, 0xdd, 0x9a, 0xfd, 0x9d, 0x20, 0xb6, 0x43,
  0x1a, 0x64, 0xe3, 0x68, 0xf3, 0x21, 0x57, 0x68, 0xd4, 0x04, 0x8f, 0xc3, 0xce, 0xaf, 0xa3, 0xab,
  0x69, 0xa3, 0x3c, 0x34, 0xbe, 0x1f, 0x84, 0xa8, 0x0e, 0x74, 0xcb, 0xb7, 0xe6, 0xb1, 0x39, 0x8d,
  0x68, 0x00, 0x3a, 0x9b, 0x9c, 0xb1, 0x09, 0x1c, 0x7d, 0x52, 0x15, 0x12, 0xa6, 0xb0, 0x83, 0xd3,
  0x40, 0x47, 0x9b, 0xe4, 0x22, 0xe3, 0x6e, 0x30, 0xc4, 0xfc, 0x6f, 0x4f, 0xfe, 0x9f, 0x51, 0x14,
  0x13, 0x57, 0xf1, 0xeb, 0x25, 0xf7, 0x95, 0x4c, 0x92, 0xb6, 0x3c, 0xd0, 0x34, 0x79, 0x59, 0x33,
  0x20, 0xbe, 0xb8, 0xbf, 0xe0, 0x0a, 0xd2, 0x77, 0xbc, 0x43, 0x5c, 0x7d, 0xfc, 0xe1, 0x59, 0x00,
  0xde, 0x5a, 0x7d, 0x44, 0x11, 0xac, 0x13, 0xf2, 0x64, 0x84, 0x4f, 0x5d, 0xa2, 0xc4, 0x36, 0xd7,
  0x23, 0xfa, 0xf8, 0xd1, 0x14, 0x8d, 0xf9, 0xdd, 0x17, 0x1d, 0x52, 0x41, 0x22, 0xf5, 0x1a, 0x42,
  0x39, 0xfe, 0x36, 0xd5, 0x0a, 0x10, 0x01, 0xd2, 0xea, 0x12, 0x82, 0x5a, 0x48, 0xd2, 0x94, 0x95,
  0x0a, 0xf7, 0xab, 0x70, 0xf7, 0xf2, 0x98, 0x89, 0xa1, 0x68, 0xf9, 0xe1, 0xd6, 0xe1, 0xbd, 0x92,
  0x38, 0x45, 0x5f, 0x19, 0xe2, 0xea, 0x46, 0x76, 0xc5, 0xc3, 0xf2, 0xb4, 0x9f, 0x70, 0x53, 0x09,
  0x3f, 0xb8, 0x06, 0x3a, 0xf3, 0x46, 0xc8, 0x6a, 0xcd, 0x0a, 0xe3, 0xf0, 0xaa, 0x34, 0xd9, 0x72,
  0x98, 0x34, 0x23, 0xd1, 0x96, 0x8c, 0x32, 0x32, 0x3b, 0x00, 0xa3, 0x9e, 0x4f, 0xed, 0xbc, 0x97,
  0xd4, 0x4a, 0x26, 0x15, 0x96, 0x1d, 0x0e, 0x36, 0xb8, 0xee, 0x86, 0x45, 0x57, 0x04, 0x6d, 0x2b,
  0xc0, 0xdb, 0x91, 0x0a, 0x46, 0xce, 0x7c, 0x1f, 0x3c, 0x3a, 0x81, 0x94, 0x22, 0x26, 0x82, 0x6d,
  0x83, 0xbd, 0x13, 0x2d, 0x96, 0x91, 0x53, 0x6c, 0x26, 0x0c, 0x44, 0xfe, 0xbd, 0xee, 0xda, 0xcc,
  0xbd, 0x52, 0xa6, 0x11, 0x3e, 0x10, 0x42, 0x20, 0x60, 0xeb, 0x5f, 0x5b, 0x0d, 0x7c, 0xbb, 0x80,
  0xac, 0x2f, 0xb9, 0xf9, 0xd2, 0x4a, 0xeb, 0x54, 0x80, 0x60, 0x62, 0x85, 0xe5, 0x1a, 0xf0, 0x30,
  0x45, 0xb7, 0x44, 0x82, 0xef, 0x3a, 0x0c, 0xe0, 0xe5, 0x94, 0xfa, 0xfd, 0x2e, 0xd9, 0xeb, 0x8d,
  0x5a, 0xc2, 0xef, 0x39, 0x51, 0x71, 0x92, 0xfa, 0xdb, 0xef, 0x14, 0x88, 0x00, 0xff, 0xe3, 0xf6,
  0xb5, 0x34, 0x34, 0x40, 0xf5, 0xbb, 0xc8, 0xd3, 0xb5, 0xbd, 0xf6, 0xcf, 0xc7, 0xb1, 0xf9, 0x18,
  0x3d, 0xa2, 0x74, 0xef, 0x40, 0xbc, 0x6b, 0x39, 0xf2, 0xc8, 0x6e, 0x00, 0x64, 0x78, 0x52, 0x88,
  0x13, 0xf4, 0x27, 0x74, 0x14, 0x8f, 0xce, 0x34, 0x5e, 0xf9, 0xe0, 0x6d, 0x47, 0xfc, 0x38, 0x6d,
  0xb0, 0x03, 0xed, 0x6c, 0xf6, 0x68, 0x00, 0xac, 0x2b, 0xfe, 0x73, 0x2c, 0x94, 0x9e, 0x3f, 0x17,
  0x0c, 0x33, 0xb9, 0x8f, 0x33, 0x34, 0xde, 0x05, 0x18, 0xe1, 0x2b, 0xb9, 0x42, 0x3f, 0x5f, 0xa2,
  0xb4, 0x1e, 0xe9, 0x45, 0xf3, 0x38, 0x43, 0xbb, 0x8e, 0xb0, 0x0a, 0x94, 0x39, 0xee, 0xff, 0x9a,
  0xf4, 0x2d, 0x6c, 0x4b, 0x66, 0xb1, 0x1e, 0x0f, 0xc2, 0x18, 0x32, 0xe1, 0x74, 0xff, 0x90, 0x94,
  0xf2, 0x38, 0xdd, 0x56, 0xdc, 0x78, 0x91, 0x96, 0xd1, 0x04, 0x03, 0x09, 0x21, 0x39, 0xb2, 0xd4,
  0xcc, 0x2a, 0xa8, 0xab, 0xe8, 0x99, 0x1c, 0xe7, 0xe4, 0x43, 0x3b, 0x58, 0xc1, 0x59, 0x54, 0xe8,
  0xbd, 0x9c, 0x28, 0xc6, 0x81, 0xfc, 0xad, 0x33, 0x4f, 0x24, 0x16, 0xa0, 0x47, 0xd1, 0x4c, 0x4d,
  0x39, 0x7a, 0xc1, 0xf7, 0x1d, 0x04, 0xcf, 0xe7, 0xae, 0x17, 0x71, 0xd9, 0x37, 0xdc, 0x9c, 0x0a,
  0x0e, 0x9d, 0x0e, 0x04, 0xd7, 0x24, 0xc1, 0x50, 0x0c, 0x49, 0xe3, 0xbc, 0xca, 0x98, 0x89, 0x55,
  0x86, 0x73, 0xf1, 0xc3, 0x8d, 0x8f, 0x99, 0x34, 0xf7, 0x4b, 0xe7, 0x69, 0x0a, 0xb0, 0xc1, 0x2f,
  0x85, 0x97, 0xbf, 0xc3, 0xfd, 0xd0, 0x62, 0x75, 0xb1, 0xad, 0xf3, 0x04, 0xf3, 0xf3, 0x77, 0x06,
  0xaa, 0x77, 0x5a, 0xe7, 0xeb, 0x67, 0x3f, 0xb5, 0x40, 0xa1, 0x9c, 0x53, 0x96, 0xfd, 0x85, 0x53,
  0x6e, 0xed, 0x52, 0x05, 0x3b, 0x6e, 0x89, 0xef, 0x95, 0x98, 0xb6, 0x66, 0x34, 0xd0, 0x8a, 0x3f,
  0x44, 0xea, 0x06, 0x86, 0x13, 0x39, 0xef, 0x20, 0xad, 0xe4, 0x73, 0x2c, 0x61, 0x77, 0x10, 0x3d,
  0xb9, 0x0b, 0xc2, 0x0c, 0xfd, 0xf2, 0x99, 0xd8, 0xb1, 0x57, 0x83, 0x1b, 0x24, 0xa6, 0xa0, 0xab,
  0x97, 0x3e, 0xe5, 0x09, 0x07, 0x3f, 0x43, 0xed, 0x12, 0xe3, 0x36, 0xce, 0x16, 0x58, 0xf2, 0x78,
  0x00, 0x63, 0xf7, 0x67, 0xdc, 0xd9, 0x5f, 0x0d, 0xaa, 0x3e, 0x9a, 0xa3, 0x83, 0x72, 0xfe, 0xba,
  0x92, 0xe9, 0xd4, 0x22, 0xf0, 0x38, 0x38, 0x61, 0xe2, 0x79, 0x9b, 0x5e, 0x8a, 0x62, 0x27, 0x59,
  0x84, 0x71, 0xc0, 0xeb, 0x95, 0x28, 0x0d, 0x34, 0xcb, 0xab, 0x25, 0xc6, 0x3b, 0xbc, 0x52, 0xa5,
  0xca, 0x6b, 0x93, 0xca, 0x23, 0x6d, 0x35, 0x87, 0x41, 0x87, 0x3e, 0x48, 0xb9, 0xdf, 0x0e, 0xfd,
  0x30, 0xb8, 0xd1, 0xb8, 0x10, 0x68, 0x3d, 0xbc, 0x09, 0x04, 0x31, 0x94, 0x5c, 0x91, 0xaf, 0x6c,
};

static constexpr uint32_t kAionEndSig   = 0xf9fab4afu; // \xaf\xb4\xfa\xf9
static constexpr uint32_t kAionCdrSig   = 0xfdfeb4afu; // \xaf\xb4\xfe\xfd
static constexpr uint32_t kAionLocalSig = 0xfbfcb4afu; // \xaf\xb4\xfc\xfb

static inline uint16_t ReadLE16(const uint8_t* p) {
  return uint16_t(p[0]) | (uint16_t(p[1]) << 8);
}

static inline uint32_t ReadLE32(const uint8_t* p) {
  return uint32_t(p[0]) | (uint32_t(p[1]) << 8) | (uint32_t(p[2]) << 16) | (uint32_t(p[3]) << 24);
}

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

// ---------- CWebCryPak ----------
CWebCryPak::CWebCryPak() = default;
CWebCryPak::~CWebCryPak() {
  ClearAllPaks();
}

std::string CWebCryPak::NormalizePath(const char* p) {
  if (!p) return "";
  std::string s(p);
  for (char& ch : s) {
    if (ch == '\\') ch = '/';
    ch = (char)tolower((unsigned char)ch);
  }
  while (s.size() >= 2 && s[0] == '.' && s[1] == '/') s.erase(0, 2);
  while (!s.empty() && s[0] == '/') s.erase(0, 1);
  return s;
}

std::string CWebCryPak::NormalizeBindRoot(const char* bindRoot) {
  std::string s = NormalizePath(bindRoot);
  if (!s.empty() && s.back() != '/') s.push_back('/');
  return s;
}

void CWebCryPak::ClearAllPaks() {
  m_openHandles.clear();
  m_looseFiles.clear();
  m_lookupByFullPath.clear();
  m_lookupByBasename.clear();
  m_flatEntries.clear();
  m_archives.clear();
  m_cachedDecompressedBytes = 0;
  m_cacheFifo.clear();
}

bool CWebCryPak::IsPinnedCachePath(const std::string& lowerPath) {
  auto endsWith = [&](const char* ext, size_t extLen) -> bool {
    return lowerPath.size() >= extLen &&
           lowerPath.compare(lowerPath.size() - extLen, extLen, ext) == 0;
  };
  return endsWith(".h32", 4) || endsWith(".lst", 4) || endsWith(".ttf", 4) || endsWith(".ogg", 4);
}

void CWebCryPak::SetCacheBudgetBytes(size_t maxBytes) {
  constexpr size_t kMinBudget = 16u * 1024u * 1024u;
  constexpr size_t kMaxBudget = 512u * 1024u * 1024u;
  m_maxCacheBytes = std::max(kMinBudget, std::min(kMaxBudget, maxBytes));
  EvictToTargetBytes(m_maxCacheBytes);
}

size_t CWebCryPak::EvictToTargetBytes(size_t targetBytes) {
  size_t freedBytes = 0;
  while (m_cachedDecompressedBytes > targetBytes && !m_cacheFifo.empty()) {
    const auto oldest = std::move(m_cacheFifo.front());
    m_cacheFifo.pop_front();
    if (oldest.first < m_archives.size()) {
      auto& oldCache = m_archives[oldest.first]->cachedDecompressed;
      auto itOld = oldCache.find(oldest.second);
      if (itOld != oldCache.end()) {
        const size_t sz = itOld->second.size();
        m_cachedDecompressedBytes = (m_cachedDecompressedBytes >= sz) ? (m_cachedDecompressedBytes - sz) : 0;
        freedBytes += sz;
        ++m_evictedEntriesTotal;
        oldCache.erase(itOld);
      }
    }
  }
  return freedBytes;
}

void CWebCryPak::GetPakCacheStats(
  size_t& outCachedBytes,
  size_t& outBudgetBytes,
  size_t& outCachedEntries,
  uint64_t& outLoadedTotal,
  uint64_t& outEvictedTotal,
  uint32_t& outAllocFailures
) const {
  outCachedBytes = m_cachedDecompressedBytes;
  outBudgetBytes = m_maxCacheBytes;
  size_t entries = 0;
  for (const auto& arc : m_archives) {
    if (arc) entries += arc->cachedDecompressed.size();
  }
  outCachedEntries = entries;
  outLoadedTotal = m_loadedEntriesTotal;
  outEvictedTotal = m_evictedEntriesTotal;
  outAllocFailures = m_allocFailureCount;
}

bool CWebCryPak::EnsureAllocationHeadroom(size_t neededBytes) {
  constexpr size_t kHardEntryMax = 512u * 1024u * 1024u;
  if (neededBytes > kHardEntryMax) {
    ++m_allocFailureCount;
    return false;
  }
  const size_t probeSize = neededBytes + (2u * 1024u * 1024u);
  void* probe = std::malloc(probeSize);
  if (probe != nullptr) {
    std::free(probe);
    return true;
  }
  ++m_allocFailureCount;
  EvictToTargetBytes(m_cachedDecompressedBytes / 2u);
  probe = std::malloc(probeSize);
  if (probe != nullptr) {
    std::free(probe);
    return true;
  }
  EvictToTargetBytes(0u);
  probe = std::malloc(probeSize);
  if (probe != nullptr) {
    std::free(probe);
    return true;
  }
  return false;
}

void CWebCryPak::StoreDecodedInArchive(size_t archiveIdx, const std::string& lowerPath, std::vector<uint8_t> decoded) {
  if (archiveIdx >= m_archives.size()) return;
  auto& arc = m_archives[archiveIdx];
  auto prevIt = arc->cachedDecompressed.find(lowerPath);
  if (prevIt != arc->cachedDecompressed.end()) {
    const size_t prevSz = prevIt->second.size();
    m_cachedDecompressedBytes = (m_cachedDecompressedBytes >= prevSz) ? (m_cachedDecompressedBytes - prevSz) : 0;
  }
  m_cachedDecompressedBytes += decoded.size();
  ++m_loadedEntriesTotal;
  arc->cachedDecompressed[lowerPath] = std::move(decoded);

  if (!IsPinnedCachePath(lowerPath)) {
    m_cacheFifo.emplace_back(archiveIdx, lowerPath);
  }

  EvictToTargetBytes(m_maxCacheBytes);
}

void CWebCryPak::IndexEntryWithPriority(size_t flatIdx) {
  const auto& entry = m_flatEntries[flatIdx];
  auto putIfHigher = [&](std::unordered_map<std::string, size_t>& tbl, const std::string& key) {
    if (key.empty()) return;
    auto it = tbl.find(key);
    if (it == tbl.end() || entry.priority >= m_flatEntries[it->second].priority) {
      tbl[key] = flatIdx;
    }
  };
  putIfHigher(m_lookupByFullPath, entry.lowerPath);
  if (!entry.boundPath.empty() && entry.boundPath != entry.lowerPath) {
    putIfHigher(m_lookupByFullPath, entry.boundPath);
  }
  const size_t slashPos = entry.lowerPath.find_last_of('/');
  const std::string base = (slashPos == std::string::npos) ? entry.lowerPath : entry.lowerPath.substr(slashPos + 1);
  putIfHigher(m_lookupByBasename, base);
}

bool CWebCryPak::MountPakFromMemory(const char* pakName, const uint8_t* data, size_t size) {
  return MountPakFromMemoryWithRoot(pakName, "", 0, data, size);
}

bool CWebCryPak::MountPakFromMemoryWithRoot(const char* pakName, const char* bindRoot, int priority, const uint8_t* data, size_t size) {
  if (!data || size < sizeof(ZipFile::CDREnd)) return false;

  // Locate EOCD scanning backwards up to 65 KiB (supports both NCSOFT AION magic & standard PKZip magic)
  const size_t minSearch = size > (0xFFFF + sizeof(ZipFile::CDREnd)) ? (size - 0xFFFF - sizeof(ZipFile::CDREnd)) : 0;
  size_t eocdOffset = size;
  bool isAionMagic = false;
  for (size_t pos = size - sizeof(ZipFile::CDREnd); ; --pos) {
    const uint32_t sig = ReadLE32(data + pos);
    if (sig == kAionEndSig) {
      eocdOffset = pos;
      isAionMagic = true;
      break;
    }
    if (sig == ZipFile::CDREnd::SIGNATURE) {
      eocdOffset = pos;
      isAionMagic = false;
      break;
    }
    if (pos == minSearch) break;
  }

  if (eocdOffset >= size) return false;

  ZipFile::CDREnd eocd{};
  std::memcpy(&eocd, data + eocdOffset, sizeof(ZipFile::CDREnd));
  if (size_t(eocd.lCDROffset) + size_t(eocd.lCDRSize) > eocdOffset) return false;

  auto archive = std::make_unique<MountedPakArchive>();
  archive->name = pakName ? pakName : "memory.pak";
  archive->bindRoot = NormalizeBindRoot(bindRoot);
  archive->priority = priority;
  archive->isAionFormat = isAionMagic;
  archive->rawBytes.assign(data, data + size);

  const size_t archiveIdx = m_archives.size();
  const uint32_t expectedCdrSig = isAionMagic ? kAionCdrSig : ZipFile::CDRFileHeader::SIGNATURE;
  size_t ptr = eocd.lCDROffset;
  const size_t cdrEnd = ptr + eocd.lCDRSize;

  while (ptr + sizeof(ZipFile::CDRFileHeader) <= cdrEnd) {
    ZipFile::CDRFileHeader cdr{};
    std::memcpy(&cdr, archive->rawBytes.data() + ptr, sizeof(ZipFile::CDRFileHeader));
    if (cdr.lSignature != expectedCdrSig && cdr.lSignature != ZipFile::CDRFileHeader::SIGNATURE && cdr.lSignature != kAionCdrSig) {
      break;
    }
    const size_t nameOff = ptr + sizeof(ZipFile::CDRFileHeader);
    const size_t nextOff = nameOff + cdr.nFileNameLength + cdr.nExtraFieldLength + cdr.nFileCommentLength;
    if (nextOff > cdrEnd) break;

    std::string rawName(reinterpret_cast<const char*>(archive->rawBytes.data() + nameOff), cdr.nFileNameLength);
    if (!rawName.empty() && rawName.back() != '/' && rawName.back() != '\\') {
      MountedPakEntry entry;
      entry.pakName = archive->name;
      entry.entryPath = archive->bindRoot.empty() ? rawName : (archive->bindRoot + rawName);
      entry.lowerPath = NormalizePath(rawName.c_str());
      entry.boundPath = archive->bindRoot + entry.lowerPath;
      entry.priority = archive->priority;
      entry.localHeaderOffset = cdr.lLocalHeaderOffset;
      entry.compressedSize = cdr.desc.lSizeCompressed;
      entry.uncompressedSize = cdr.desc.lSizeUncompressed;
      entry.crc32 = cdr.desc.lCRC32;
      entry.method = cdr.nMethod;
      entry.isAionMagic = (cdr.lSignature == kAionCdrSig) || isAionMagic;
      entry.archiveIndex = archiveIdx;

      const size_t flatIdx = m_flatEntries.size();
      m_flatEntries.push_back(entry);
      IndexEntryWithPriority(flatIdx);
      archive->entries.push_back(std::move(entry));
    }
    ptr = nextOff;
  }

  m_archives.push_back(std::move(archive));
  return true;
}

bool CWebCryPak::ProbeEocdFromTail(const uint8_t* tail, size_t tailSize, size_t totalFileSize, uint32_t& outCdOffset, uint32_t& outCdSize, bool& outIsAionMagic) {
  if (!tail || tailSize < sizeof(ZipFile::CDREnd) || totalFileSize < tailSize) return false;
  for (size_t pos = tailSize - sizeof(ZipFile::CDREnd); ; --pos) {
    const uint32_t sig = ReadLE32(tail + pos);
    if (sig == kAionEndSig || sig == ZipFile::CDREnd::SIGNATURE) {
      ZipFile::CDREnd eocd{};
      std::memcpy(&eocd, tail + pos, sizeof(ZipFile::CDREnd));
      if (size_t(eocd.lCDROffset) + size_t(eocd.lCDRSize) <= totalFileSize) {
        outCdOffset = eocd.lCDROffset;
        outCdSize = eocd.lCDRSize;
        outIsAionMagic = (sig == kAionEndSig);
        return true;
      }
    }
    if (pos == 0) break;
  }
  return false;
}

bool CWebCryPak::MountPakCentralDirectory(const char* pakName, const uint8_t* cdBytes, size_t cdSize, bool isAionMagic) {
  return MountPakCentralDirectoryWithRoot(pakName, "", 0, cdBytes, cdSize, isAionMagic);
}

bool CWebCryPak::MountPakCentralDirectoryWithRoot(const char* pakName, const char* bindRoot, int priority, const uint8_t* cdBytes, size_t cdSize, bool isAionMagic) {
  if (!cdBytes || cdSize < sizeof(ZipFile::CDRFileHeader)) return false;

  auto archive = std::make_unique<MountedPakArchive>();
  archive->name = pakName ? pakName : "stream.pak";
  archive->bindRoot = NormalizeBindRoot(bindRoot);
  archive->priority = priority;
  archive->isAionFormat = isAionMagic;
  archive->isStreamBacked = true;

  const size_t archiveIdx = m_archives.size();
  const uint32_t expectedCdrSig = isAionMagic ? kAionCdrSig : ZipFile::CDRFileHeader::SIGNATURE;
  size_t ptr = 0;
  while (ptr + sizeof(ZipFile::CDRFileHeader) <= cdSize) {
    ZipFile::CDRFileHeader cdr{};
    std::memcpy(&cdr, cdBytes + ptr, sizeof(ZipFile::CDRFileHeader));
    if (cdr.lSignature != expectedCdrSig && cdr.lSignature != ZipFile::CDRFileHeader::SIGNATURE && cdr.lSignature != kAionCdrSig) {
      break;
    }
    const size_t nameOff = ptr + sizeof(ZipFile::CDRFileHeader);
    const size_t nextOff = nameOff + cdr.nFileNameLength + cdr.nExtraFieldLength + cdr.nFileCommentLength;
    if (nextOff > cdSize) break;

    std::string rawName(reinterpret_cast<const char*>(cdBytes + nameOff), cdr.nFileNameLength);
    if (!rawName.empty() && rawName.back() != '/' && rawName.back() != '\\') {
      MountedPakEntry entry;
      entry.pakName = archive->name;
      entry.entryPath = archive->bindRoot.empty() ? rawName : (archive->bindRoot + rawName);
      entry.lowerPath = NormalizePath(rawName.c_str());
      entry.boundPath = archive->bindRoot + entry.lowerPath;
      entry.priority = archive->priority;
      entry.localHeaderOffset = cdr.lLocalHeaderOffset;
      entry.compressedSize = cdr.desc.lSizeCompressed;
      entry.uncompressedSize = cdr.desc.lSizeUncompressed;
      entry.crc32 = cdr.desc.lCRC32;
      entry.method = cdr.nMethod;
      entry.isAionMagic = (cdr.lSignature == kAionCdrSig) || isAionMagic;
      entry.archiveIndex = archiveIdx;

      const size_t flatIdx = m_flatEntries.size();
      m_flatEntries.push_back(entry);
      IndexEntryWithPriority(flatIdx);
      archive->entries.push_back(std::move(entry));
    }
    ptr = nextOff;
  }

  if (archive->entries.empty()) return false;
  m_archives.push_back(std::move(archive));
  return true;
}

bool CWebCryPak::RegisterLooseFile(const char* virtualPath, const uint8_t* data, size_t size) {
  const std::string norm = NormalizePath(virtualPath);
  if (norm.empty() || !data || size == 0) return false;
  m_looseFiles[norm].assign(data, data + size);
  return true;
}

bool CWebCryPak::IsEntryLayerCached(const MountedPakEntry& entry) const {
  if (entry.archiveIndex >= m_archives.size()) return false;
  const auto& arc = m_archives[entry.archiveIndex];
  if (!arc->isStreamBacked && !arc->rawBytes.empty()) return true;
  return arc->cachedDecompressed.find(entry.lowerPath) != arc->cachedDecompressed.end();
}

bool CWebCryPak::IsEntryCached(const char* virtualPath) const {
  const std::string norm = NormalizePath(virtualPath);
  if (norm.empty()) return false;
  if (m_looseFiles.find(norm) != m_looseFiles.end()) return true;
  MountedPakEntry entry;
  if (!GetEntryMeta(virtualPath, entry)) return false;
  return IsEntryLayerCached(entry);
}

bool CWebCryPak::GetEntryMeta(const char* virtualPath, MountedPakEntry& outEntry) const {
  const std::string norm = NormalizePath(virtualPath);
  if (norm.empty()) return false;
  auto it = m_lookupByFullPath.find(norm);
  if (it == m_lookupByFullPath.end()) {
    const size_t slashPos = norm.find_last_of('/');
    const std::string base = (slashPos == std::string::npos) ? norm : norm.substr(slashPos + 1);
    it = m_lookupByBasename.find(base);
    if (it == m_lookupByBasename.end()) return false;
  }
  outEntry = m_flatEntries[it->second];
  return true;
}

size_t CWebCryPak::GetEntryLayers(const char* virtualPath, std::vector<MountedPakEntry>& outLayers) const {
  outLayers.clear();
  const std::string norm = NormalizePath(virtualPath);
  if (norm.empty()) return 0;

  std::unordered_map<size_t, size_t> idxByArchive;
  for (size_t i = 0; i < m_flatEntries.size(); ++i) {
    const auto& e = m_flatEntries[i];
    if (e.boundPath == norm || e.lowerPath == norm) {
      if (idxByArchive.find(e.archiveIndex) == idxByArchive.end()) {
        idxByArchive[e.archiveIndex] = i;
        outLayers.push_back(e);
      }
    }
  }
  if (outLayers.empty()) {
    const size_t slashPos = norm.find_last_of('/');
    const std::string base = (slashPos == std::string::npos) ? norm : norm.substr(slashPos + 1);
    for (size_t i = 0; i < m_flatEntries.size(); ++i) {
      const auto& e = m_flatEntries[i];
      const size_t s = e.lowerPath.find_last_of('/');
      const std::string eb = (s == std::string::npos) ? e.lowerPath : e.lowerPath.substr(s + 1);
      if (eb == base && idxByArchive.find(e.archiveIndex) == idxByArchive.end()) {
        idxByArchive[e.archiveIndex] = i;
        outLayers.push_back(e);
      }
    }
  }
  std::sort(outLayers.begin(), outLayers.end(), [](const MountedPakEntry& a, const MountedPakEntry& b) {
    if (a.priority != b.priority) return a.priority < b.priority;
    return a.archiveIndex < b.archiveIndex;
  });
  bool hasL10nLayer = false;
  for (const auto& e : outLayers) {
    if (e.priority >= 60) { hasL10nLayer = true; break; }
  }
  if (hasL10nLayer) {
    outLayers.erase(
      std::remove_if(outLayers.begin(), outLayers.end(), [](const MountedPakEntry& e) { return e.priority < 50; }),
      outLayers.end()
    );
  }
  return outLayers.size();
}

bool CWebCryPak::InflateZipPayload(
  const uint8_t* compData,
  size_t compSize,
  uint32_t uncompressedSize,
  uint16_t method,
  bool isAionXor,
  std::vector<uint8_t>& outBytes
) {
  if (!compData && compSize > 0) return false;
  std::vector<uint8_t> compBuf(compData, compData + compSize);
  if (isAionXor && !compBuf.empty()) {
    const size_t xorLen = std::min<size_t>(32, compBuf.size());
    const uint32_t tableBase = uint32_t(compSize) & 0x3FFu;
    for (size_t i = 0; i < xorLen; ++i) {
      compBuf[i] ^= kAionXorTable[(tableBase + i) % sizeof(kAionXorTable)];
    }
  }

  if (method == ZipFile::METHOD_STORE) {
    outBytes = std::move(compBuf);
    return true;
  }
  if (method != ZipFile::METHOD_DEFLATE) {
    return false;
  }

  const size_t initialCap = std::max<size_t>(uncompressedSize, 256) + 256;
  outBytes.resize(initialCap);

  z_stream zs{};
  zs.next_in = reinterpret_cast<Bytef*>(compBuf.data());
  zs.avail_in = static_cast<uInt>(compBuf.size());
  if (inflateInit2(&zs, -MAX_WBITS) != Z_OK) {
    outBytes.clear();
    return false;
  }

  int zres = Z_OK;
  do {
    if (zs.total_out >= outBytes.size()) {
      const size_t nextSize = outBytes.size() * 2 + 4096;
      if (nextSize > (512u * 1024u * 1024u)) {
        inflateEnd(&zs);
        outBytes.clear();
        return false;
      }
      void* growProbe = std::malloc(nextSize);
      if (!growProbe) {
        inflateEnd(&zs);
        outBytes.clear();
        return false;
      }
      std::free(growProbe);
      outBytes.resize(nextSize);
    }
    zs.next_out = reinterpret_cast<Bytef*>(outBytes.data() + zs.total_out);
    zs.avail_out = static_cast<uInt>(outBytes.size() - zs.total_out);
    zres = inflate(&zs, Z_NO_FLUSH);
    if (zres == Z_STREAM_END) break;
    if (zres != Z_OK && zres != Z_BUF_ERROR) {
      inflateEnd(&zs);
      outBytes.clear();
      return false;
    }
    if (zs.avail_in == 0 && zs.avail_out > 0 && zres == Z_BUF_ERROR) {
      // Stream terminated cleanly after input exhausted
      break;
    }
  } while (true);

  outBytes.resize(zs.total_out);
  inflateEnd(&zs);
  return true;
}

bool CWebCryPak::CacheEntryLayerFromLocalSlice(const char* virtualPath, size_t layerIdx, const uint8_t* sliceData, size_t sliceSize) {
  std::vector<MountedPakEntry> layers;
  if (GetEntryLayers(virtualPath, layers) == 0 || layerIdx >= layers.size()) return false;
  const MountedPakEntry& entry = layers[layerIdx];
  if (entry.archiveIndex >= m_archives.size()) return false;
  if (!sliceData || sliceSize < sizeof(ZipFile::LocalFileHeader)) return false;

  ZipFile::LocalFileHeader lfh{};
  std::memcpy(&lfh, sliceData, sizeof(ZipFile::LocalFileHeader));
  if (lfh.lSignature != ZipFile::LocalFileHeader::SIGNATURE && lfh.lSignature != kAionLocalSig) {
    return false;
  }
  const size_t dataOff = sizeof(ZipFile::LocalFileHeader) + lfh.nFileNameLength + lfh.nExtraFieldLength;
  if (dataOff + entry.compressedSize > sliceSize) return false;

  std::vector<uint8_t> decoded;
  const bool isAion = entry.isAionMagic || (lfh.lSignature == kAionLocalSig);
  const size_t estBytes = std::max<size_t>(entry.compressedSize, 64u) + std::max<size_t>(entry.uncompressedSize, 256u);
  if (!EnsureAllocationHeadroom(estBytes)) {
    return false;
  }
  if (!InflateZipPayload(sliceData + dataOff, entry.compressedSize, entry.uncompressedSize, entry.method, isAion, decoded)) {
    return false;
  }

  StoreDecodedInArchive(entry.archiveIndex, entry.lowerPath, std::move(decoded));
  return true;
}

bool CWebCryPak::CacheEntryFromLocalSlice(const char* virtualPath, const uint8_t* sliceData, size_t sliceSize) {
  MountedPakEntry entry;
  if (!GetEntryMeta(virtualPath, entry)) return false;
  if (entry.archiveIndex >= m_archives.size()) return false;
  if (!sliceData || sliceSize < sizeof(ZipFile::LocalFileHeader)) return false;

  ZipFile::LocalFileHeader lfh{};
  std::memcpy(&lfh, sliceData, sizeof(ZipFile::LocalFileHeader));
  if (lfh.lSignature != ZipFile::LocalFileHeader::SIGNATURE && lfh.lSignature != kAionLocalSig) {
    return false;
  }
  const size_t dataOff = sizeof(ZipFile::LocalFileHeader) + lfh.nFileNameLength + lfh.nExtraFieldLength;
  if (dataOff + entry.compressedSize > sliceSize) return false;

  std::vector<uint8_t> decoded;
  const bool isAion = entry.isAionMagic || (lfh.lSignature == kAionLocalSig);
  const size_t estBytes = std::max<size_t>(entry.compressedSize, 64u) + std::max<size_t>(entry.uncompressedSize, 256u);
  if (!EnsureAllocationHeadroom(estBytes)) {
    return false;
  }
  if (!InflateZipPayload(sliceData + dataOff, entry.compressedSize, entry.uncompressedSize, entry.method, isAion, decoded)) {
    return false;
  }

  StoreDecodedInArchive(entry.archiveIndex, entry.lowerPath, std::move(decoded));
  return true;
}

bool CWebCryPak::EvictCachedEntry(const char* virtualPath) {
  std::vector<MountedPakEntry> layers;
  if (GetEntryLayers(virtualPath, layers) == 0) return false;
  bool anyEvicted = false;
  for (const auto& entry : layers) {
    if (entry.archiveIndex >= m_archives.size()) continue;
    auto& cache = m_archives[entry.archiveIndex]->cachedDecompressed;
    auto it = cache.find(entry.lowerPath);
    if (it != cache.end()) {
      const size_t sz = it->second.size();
      m_cachedDecompressedBytes = (m_cachedDecompressedBytes >= sz) ? (m_cachedDecompressedBytes - sz) : 0;
      ++m_evictedEntriesTotal;
      cache.erase(it);
      anyEvicted = true;
    }
  }
  return anyEvicted;
}

bool CWebCryPak::ReadAllEntryLayers(const char* virtualPath, std::vector<std::vector<uint8_t>>& outBuffers) {
  outBuffers.clear();
  const std::string norm = NormalizePath(virtualPath);
  if (norm.empty()) return false;

  std::vector<MountedPakEntry> layers;
  GetEntryLayers(virtualPath, layers);
  for (const auto& entry : layers) {
    std::vector<uint8_t> buf;
    if (DecompressEntry(entry, buf) && !buf.empty()) {
      outBuffers.push_back(std::move(buf));
    }
  }

  auto looseIt = m_looseFiles.find(norm);
  if (looseIt != m_looseFiles.end() && !looseIt->second.empty()) {
    outBuffers.push_back(looseIt->second);
  } else {
    const size_t slashPos = norm.find_last_of('/');
    const std::string base = (slashPos == std::string::npos) ? norm : norm.substr(slashPos + 1);
    auto looseBase = m_looseFiles.find(base);
    if (looseBase != m_looseFiles.end() && !looseBase->second.empty()) {
      outBuffers.push_back(looseBase->second);
    }
  }
  return !outBuffers.empty();
}

int CWebCryPak::GetTotalEntryCount() const {
  return static_cast<int>(m_flatEntries.size());
}

const char* CWebCryPak::GetEntryPathByIndex(int index) const {
  if (index < 0 || index >= static_cast<int>(m_flatEntries.size())) return nullptr;
  return m_flatEntries[size_t(index)].entryPath.c_str();
}

bool CWebCryPak::DecompressEntry(const MountedPakEntry& entry, std::vector<uint8_t>& outBytes) const {
  if (entry.archiveIndex >= m_archives.size()) return false;
  const auto& arc = m_archives[entry.archiveIndex];
  auto cachedIt = arc->cachedDecompressed.find(entry.lowerPath);
  if (cachedIt != arc->cachedDecompressed.end()) {
    outBytes = cachedIt->second;
    return true;
  }
  const auto& buf = arc->rawBytes;
  if (buf.empty()) return false;
  if (size_t(entry.localHeaderOffset) + sizeof(ZipFile::LocalFileHeader) > buf.size()) return false;

  ZipFile::LocalFileHeader lfh{};
  std::memcpy(&lfh, buf.data() + entry.localHeaderOffset, sizeof(ZipFile::LocalFileHeader));
  if (lfh.lSignature != ZipFile::LocalFileHeader::SIGNATURE && lfh.lSignature != kAionLocalSig) {
    return false;
  }

  const size_t dataOff = size_t(entry.localHeaderOffset) + sizeof(ZipFile::LocalFileHeader) + lfh.nFileNameLength + lfh.nExtraFieldLength;
  if (dataOff + entry.compressedSize > buf.size()) return false;

  const bool isAion = entry.isAionMagic || (lfh.lSignature == kAionLocalSig);
  return InflateZipPayload(buf.data() + dataOff, entry.compressedSize, entry.uncompressedSize, entry.method, isAion, outBytes);
}

bool CWebCryPak::ReadEntryBytes(const char* virtualPath, std::vector<uint8_t>& outBytes) {
  const std::string norm = NormalizePath(virtualPath);
  if (norm.empty()) return false;
  auto looseIt = m_looseFiles.find(norm);
  if (looseIt != m_looseFiles.end()) {
    outBytes = looseIt->second;
    return true;
  }
  auto it = m_lookupByFullPath.find(norm);
  if (it == m_lookupByFullPath.end()) {
    const size_t slashPos = norm.find_last_of('/');
    const std::string base = (slashPos == std::string::npos) ? norm : norm.substr(slashPos + 1);
    auto looseBase = m_looseFiles.find(base);
    if (looseBase != m_looseFiles.end()) {
      outBytes = looseBase->second;
      return true;
    }
    it = m_lookupByBasename.find(base);
    if (it == m_lookupByBasename.end()) return false;
  }
  return DecompressEntry(m_flatEntries[it->second], outBytes);
}

FILE* CWebCryPak::FOpen(const char* pName, const char* mode, unsigned nFlags) {
  (void)nFlags;
  if (!pName || !mode || mode[0] != 'r') return nullptr;
  std::vector<uint8_t> bytes;
  if (!ReadEntryBytes(pName, bytes)) return nullptr;
  auto handleObj = std::make_unique<VirtualFileHandle>();
  handleObj->data = std::move(bytes);
  handleObj->sourcePak = pName;
  handleObj->cursor = 0;
  FILE* fakePtr = reinterpret_cast<FILE*>(handleObj.get());
  m_openHandles[fakePtr] = std::move(handleObj);
  return fakePtr;
}

FILE* CWebCryPak::FOpen(const char* pName, const char* mode, char* szFileGamePath, int nLen) {
  if (szFileGamePath && nLen > 0 && pName) {
    strncpy(szFileGamePath, pName, size_t(nLen - 1));
    szFileGamePath[nLen - 1] = '\0';
  }
  return FOpen(pName, mode, 0);
}

size_t CWebCryPak::FRead(void* data, size_t length, size_t elems, FILE* handle) {
  if (!data || !handle || length == 0 || elems == 0) return 0;
  auto it = m_openHandles.find(handle);
  if (it == m_openHandles.end()) return 0;
  VirtualFileHandle* vh = it->second.get();
  const size_t avail = vh->cursor < vh->data.size() ? (vh->data.size() - vh->cursor) : 0;
  const size_t requested = length * elems;
  const size_t toRead = std::min(avail, requested);
  if (toRead == 0) return 0;
  std::memcpy(data, vh->data.data() + vh->cursor, toRead);
  vh->cursor += toRead;
  return toRead / length;
}

size_t CWebCryPak::FWrite(void* data, size_t length, size_t elems, FILE* handle) {
  (void)data; (void)length; (void)elems; (void)handle;
  return 0;
}

int CWebCryPak::FSeek(FILE* handle, long seek, int mode) {
  auto it = m_openHandles.find(handle);
  if (it == m_openHandles.end()) return -1;
  VirtualFileHandle* vh = it->second.get();
  int64_t nextPos = 0;
  if (mode == SEEK_SET) nextPos = seek;
  else if (mode == SEEK_CUR) nextPos = int64_t(vh->cursor) + seek;
  else if (mode == SEEK_END) nextPos = int64_t(vh->data.size()) + seek;
  else return -1;
  if (nextPos < 0 || nextPos > int64_t(vh->data.size())) return -1;
  vh->cursor = static_cast<size_t>(nextPos);
  return 0;
}

long CWebCryPak::FTell(FILE* handle) {
  auto it = m_openHandles.find(handle);
  if (it == m_openHandles.end()) return -1L;
  return static_cast<long>(it->second->cursor);
}

int CWebCryPak::FClose(FILE* handle) {
  auto it = m_openHandles.find(handle);
  if (it == m_openHandles.end()) return -1;
  m_openHandles.erase(it);
  return 0;
}

int CWebCryPak::FEof(FILE* handle) {
  auto it = m_openHandles.find(handle);
  if (it == m_openHandles.end()) return 1;
  return (it->second->cursor >= it->second->data.size()) ? 1 : 0;
}

char* CWebCryPak::FGets(char* str, int n, FILE* handle) {
  if (!str || n <= 1) return nullptr;
  auto it = m_openHandles.find(handle);
  if (it == m_openHandles.end()) return nullptr;
  VirtualFileHandle* vh = it->second.get();
  if (vh->cursor >= vh->data.size()) return nullptr;
  int i = 0;
  while (i < n - 1 && vh->cursor < vh->data.size()) {
    char c = static_cast<char>(vh->data[vh->cursor++]);
    str[i++] = c;
    if (c == '\n') break;
  }
  str[i] = '\0';
  return str;
}

int CWebCryPak::Getc(FILE* handle) {
  auto it = m_openHandles.find(handle);
  if (it == m_openHandles.end() || it->second->cursor >= it->second->data.size()) return EOF;
  return it->second->data[it->second->cursor++];
}

int CWebCryPak::Ungetc(int c, FILE* handle) {
  auto it = m_openHandles.find(handle);
  if (it == m_openHandles.end() || it->second->cursor == 0 || c == EOF) return EOF;
  it->second->cursor--;
  return c;
}

const char* CWebCryPak::GetFileArchivePath(FILE* f) {
  auto it = m_openHandles.find(f);
  return (it != m_openHandles.end()) ? it->second->sourcePak.c_str() : nullptr;
}

int CWebCryPak::RawCompress(const void*, unsigned long*, void*, unsigned long, int) {
  return Z_STREAM_ERROR;
}

int CWebCryPak::RawUncompress(void* pUncompressed, unsigned long* pDestSize, const void* pCompressed, unsigned long nSrcSize) {
  if (!pUncompressed || !pDestSize || !pCompressed) return Z_STREAM_ERROR;
  z_stream zs{};
  zs.next_in = reinterpret_cast<Bytef*>(const_cast<void*>(pCompressed));
  zs.avail_in = static_cast<uInt>(nSrcSize);
  zs.next_out = reinterpret_cast<Bytef*>(pUncompressed);
  zs.avail_out = static_cast<uInt>(*pDestSize);
  int err = inflateInit2(&zs, -MAX_WBITS);
  if (err != Z_OK) return err;
  err = inflate(&zs, Z_FINISH);
  if (err != Z_STREAM_END && err != Z_OK) {
    inflateEnd(&zs);
    return err == Z_OK ? Z_BUF_ERROR : err;
  }
  *pDestSize = zs.total_out;
  return inflateEnd(&zs);
}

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
