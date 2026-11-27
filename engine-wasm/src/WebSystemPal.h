// engine-wasm/src/WebSystemPal.h
#pragma once

#include "stdafx.h"
#include <deque>
#include <string>
#include <utility>
#include <vector>
#include <unordered_map>
#include <memory>

namespace aion_wasm {

struct MountedPakEntry {
  std::string pakName;
  std::string entryPath;
  std::string lowerPath;
  std::string boundPath;
  int priority = 0;
  uint32_t localHeaderOffset = 0;
  uint32_t compressedSize = 0;
  uint32_t uncompressedSize = 0;
  uint32_t crc32 = 0;
  uint16_t method = 0;
  bool isAionMagic = false;
  size_t archiveIndex = 0;
};

struct MountedPakArchive {
  std::string name;
  std::string bindRoot;
  int priority = 0;
  std::vector<uint8_t> rawBytes;
  std::unordered_map<std::string, std::vector<uint8_t>> cachedDecompressed;
  std::vector<MountedPakEntry> entries;
  bool isAionFormat = false;
  bool isStreamBacked = false;
};

class CWebCryPak : public ICryPak {
public:
  CWebCryPak();
  virtual ~CWebCryPak();

  bool MountPakFromMemory(const char* pakName, const uint8_t* data, size_t size);
  bool MountPakFromMemoryWithRoot(const char* pakName, const char* bindRoot, int priority, const uint8_t* data, size_t size);
  static bool ProbeEocdFromTail(const uint8_t* tail, size_t tailSize, size_t totalFileSize, uint32_t& outCdOffset, uint32_t& outCdSize, bool& outIsAionMagic);
  bool MountPakCentralDirectory(const char* pakName, const uint8_t* cdBytes, size_t cdSize, bool isAionMagic);
  bool MountPakCentralDirectoryWithRoot(const char* pakName, const char* bindRoot, int priority, const uint8_t* cdBytes, size_t cdSize, bool isAionMagic);
  bool RegisterLooseFile(const char* virtualPath, const uint8_t* data, size_t size);
  bool IsEntryCached(const char* virtualPath) const;
  bool IsEntryLayerCached(const MountedPakEntry& entry) const;
  bool GetEntryMeta(const char* virtualPath, MountedPakEntry& outEntry) const;
  size_t GetEntryLayers(const char* virtualPath, std::vector<MountedPakEntry>& outLayers) const;
  bool CacheEntryFromLocalSlice(const char* virtualPath, const uint8_t* sliceData, size_t sliceSize);
  bool CacheEntryLayerFromLocalSlice(const char* virtualPath, size_t layerIdx, const uint8_t* sliceData, size_t sliceSize);
  bool EvictCachedEntry(const char* virtualPath);
  void SetCacheBudgetBytes(size_t maxBytes);
  size_t GetCacheBudgetBytes() const { return m_maxCacheBytes; }
  size_t EvictToTargetBytes(size_t targetBytes);
  void GetPakCacheStats(
    size_t& outCachedBytes,
    size_t& outBudgetBytes,
    size_t& outCachedEntries,
    uint64_t& outLoadedTotal,
    uint64_t& outEvictedTotal,
    uint32_t& outAllocFailures
  ) const;
  bool ReadAllEntryLayers(const char* virtualPath, std::vector<std::vector<uint8_t>>& outBuffers);
  void ClearAllPaks();
  int GetTotalEntryCount() const;
  const char* GetEntryPathByIndex(int index) const;
  bool ReadEntryBytes(const char* virtualPath, std::vector<uint8_t>& outBytes);

  // ICryPak overrides
  bool Init(const char* szBasePath) override { (void)szBasePath; return true; }
  void Release() override {}
  bool OpenPack(const char* pName, unsigned nFlags = FLAGS_PATH_REAL) override { (void)pName; (void)nFlags; return false; }
  bool OpenPack(const char* pBindingRoot, const char* pName, unsigned nFlags = FLAGS_PATH_REAL) override { (void)pBindingRoot; (void)pName; (void)nFlags; return false; }
  bool ClosePack(const char* pName, unsigned nFlags = FLAGS_PATH_REAL) override { (void)pName; (void)nFlags; return false; }
  bool OpenPacks(const char* pWildcard, unsigned nFlags = FLAGS_PATH_REAL) override { (void)pWildcard; (void)nFlags; return false; }
  bool OpenPacks(const char* pBindingRoot, const char* pWildcard, unsigned nFlags = FLAGS_PATH_REAL) override { (void)pBindingRoot; (void)pWildcard; (void)nFlags; return false; }
  bool ClosePacks(const char* pWildcard, unsigned nFlags = FLAGS_PATH_REAL) override { (void)pWildcard; (void)nFlags; return false; }
  void AddMod(const char* szMod) override { (void)szMod; }
  void RemoveMod(const char* szMod) override { (void)szMod; }
  PakInfo* GetPakInfo() override { return nullptr; }
  void FreePakInfo(PakInfo* p) override { (void)p; }

  FILE* FOpen(const char* pName, const char* mode, unsigned nFlags = 0) override;
  FILE* FOpen(const char* pName, const char* mode, char* szFileGamePath, int nLen) override;
  size_t FRead(void* data, size_t length, size_t elems, FILE* handle) override;
  size_t FWrite(void* data, size_t length, size_t elems, FILE* handle) override;
  int FSeek(FILE* handle, long seek, int mode) override;
  long FTell(FILE* handle) override;
  int FClose(FILE* handle) override;
  int FEof(FILE* handle) override;
  int FFlush(FILE* handle) override { (void)handle; return 0; }
  int FPrintf(FILE* handle, const char* format, ...) override { (void)handle; (void)format; return 0; }
  char* FGets(char* str, int n, FILE* handle) override;
  int Getc(FILE* handle) override;
  int Ungetc(int c, FILE* handle) override;

  intptr_t FindFirst(const char* pDir, struct _finddata_t* fd) override { (void)pDir; (void)fd; return -1; }
  int FindNext(intptr_t handle, struct _finddata_t* fd) override { (void)handle; (void)fd; return -1; }
  int FindClose(intptr_t handle) override { (void)handle; return -1; }
  FILETIME GetModificationTime(FILE* f) override { (void)f; FILETIME ft = {0, 0}; return ft; }
  bool MakeDir(const char* szPath) override { (void)szPath; return false; }
  ICryArchive* OpenArchive(const char* szPath, unsigned nFlags = FLAGS_PATH_REAL) override { (void)szPath; (void)nFlags; return nullptr; }
  const char* GetFileArchivePath(FILE* f) override;
  int RawCompress(const void* pUncompressed, unsigned long* pDestSize, void* pCompressed, unsigned long nSrcSize, int nLevel = -1) override;
  int RawUncompress(void* pUncompressed, unsigned long* pDestSize, const void* pCompressed, unsigned long nSrcSize) override;
  void RecordFileOpen(bool bEnable) override { (void)bEnable; }
  void RecordFile(const char* szFilename) override { (void)szFilename; }
  void EnumerateRecordedFiles(RecordedFilesEnumCallback enumCallback) override { (void)enumCallback; }

private:
  struct VirtualFileHandle {
    std::vector<uint8_t> data;
    std::string sourcePak;
    size_t cursor = 0;
  };

  std::vector<std::unique_ptr<MountedPakArchive>> m_archives;
  std::vector<MountedPakEntry> m_flatEntries;
  std::unordered_map<std::string, size_t> m_lookupByFullPath;
  std::unordered_map<std::string, size_t> m_lookupByBasename;
  std::unordered_map<std::string, std::vector<uint8_t>> m_looseFiles;
  std::unordered_map<FILE*, std::unique_ptr<VirtualFileHandle>> m_openHandles;
  size_t m_cachedDecompressedBytes = 0;
  size_t m_maxCacheBytes = 128u * 1024u * 1024u;
  uint64_t m_loadedEntriesTotal = 0;
  uint64_t m_evictedEntriesTotal = 0;
  uint32_t m_allocFailureCount = 0;
  std::deque<std::pair<size_t, std::string>> m_cacheFifo;

  bool EnsureAllocationHeadroom(size_t neededBytes);
  void IndexEntryWithPriority(size_t flatIdx);
  void StoreDecodedInArchive(size_t archiveIdx, const std::string& lowerPath, std::vector<uint8_t> decoded);
  static bool IsPinnedCachePath(const std::string& lowerPath);
  static bool InflateZipPayload(
    const uint8_t* compData,
    size_t compSize,
    uint32_t uncompressedSize,
    uint16_t method,
    bool isAionXor,
    std::vector<uint8_t>& outBytes
  );
  bool DecompressEntry(const MountedPakEntry& entry, std::vector<uint8_t>& outBytes) const;
  static std::string NormalizePath(const char* p);
  static std::string NormalizeBindRoot(const char* bindRoot);
};

class CWebLog : public ILog {
public:
  void LogV(const ELogType nType, const char* szFormat, va_list args) override;
  void Release() override {}
  void SetFileName(const char* command = nullptr) override { (void)command; }
  const char* GetFileName() override { return "wasm-memory.log"; }
  void Log(const char* szCommand, ...) override;
  void LogWarning(const char* szCommand, ...) override;
  void LogError(const char* szCommand, ...) override;
  void LogPlus(const char* command, ...) override;
  void LogToFile(const char* command, ...) override;
  void LogToFilePlus(const char* command, ...) override;
  void LogToConsole(const char* command, ...) override;
  void LogToConsolePlus(const char* command, ...) override;
  void UpdateLoadingScreen(const char* command, ...) override { (void)command; }
  void UpdateLoadingScreenPlus(const char* command, ...) override { (void)command; }
  void EnableVerbosity(bool bEnable) override { (void)bEnable; }
  void SetVerbosity(int verbosity) override { m_verbosity = verbosity; }
  int GetVerbosityLevel() override { return m_verbosity; }

  const std::string& GetBufferedLogs() const { return m_buffer; }
  void ClearBufferedLogs() { m_buffer.clear(); }

private:
  int m_verbosity = 5;
  std::string m_buffer;
};

class CWebSystem : public ISystem {
public:
  CWebSystem();
  virtual ~CWebSystem() = default;

  CWebCryPak* GetWebPak() { return &m_pak; }
  CWebLog* GetWebLog() { return &m_log; }

  // All 151 virtual slots matching CryCommon/ISystem.h
  bool CreateGame(const SGameInitParams& params) override { (void)params; return false; }
  bool IsLoadingScreenEnabled() override { return false; }
  bool IsPreloadDone() override { return true; }
  void SetLoadingProgress(float progress) override { (void)progress; }
  void Release() override {}
  void ShutDown(bool bRelaunch = false) override { (void)bRelaunch; }
  bool WasInDevMode() override { return false; }
  void Relaunch(bool bRelaunch) override { (void)bRelaunch; }
  void UpdateLoadingScreen() override {}
  void RenderBegin() override {}
  void Render() override {}
  void RenderEnd() override {}
  void RenderStatistics() override {}
  void DumpMemoryUsageStatistics() override {}
  void Quit() override { m_quitting = true; }
  bool IsQuitting() override { return m_quitting; }
  float Slot16() override { return 1.0f; }
  bool Slot17() override { return false; }
  void Slot18() override {}
  bool Slot19() override { return true; }
  void Error(const char* sFormat, ...) override;
  void SetForceNonDevMode(const bool bValue) override { (void)bValue; }
  void Warning(int module, int severity, int flags, const char* file, const char* format, ...) override;
  bool GetForceNonDevMode() const override { return true; }
  bool CheckLogVerbosity(int verbosity) override { return verbosity <= 5; }
  bool IsDedicated() override { return false; }
  bool Update(int updateFlags = 0, int nPauseMode = 0) override { (void)updateFlags; (void)nPauseMode; return true; }
  void UpdateScriptSink() override {}
  bool IsDevMode() const override { return false; }
  void* Slot29() override { return nullptr; }
  CCamera& GetViewCamera() override { return *m_pDummyCamera; }
  void Slot31() override {}
  void Slot32() override {}
  void CreateEntityScriptBinding(void* pEntity) override { (void)pEntity; }
  void IgnoreUpdates(bool bIgnore) override { (void)bIgnore; }
  bool Slot35() override { return true; }
  IGame* GetIGame() override { return nullptr; }
  INetwork* GetINetwork() override { return nullptr; }
  void Slot38() override {}
  void Slot39() override {}
  IRenderer* GetIRenderer() override { return nullptr; }
  IInput* GetIInput() override { return nullptr; }
  ITimer* GetITimer() override { return nullptr; }
  ICryPak* GetIPak() override { return &m_pak; }
  IConsole* GetIConsole() override { return nullptr; }
  IScriptSystem* GetIScriptSystem() override { return nullptr; }
  I3DEngine* GetI3DEngine() override { return nullptr; }
  ICryCharManager* GetIAnimationSystem() override { return nullptr; }
  ISoundSystem* GetISoundSystem() override { return nullptr; }
  IMusicSystem* GetIMusicSystem() override { return nullptr; }
  IPhysicalWorld* GetIPhysicalWorld() override { return nullptr; }
  IMovieSystem* GetIMovieSystem() override { return nullptr; }
  IAISystem* GetAISystem() override { return nullptr; }
  IMemoryManager* GetIMemoryManager() override { return nullptr; }
  IEntitySystem* GetIEntitySystem() override { return nullptr; }
  ICryFont* GetICryFont() override { return nullptr; }
  ILog* GetILog() override { return &m_log; }
  IStreamEngine* GetStreamEngine() override { return nullptr; }
  CLUADbg* GetLuaDebugger() override { return nullptr; }
  IValidator* GetIValidator() override { return nullptr; }
  IFrameProfileSystem* GetIProfileSystem() override { return nullptr; }
  const char* GetUserName() override { return "aion-wasm"; }
  int GetCPUFlags() override { return 0; }
  double GetSecondsPerCycle() override { return 1.0 / 1000000.0; }
  float GetGCFrequency() override { return 10.0f; }
  void SetGCFrequency(float fRate) override { (void)fRate; }
  void DebugStats(bool checkpoint, bool leaks) override { (void)checkpoint; (void)leaks; }
  void DumpWinHeaps() override {}
  int DumpMMStats(bool log) override { (void)log; return 0; }
  void* Slot69() override { return nullptr; }
  void* Slot70() override { return nullptr; }
  void* Slot71() override { return nullptr; }
  void* Slot72() override { return nullptr; }
  void* Slot73() override { return nullptr; }
  const SFileVersion& GetFileVersion() override { return m_version; }
  void* Slot75() override { return nullptr; }
  void* Slot76() override { return nullptr; }
  void* Slot77() override { return nullptr; }
  const SFileVersion& GetProductVersion() override { return m_version; }
  XDOM::IXMLDOMDocument* CreateXMLDocument() override { return nullptr; }
  XmlNodeRef CreateXmlNode(const char* sNodeName = "") override { (void)sNodeName; return XmlNodeRef(nullptr); }
  XmlNodeRef LoadXmlFile(const char* sFilename) override { (void)sFilename; return XmlNodeRef(nullptr); }
  XmlNodeRef LoadXmlFromString(const char* sXmlString) override { (void)sXmlString; return XmlNodeRef(nullptr); }
  void SetIProcess(void* pProcess) override { (void)pProcess; }
  void* GetIProcess() override { return nullptr; }
  IRenderer* CreateRenderer(bool fullscreen, void* hinst, void* hWndAttach) override { (void)fullscreen; (void)hinst; (void)hWndAttach; return nullptr; }
  bool IsTestMode() const override { return false; }
  void ShowDebugger(const char* pszSourceFile, int iLine, const char* pszReason) override { (void)pszSourceFile; (void)iLine; (void)pszReason; }
  void SetFrameProfiler(bool on, bool display, char* prefix) override { (void)on; (void)display; (void)prefix; }
  void OnEnvironmentUpdate() override {}

  void Slot90() override {}  void Slot91() override {}  void Slot92() override {}  void Slot93() override {}
  void Slot94() override {}  void Slot95() override {}  void Slot96() override {}  void Slot97() override {}
  void Slot98() override {}  void Slot99() override {}  void Slot100() override {} void Slot101() override {}
  void Slot102() override {} void Slot103() override {} void Slot104() override {} void Slot105() override {}
  void Slot106() override {} void Slot107() override {} void Slot108() override {} void Slot109() override {}
  void Slot110() override {} void Slot111() override {} void Slot112() override {} void Slot113() override {}
  void Slot114() override {} void Slot115() override {} void Slot116() override {} void Slot117() override {}
  void Slot118() override {} void Slot119() override {} void Slot120() override {} void Slot121() override {}
  void Slot122() override {} void Slot123() override {} void Slot124() override {} void Slot125() override {}
  void Slot126() override {} void Slot127() override {} void Slot128() override {} void Slot129() override {}
  void Slot130() override {} void Slot131() override {} void Slot132() override {} void Slot133() override {}
  void Slot134() override {} void Slot135() override {} void Slot136() override {} void Slot137() override {}
  void Slot138() override {} void Slot139() override {} void Slot140() override {} void Slot141() override {}
  void Slot142() override {} void Slot143() override {} void Slot144() override {} void Slot145() override {}
  void Slot146() override {} void Slot147() override {} void Slot148() override {}

  bool Init(const SSystemInitParams& params) override;

private:
  CWebCryPak m_pak;
  CWebLog m_log;
  CCamera* m_pDummyCamera = nullptr;
  SFileVersion m_version;
  bool m_quitting = false;
};

CWebSystem* InitWebCryEngineRuntime();
CWebSystem* GetWebCrySystem();

} // namespace aion_wasm
