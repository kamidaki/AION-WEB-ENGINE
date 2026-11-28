// engine/src/exports/WasmExportsCoreVfs.cpp
// Exported C ABI: runtime bootstrap, logging, memory telemetry, and CWebCryPak VFS operations.
#include "WasmExportsCommon.h"
#include "WebSystemPal.h"
#include "CryPhysicsSceneAion.h"
#include "CryFontAion.h"
#include "CrySoundAion.h"
#include "CryInputAion.h"
#include "AionXmlAion.h"
#include "CryMovieAion.h"
#include "AionNetAion.h"
#include "CryScriptAion.h"
#include <cstdio>
#include <string>
#include <vector>

namespace {
static std::string g_memStatsJson;
static std::vector<uint8_t> g_lastPakEntryBytes;
static uint32_t g_lastProbeCdSize = 0;
static uint32_t g_lastProbeMagic = 0;
static aion_wasm::MountedPakEntry g_lastProbedEntry;
static std::vector<aion_wasm::MountedPakEntry> g_lastEntryLayers;
} // namespace

AION_EXPORT int aion_wasm_init() {
  auto* sys = aion_wasm::InitWebCryEngineRuntime();
  aion_wasm::PhysicsResetWorld();
  aion_wasm::FontSystemReset();
  aion_wasm::SoundSystemReset();
  aion_wasm::GetGlobalInputRuntime().ClearKeyState();
  aion_wasm::XmlSystemReset();
  aion_wasm::MovieSystemReset();
  aion_wasm::NetSystemReset();
  aion_wasm::ScriptSystemShutdown();
  aion_wasm::ScriptSystemInit();
  return sys ? 1 : 0;
}

AION_EXPORT const char* aion_wasm_version() {
  return "AION-CryEngine-WASM/5.0 (CrySystem+Cry3DEngine+CryAnimation+CryPhysics+CryEntitySystem+CryFont/FT2+CryInput+CrySound+CryScript/Lua4.1+CryNet/AionXml C++)";
}

AION_EXPORT const char* aion_wasm_get_logs() {
  return aion_wasm::GetWebCrySystem()->GetWebLog()->GetBufferedLogs().c_str();
}

AION_EXPORT int aion_pak_mount(const char* pakName, const uint8_t* bytesPtr, uint32_t byteSize) {
  if (!bytesPtr || byteSize == 0) return 0;
  return aion_wasm::GetWebCrySystem()->GetWebPak()->MountPakFromMemory(pakName, bytesPtr, byteSize) ? 1 : 0;
}

AION_EXPORT int aion_pak_mount_with_root(const char* pakName, const char* bindRoot, int priority, const uint8_t* bytesPtr, uint32_t byteSize) {
  if (!bytesPtr || byteSize == 0) return 0;
  return aion_wasm::GetWebCrySystem()->GetWebPak()->MountPakFromMemoryWithRoot(pakName, bindRoot, priority, bytesPtr, byteSize) ? 1 : 0;
}

AION_EXPORT int32_t aion_pak_probe_eocd(const uint8_t* tailPtr, uint32_t tailSize, uint32_t totalFileSize) {
  uint32_t cdOff = 0, cdSize = 0;
  bool isAion = false;
  if (!aion_wasm::CWebCryPak::ProbeEocdFromTail(tailPtr, tailSize, totalFileSize, cdOff, cdSize, isAion)) {
    g_lastProbeCdSize = 0;
    g_lastProbeMagic = 0;
    return -1;
  }
  g_lastProbeCdSize = cdSize;
  g_lastProbeMagic = isAion ? 1u : 0u;
  return static_cast<int32_t>(cdOff);
}

AION_EXPORT uint32_t aion_pak_get_probe_cd_size() { return g_lastProbeCdSize; }
AION_EXPORT uint32_t aion_pak_get_probe_magic() { return g_lastProbeMagic; }

AION_EXPORT int aion_pak_mount_cd(const char* pakName, const uint8_t* cdPtr, uint32_t cdSize, int isAionMagic) {
  return aion_wasm::GetWebCrySystem()->GetWebPak()->MountPakCentralDirectory(pakName, cdPtr, cdSize, isAionMagic != 0) ? 1 : 0;
}

AION_EXPORT int aion_pak_mount_cd_with_root(const char* pakName, const char* bindRoot, int priority, const uint8_t* cdPtr, uint32_t cdSize, int isAionMagic) {
  return aion_wasm::GetWebCrySystem()->GetWebPak()->MountPakCentralDirectoryWithRoot(pakName, bindRoot, priority, cdPtr, cdSize, isAionMagic != 0) ? 1 : 0;
}

AION_EXPORT int aion_pak_register_loose_file(const char* virtualPath, const uint8_t* dataPtr, uint32_t byteSize) {
  return aion_wasm::GetWebCrySystem()->GetWebPak()->RegisterLooseFile(virtualPath, dataPtr, byteSize) ? 1 : 0;
}

AION_EXPORT int aion_pak_is_entry_cached(const char* virtualPath) {
  return aion_wasm::GetWebCrySystem()->GetWebPak()->IsEntryCached(virtualPath) ? 1 : 0;
}

AION_EXPORT uint32_t aion_pak_get_entry_meta(const char* virtualPath, int fieldIdx) {
  g_lastProbedEntry = aion_wasm::MountedPakEntry{};
  if (!aion_wasm::GetWebCrySystem()->GetWebPak()->GetEntryMeta(virtualPath, g_lastProbedEntry)) {
    return 0;
  }
  switch (fieldIdx) {
    case 0: return 1u;
    case 1: return g_lastProbedEntry.localHeaderOffset;
    case 2: return g_lastProbedEntry.compressedSize;
    case 3: return g_lastProbedEntry.uncompressedSize;
    case 4: return g_lastProbedEntry.method;
    case 5: return g_lastProbedEntry.isAionMagic ? 1u : 0u;
    default: return 0u;
  }
}

AION_EXPORT const char* aion_pak_get_entry_pak_name(const char* virtualPath) {
  if (!aion_wasm::GetWebCrySystem()->GetWebPak()->GetEntryMeta(virtualPath, g_lastProbedEntry)) {
    return "";
  }
  return g_lastProbedEntry.pakName.c_str();
}

AION_EXPORT int aion_pak_cache_entry_slice(const char* virtualPath, const uint8_t* slicePtr, uint32_t sliceSize) {
  return aion_wasm::GetWebCrySystem()->GetWebPak()->CacheEntryFromLocalSlice(virtualPath, slicePtr, sliceSize) ? 1 : 0;
}

AION_EXPORT int aion_pak_evict_entry(const char* virtualPath) {
  return aion_wasm::GetWebCrySystem()->GetWebPak()->EvictCachedEntry(virtualPath) ? 1 : 0;
}

AION_EXPORT void aion_pak_set_cache_budget(uint32_t maxBytes) {
  aion_wasm::GetWebCrySystem()->GetWebPak()->SetCacheBudgetBytes(static_cast<size_t>(maxBytes));
}

AION_EXPORT const char* aion_memory_get_stats_json() {
  size_t pakBytes = 0, pakBudget = 0, pakEntries = 0;
  uint64_t pakLoadedTotal = 0, pakEvictedTotal = 0;
  uint32_t allocFailures = 0;
  aion_wasm::GetWebCrySystem()->GetWebPak()->GetPakCacheStats(
    pakBytes, pakBudget, pakEntries, pakLoadedTotal, pakEvictedTotal, allocFailures
  );
  uint64_t committedBytes = 0;
  uint64_t heapMaxBytes = 2147483648ULL;
  uint64_t heapUsedBytes = 0;
  uint64_t heapFreeBytes = 0;
#ifdef __EMSCRIPTEN__
  committedBytes = static_cast<uint64_t>(emscripten_get_heap_size());
  heapMaxBytes = static_cast<uint64_t>(emscripten_get_heap_max());
  struct mallinfo mi = mallinfo();
  heapUsedBytes = static_cast<uint64_t>(static_cast<size_t>(mi.uordblks));
  heapFreeBytes = static_cast<uint64_t>(static_cast<size_t>(mi.fordblks));
#endif
  char buf[512];
  std::snprintf(
    buf,
    sizeof(buf),
    "{\"wasmHeapUsedBytes\":%llu,\"wasmHeapFreeBytes\":%llu,\"wasmCommittedBytes\":%llu,"
    "\"wasmMaxBytes\":%llu,\"pakCacheBytes\":%llu,\"pakCacheBudgetBytes\":%llu,"
    "\"pakCachedEntries\":%llu,\"pakLoadedTotal\":%llu,\"pakEvictedTotal\":%llu,"
    "\"allocFailures\":%u}",
    static_cast<unsigned long long>(heapUsedBytes),
    static_cast<unsigned long long>(heapFreeBytes),
    static_cast<unsigned long long>(committedBytes),
    static_cast<unsigned long long>(heapMaxBytes),
    static_cast<unsigned long long>(pakBytes),
    static_cast<unsigned long long>(pakBudget),
    static_cast<unsigned long long>(pakEntries),
    static_cast<unsigned long long>(pakLoadedTotal),
    static_cast<unsigned long long>(pakEvictedTotal),
    static_cast<unsigned int>(allocFailures)
  );
  g_memStatsJson = buf;
  return g_memStatsJson.c_str();
}

AION_EXPORT uint32_t aion_pak_get_entry_layer_count(const char* virtualPath) {
  return static_cast<uint32_t>(aion_wasm::GetWebCrySystem()->GetWebPak()->GetEntryLayers(virtualPath, g_lastEntryLayers));
}

AION_EXPORT uint32_t aion_pak_get_entry_layer_meta(uint32_t layerIdx, int fieldIdx) {
  if (layerIdx >= g_lastEntryLayers.size()) return 0u;
  const auto& e = g_lastEntryLayers[layerIdx];
  switch (fieldIdx) {
    case 0: return 1u;
    case 1: return e.localHeaderOffset;
    case 2: return e.compressedSize;
    case 3: return e.uncompressedSize;
    case 4: return e.method;
    case 5: return e.isAionMagic ? 1u : 0u;
    case 6: return aion_wasm::GetWebCrySystem()->GetWebPak()->IsEntryLayerCached(e) ? 1u : 0u;
    default: return 0u;
  }
}

AION_EXPORT const char* aion_pak_get_entry_layer_pak_name(uint32_t layerIdx) {
  if (layerIdx >= g_lastEntryLayers.size()) return "";
  return g_lastEntryLayers[layerIdx].pakName.c_str();
}

AION_EXPORT int aion_pak_cache_entry_layer_slice(const char* virtualPath, uint32_t layerIdx, const uint8_t* slicePtr, uint32_t sliceSize) {
  return aion_wasm::GetWebCrySystem()->GetWebPak()->CacheEntryLayerFromLocalSlice(virtualPath, layerIdx, slicePtr, sliceSize) ? 1 : 0;
}

AION_EXPORT void aion_pak_clear() {
  aion_wasm::GetWebCrySystem()->GetWebPak()->ClearAllPaks();
}

AION_EXPORT int aion_pak_get_entry_count() {
  return aion_wasm::GetWebCrySystem()->GetWebPak()->GetTotalEntryCount();
}

AION_EXPORT const char* aion_pak_get_entry_name(int index) {
  return aion_wasm::GetWebCrySystem()->GetWebPak()->GetEntryPathByIndex(index);
}

AION_EXPORT uint32_t aion_pak_read_entry(const char* virtualPath) {
  g_lastPakEntryBytes.clear();
  if (!aion_wasm::GetWebCrySystem()->GetWebPak()->ReadEntryBytes(virtualPath, g_lastPakEntryBytes)) {
    return 0;
  }
  return static_cast<uint32_t>(g_lastPakEntryBytes.size());
}

AION_EXPORT const uint8_t* aion_pak_get_entry_data_ptr() {
  return g_lastPakEntryBytes.empty() ? nullptr : g_lastPakEntryBytes.data();
}

