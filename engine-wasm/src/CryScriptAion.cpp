// engine-wasm/src/CryScriptAion.cpp
// Compiles genuine Lua 4.1 (alpha) + vectorlib from CryScriptSystem with ICryPak virtual file I/O
// and exposes native CryEngine subsystems (Animation, Physics, Font, Input, Sound, System CVars).

#include "CryScriptAion.h"
#include "WebSystemPal.h"
#include "CryAnimationAion.h"
#include "CryPhysicsSceneAion.h"
#include "CryFontAion.h"
#include "CryInputAion.h"
#include "CrySoundAion.h"
#include "AionXmlAion.h"
#include "AionNetAion.h"

extern "C" {
#include "lua.h"
#include "lualib.h"
#include "LuaCryPakIO.h"
int vl_initvectorlib(lua_State* L);
}

#include <cstdarg>
#include <cstdio>
#include <cstring>
#include <unordered_map>
#include <vector>

namespace {

static lua_State* g_L = nullptr;
static std::string g_output;
static std::string g_lastError;
static uint32_t g_evalCount = 0;
static std::unordered_map<std::string, std::string> g_cvars;

static void AppendOutput(const char* s) {
  if (!s) return;
  if (g_output.size() > 8192) g_output.erase(0, g_output.size() - 4096);
  g_output += s;
  g_output += '\n';
}

// ---------- Lua C Functions calling genuine CryEngine WASM Subsystems ----------
static int LuaPrint(lua_State* L) {
  int n = lua_gettop(L);
  std::string line;
  lua_getglobal(L, "tostring");
  for (int i = 1; i <= n; ++i) {
    lua_pushvalue(L, -1);
    lua_pushvalue(L, i);
    lua_rawcall(L, 1, 1);
    const char* s = lua_tostring(L, -1);
    if (i > 1) line += "\t";
    line += (s ? s : "nil");
    lua_pop(L, 1);
  }
  lua_pop(L, 1);
  AppendOutput(line.c_str());
  aion_wasm::GetWebCrySystem()->GetWebLog()->Log("[Lua] %s", line.c_str());
  return 0;
}

static int LuaAlert(lua_State* L) {
  const char* msg = lua_tostring(L, 1);
  if (msg) {
    g_lastError = msg;
    AppendOutput(msg);
    aion_wasm::GetWebCrySystem()->GetWebLog()->LogError("[Lua ERR] %s", msg);
  }
  return 0;
}

static int LuaPakCount(lua_State* L) {
  lua_pushnumber(L, static_cast<lua_Number>(aion_wasm::GetWebCrySystem()->GetWebPak()->GetTotalEntryCount()));
  return 1;
}

static int LuaPakFind(lua_State* L) {
  const char* substr = lua_tostring(L, 1);
  auto* pak = aion_wasm::GetWebCrySystem()->GetWebPak();
  const int total = pak->GetTotalEntryCount();
  std::string needle = substr ? substr : "";
  for (char& c : needle) c = static_cast<char>(tolower((unsigned char)c));

  int found = 0;
  for (int i = 0; i < total; ++i) {
    const char* p = pak->GetEntryPathByIndex(i);
    if (!p) continue;
    std::string low(p);
    for (char& c : low) c = static_cast<char>(tolower((unsigned char)c));
    if (needle.empty() || low.find(needle) != std::string::npos) {
      lua_pushstring(L, p);
      return 1;
    }
    ++found;
  }
  (void)found;
  lua_pushnil(L);
  return 1;
}

static int LuaAnimInfo(lua_State* L) {
  auto& anim = aion_wasm::GetGlobalAnimationRuntime();
  lua_pushnumber(L, static_cast<lua_Number>(anim.GetBoneCount()));
  lua_pushstring(L, anim.GetAnimationName());
  lua_pushnumber(L, static_cast<lua_Number>(anim.GetAnimationDuration()));
  lua_pushnumber(L, static_cast<lua_Number>(anim.GetControllerCount()));
  return 4;
}

static int LuaAnimSetClip(lua_State* L) {
  const char* path = lua_tostring(L, 1);
  const bool ok = path && aion_wasm::GetGlobalAnimationRuntime().LoadCafFromPak(path);
  lua_pushnumber(L, ok ? 1.0f : 0.0f);
  return 1;
}

static int LuaPhysRaycast(lua_State* L) {
  const float org[3] = {
    static_cast<float>(lua_tonumber(L, 1)),
    static_cast<float>(lua_tonumber(L, 2)),
    static_cast<float>(lua_tonumber(L, 3))
  };
  const float dir[3] = {
    static_cast<float>(lua_tonumber(L, 4)),
    static_cast<float>(lua_tonumber(L, 5)),
    static_cast<float>(lua_tonumber(L, 6))
  };
  const float maxD = lua_gettop(L) >= 7 ? static_cast<float>(lua_tonumber(L, 7)) : 200.0f;
  aion_wasm::RaycastResult res;
  const bool hit = aion_wasm::PhysicsRaycast(org, dir, maxD, res);
  lua_pushnumber(L, hit ? 1.0f : 0.0f);
  lua_pushstring(L, hit ? res.entityLabel.c_str() : "");
  lua_pushnumber(L, hit ? res.distance : 0.0f);
  return 3;
}

static int LuaFontMeasure(lua_State* L) {
  const char* txt = lua_tostring(L, 1);
  const uint32_t px = lua_gettop(L) >= 2 ? static_cast<uint32_t>(lua_tonumber(L, 2)) : 24u;
  uint32_t w = 0, h = 0;
  aion_wasm::FontMeasureText(txt, px, w, h);
  lua_pushnumber(L, static_cast<lua_Number>(w));
  lua_pushnumber(L, static_cast<lua_Number>(h));
  return 2;
}

static int LuaInputIsKeyDown(lua_State* L) {
  const char* keyName = lua_tostring(L, 1);
  auto& inp = aion_wasm::GetGlobalInputRuntime();
  const int xkey = inp.GetKeyID(keyName);
  lua_pushnumber(L, (xkey != XKEY_NULL && inp.KeyDown(xkey)) ? 1.0f : 0.0f);
  return 1;
}

static int LuaInputSummary(lua_State* L) {
  lua_pushstring(L, aion_wasm::GetGlobalInputRuntime().GetActionSummary());
  return 1;
}

static int LuaSoundPlay2D(lua_State* L) {
  const char* path = lua_tostring(L, 1);
  const float vol = lua_gettop(L) >= 2 ? static_cast<float>(lua_tonumber(L, 2)) : 0.85f;
  const bool loop = lua_gettop(L) >= 3 && lua_tonumber(L, 3) != 0;
  const int32_t ch = aion_wasm::SoundQueuePlay2D(path, vol, loop);
  lua_pushnumber(L, static_cast<lua_Number>(ch));
  return 1;
}

static int LuaSoundPlayMusic(lua_State* L) {
  const char* path = lua_tostring(L, 1);
  const float vol = lua_gettop(L) >= 2 ? static_cast<float>(lua_tonumber(L, 2)) : 0.65f;
  const int32_t ch = aion_wasm::SoundQueuePlayMusic(path, vol, true);
  lua_pushnumber(L, static_cast<lua_Number>(ch));
  return 1;
}

static int LuaSoundStopMusic(lua_State* L) {
  (void)L;
  aion_wasm::SoundQueueStopMusic();
  return 0;
}

static int LuaSetCVar(lua_State* L) {
  const char* name = lua_tostring(L, 1);
  const char* val = lua_tostring(L, 2);
  aion_wasm::ScriptSetCVar(name, val);
  return 0;
}

static int LuaGetCVar(lua_State* L) {
  const char* name = lua_tostring(L, 1);
  lua_pushstring(L, aion_wasm::ScriptGetCVar(name));
  return 1;
}

static int LuaXmlSummary(lua_State* L) {
  char buf[256];
  std::snprintf(buf, sizeof(buf), "uiFiles=%u materials=%u strings=%u root=%s nodes=%u",
                aion_wasm::XmlGetLastDecodedFilesCount(),
                aion_wasm::XmlGetMaterialCount(),
                aion_wasm::XmlGetStringCount(),
                aion_wasm::XmlGetLastRootTag(),
                aion_wasm::XmlGetLastNodeCount());
  lua_pushstring(L, buf);
  return 1;
}

static int LuaXmlFixup(lua_State* L) {
  const char* raw = lua_tostring(L, 1);
  lua_pushstring(L, aion_wasm::XmlFixupText(raw ? raw : ""));
  return 1;
}

static int LuaNetStatus(lua_State* L) {
  lua_pushstring(L, aion_wasm::NetGetStatusSummary());
  return 1;
}

} // namespace

// ---------- Virtual ICryPak C Hooks for Lua 4.1 liolib.c ----------
extern "C" {

int g_dumpStackOnAlloc = 0;
void DumpCallStack(lua_State* /*L*/) {}

static bool IsStdStream(FILE* f) {
  return f == stdin || f == stdout || f == stderr || f == nullptr;
}

FILE* CryPakOpen(const char* szFile, const char* szMode) {
  auto* pak = aion_wasm::GetWebCrySystem()->GetWebPak();
  if (pak) {
    FILE* f = pak->FOpen(szFile, szMode ? szMode : "rb");
    if (f) return f;
  }
  return nullptr;
}

int CryPakClose(FILE* fp) {
  if (IsStdStream(fp)) return 0;
  auto* pak = aion_wasm::GetWebCrySystem()->GetWebPak();
  return pak ? pak->FClose(fp) : -1;
}

int CryPakFFlush(FILE* fp) {
  if (IsStdStream(fp)) return fflush(fp);
  auto* pak = aion_wasm::GetWebCrySystem()->GetWebPak();
  return pak ? pak->FFlush(fp) : 0;
}

int CryPakFSeek(FILE* handle, long seek, int mode) {
  if (IsStdStream(handle)) return -1;
  auto* pak = aion_wasm::GetWebCrySystem()->GetWebPak();
  return pak ? pak->FSeek(handle, seek, mode) : -1;
}

int CryPakUngetc(int c, FILE* handle) {
  if (IsStdStream(handle)) return ungetc(c, handle);
  auto* pak = aion_wasm::GetWebCrySystem()->GetWebPak();
  return pak ? pak->Ungetc(c, handle) : EOF;
}

int CryPakGetc(FILE* handle) {
  if (IsStdStream(handle)) return EOF;
  auto* pak = aion_wasm::GetWebCrySystem()->GetWebPak();
  return pak ? pak->Getc(handle) : EOF;
}

size_t CryPakFRead(void* data, size_t length, size_t elems, FILE* handle) {
  if (IsStdStream(handle)) return 0;
  auto* pak = aion_wasm::GetWebCrySystem()->GetWebPak();
  return pak ? pak->FRead(data, length, elems, handle) : 0;
}

size_t CryPakFWrite(void* data, size_t length, size_t elems, FILE* handle) {
  if (handle == stdout || handle == stderr) {
    const size_t n = length * elems;
    if (data && n > 0) {
      std::string chunk(reinterpret_cast<const char*>(data), n);
      AppendOutput(chunk.c_str());
    }
    return elems;
  }
  return 0;
}

int CryPakFEof(FILE* handle) {
  if (IsStdStream(handle)) return 1;
  auto* pak = aion_wasm::GetWebCrySystem()->GetWebPak();
  return pak ? pak->FEof(handle) : 1;
}

int CryPakFScanf(FILE* handle, const char* format, ...) {
  (void)handle; (void)format;
  return 0;
}

int CryPakFPrintf(FILE* handle, const char* format, ...) {
  if (!format) return 0;
  if (handle == stdout || handle == stderr) {
    char buf[1024];
    va_list a;
    va_start(a, format);
    const int n = vsnprintf(buf, sizeof(buf), format, a);
    va_end(a);
    AppendOutput(buf);
    return n;
  }
  return 0;
}

char* CryPakFGets(char* str, int n, FILE* handle) {
  if (IsStdStream(handle)) return nullptr;
  auto* pak = aion_wasm::GetWebCrySystem()->GetWebPak();
  return pak ? pak->FGets(str, n, handle) : nullptr;
}

} // extern "C"

namespace aion_wasm {

bool ScriptSystemInit() {
  if (g_L) return true;
  g_L = lua_open(0);
  if (!g_L) return false;

  lua_baselibopen(g_L);
  lua_strlibopen(g_L);
  lua_mathlibopen(g_L);
  lua_iolibopen(g_L);
  lua_bitlibopen(g_L);
  vl_initvectorlib(g_L);

  lua_register(g_L, "print", LuaPrint);
  lua_register(g_L, "_ALERT", LuaAlert);
  lua_register(g_L, "aion_log", LuaPrint);
  lua_register(g_L, "aion_pak_count", LuaPakCount);
  lua_register(g_L, "aion_pak_find", LuaPakFind);
  lua_register(g_L, "aion_anim_info", LuaAnimInfo);
  lua_register(g_L, "aion_anim_set", LuaAnimSetClip);
  lua_register(g_L, "aion_phys_raycast", LuaPhysRaycast);
  lua_register(g_L, "aion_font_measure", LuaFontMeasure);
  lua_register(g_L, "aion_input_key", LuaInputIsKeyDown);
  lua_register(g_L, "aion_input_action", LuaInputSummary);
  lua_register(g_L, "aion_sound_play", LuaSoundPlay2D);
  lua_register(g_L, "aion_sound_music", LuaSoundPlayMusic);
  lua_register(g_L, "aion_sound_stop_music", LuaSoundStopMusic);
  lua_register(g_L, "aion_cvar_set", LuaSetCVar);
  lua_register(g_L, "aion_cvar_get", LuaGetCVar);
  lua_register(g_L, "aion_xml_summary", LuaXmlSummary);
  lua_register(g_L, "aion_xml_fixup", LuaXmlFixup);
  lua_register(g_L, "aion_net_status", LuaNetStatus);

  g_cvars["r_renderer"] = "WebGPU";
  g_cvars["s_soundenable"] = "1";
  g_cvars["sys_wasm_phase"] = "5";

  GetWebCrySystem()->GetWebLog()->Log("CryScriptSystem %s initialized with ICryPak + CryEngine binds", LUA_VERSION);
  return true;
}

void ScriptSystemShutdown() {
  if (g_L) {
    lua_close(g_L);
    g_L = nullptr;
  }
  g_output.clear();
  g_lastError.clear();
  g_evalCount = 0;
  g_cvars.clear();
}

bool ScriptExecuteBuffer(const char* luaCode, size_t byteLen) {
  if (!luaCode || byteLen == 0) return false;
  if (!ScriptSystemInit()) return false;
  g_output.clear();
  g_lastError.clear();

  const int topBefore = lua_gettop(g_L);
  const int rc = lua_dobuffer(g_L, luaCode, byteLen, "browser_console.lua");
  // Capture top return value if user entered an expression/chunk returning values
  const int topAfter = lua_gettop(g_L);
  if (rc == 0 && topAfter > topBefore) {
    lua_getglobal(g_L, "tostring");
    for (int idx = topBefore + 1; idx <= topAfter; ++idx) {
      lua_pushvalue(g_L, topAfter + 1);
      lua_pushvalue(g_L, idx);
      lua_rawcall(g_L, 1, 1);
      const char* s = lua_tostring(g_L, -1);
      AppendOutput(s ? s : "nil");
      lua_pop(g_L, 1);
    }
    lua_settop(g_L, topBefore);
  } else {
    lua_settop(g_L, topBefore);
  }
  g_evalCount++;
  return rc == 0;
}

bool ScriptExecuteFileFromPak(const char* virtualPath) {
  if (!virtualPath || !*virtualPath) return false;
  std::vector<uint8_t> bytes;
  if (!GetWebCrySystem()->GetWebPak()->ReadEntryBytes(virtualPath, bytes) || bytes.empty()) {
    g_lastError = std::string("Missing PAK Lua script: ") + virtualPath;
    return false;
  }
  return ScriptExecuteBuffer(reinterpret_cast<const char*>(bytes.data()), bytes.size());
}

const char* ScriptGetLastOutput() {
  // Trim trailing newline cleanly
  while (!g_output.empty() && g_output.back() == '\n') g_output.pop_back();
  return g_output.c_str();
}

const char* ScriptGetLastError() { return g_lastError.c_str(); }
uint32_t ScriptGetEvalCount() { return g_evalCount; }

const char* ScriptGetCVar(const char* name) {
  if (!name) return "";
  auto it = g_cvars.find(name);
  return (it != g_cvars.end()) ? it->second.c_str() : "";
}

void ScriptSetCVar(const char* name, const char* value) {
  if (!name) return;
  g_cvars[name] = value ? value : "";
}

} // namespace aion_wasm
