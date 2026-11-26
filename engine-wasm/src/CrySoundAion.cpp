// engine-wasm/src/CrySoundAion.cpp
// Web Audio PAL sound manager & OggS Vorbis container parser backing CrySoundSystem.

#include "CrySoundAion.h"
#include "WebSystemPal.h"

#include <algorithm>
#include <cstring>

namespace aion_wasm {

namespace {

static std::vector<QueuedSoundCommand> g_cmdQueue;
static int32_t g_nextChannelId = 1;
static float g_masterVolume = 0.85f;
static float g_sfxVolume = 0.85f;
static float g_musicVolume = 0.65f;
static uint32_t g_activeVoices = 0;
static std::string g_activeMusic;

static uint32_t ReadLE32(const uint8_t* p) {
  uint32_t v = 0;
  std::memcpy(&v, p, 4);
  return v;
}

static int32_t ReadLEI32(const uint8_t* p) {
  int32_t v = 0;
  std::memcpy(&v, p, 4);
  return v;
}

} // namespace

void SoundSystemReset() {
  g_cmdQueue.clear();
  g_nextChannelId = 1;
  g_activeVoices = 0;
  g_activeMusic.clear();
}

bool SoundInspectOggFromPak(const char* virtualPath, OggVorbisHeaderInfo& outInfo) {
  outInfo = OggVorbisHeaderInfo{};
  if (!virtualPath || !*virtualPath) return false;
  std::vector<uint8_t> bytes;
  if (!GetWebCrySystem()->GetWebPak()->ReadEntryBytes(virtualPath, bytes) || bytes.size() < 58) {
    return false;
  }

  // Standard OggS page 0 header check (27 bytes + segment table + "\x01vorbis" ID packet)
  if (std::memcmp(bytes.data(), "OggS", 4) != 0) {
    return false;
  }
  outInfo.isOggS = true;
  outInfo.serialNumber = ReadLE32(bytes.data() + 14);
  const uint8_t pageSegments = bytes[26];
  const size_t payloadOffset = 27 + static_cast<size_t>(pageSegments);
  if (payloadOffset + 30 <= bytes.size() &&
      bytes[payloadOffset] == 0x01 &&
      std::memcmp(bytes.data() + payloadOffset + 1, "vorbis", 6) == 0) {
    outInfo.isVorbis = true;
    outInfo.channels = bytes[payloadOffset + 11];
    outInfo.sampleRate = ReadLE32(bytes.data() + payloadOffset + 12);
    outInfo.bitrateNominal = ReadLEI32(bytes.data() + payloadOffset + 20);
  }
  return outInfo.isOggS;
}

int32_t SoundQueuePlay2D(const char* pakEntryPath, float volume, bool loop) {
  if (!pakEntryPath || !*pakEntryPath) return -1;
  const int32_t id = g_nextChannelId++;
  QueuedSoundCommand cmd;
  cmd.type = SND_CMD_PLAY_2D;
  cmd.channelId = id;
  cmd.loop = loop;
  cmd.pakEntryPath = pakEntryPath;
  cmd.volume = std::max(0.0f, std::min(2.0f, volume));
  g_cmdQueue.push_back(std::move(cmd));
  g_activeVoices++;
  return id;
}

int32_t SoundQueuePlay3D(const char* pakEntryPath, float x, float y, float z, float volume, bool loop, float minDist, float maxDist) {
  if (!pakEntryPath || !*pakEntryPath) return -1;
  const int32_t id = g_nextChannelId++;
  QueuedSoundCommand cmd;
  cmd.type = SND_CMD_PLAY_3D;
  cmd.channelId = id;
  cmd.loop = loop;
  cmd.pakEntryPath = pakEntryPath;
  cmd.pos[0] = x;
  cmd.pos[1] = y;
  cmd.pos[2] = z;
  cmd.volume = std::max(0.0f, std::min(2.0f, volume));
  cmd.minDist = std::max(0.5f, minDist);
  cmd.maxDist = std::max(cmd.minDist + 1.0f, maxDist);
  g_cmdQueue.push_back(std::move(cmd));
  g_activeVoices++;
  return id;
}

int32_t SoundQueuePlayMusic(const char* pakEntryPath, float volume, bool loop) {
  if (!pakEntryPath || !*pakEntryPath) return -1;
  const int32_t id = g_nextChannelId++;
  QueuedSoundCommand cmd;
  cmd.type = SND_CMD_PLAY_MUSIC;
  cmd.channelId = id;
  cmd.loop = loop;
  cmd.pakEntryPath = pakEntryPath;
  cmd.volume = std::max(0.0f, std::min(2.0f, volume));
  g_cmdQueue.push_back(std::move(cmd));
  g_activeMusic = pakEntryPath;
  return id;
}

void SoundQueueStopMusic() {
  QueuedSoundCommand cmd;
  cmd.type = SND_CMD_STOP_MUSIC;
  g_cmdQueue.push_back(std::move(cmd));
  g_activeMusic.clear();
}

void SoundQueueStopChannel(int32_t channelId) {
  QueuedSoundCommand cmd;
  cmd.type = SND_CMD_STOP_CHANNEL;
  cmd.channelId = channelId;
  g_cmdQueue.push_back(std::move(cmd));
  if (g_activeVoices > 0) g_activeVoices--;
}

void SoundSetListener(float px, float py, float pz, float fx, float fy, float fz, float ux, float uy, float uz) {
  // Collapse pending listener updates into at most one command per frame
  for (auto& existing : g_cmdQueue) {
    if (existing.type == SND_CMD_SET_LISTENER) {
      existing.pos[0] = px; existing.pos[1] = py; existing.pos[2] = pz;
      existing.forward[0] = fx; existing.forward[1] = fy; existing.forward[2] = fz;
      existing.up[0] = ux; existing.up[1] = uy; existing.up[2] = uz;
      return;
    }
  }
  QueuedSoundCommand cmd;
  cmd.type = SND_CMD_SET_LISTENER;
  cmd.pos[0] = px; cmd.pos[1] = py; cmd.pos[2] = pz;
  cmd.forward[0] = fx; cmd.forward[1] = fy; cmd.forward[2] = fz;
  cmd.up[0] = ux; cmd.up[1] = uy; cmd.up[2] = uz;
  g_cmdQueue.push_back(std::move(cmd));
}

void SoundSetVolumes(float masterVol, float sfxVol, float musicVol) {
  g_masterVolume = std::max(0.0f, std::min(1.0f, masterVol));
  g_sfxVolume = std::max(0.0f, std::min(1.0f, sfxVol));
  g_musicVolume = std::max(0.0f, std::min(1.0f, musicVol));
  QueuedSoundCommand cmd;
  cmd.type = SND_CMD_SET_VOLUMES;
  cmd.pos[0] = g_masterVolume;
  cmd.pos[1] = g_sfxVolume;
  cmd.pos[2] = g_musicVolume;
  g_cmdQueue.push_back(std::move(cmd));
}

uint32_t SoundGetCommandCount() {
  return static_cast<uint32_t>(g_cmdQueue.size());
}

const QueuedSoundCommand* SoundGetCommand(uint32_t index) {
  return (index < g_cmdQueue.size()) ? &g_cmdQueue[index] : nullptr;
}

void SoundClearCommands() {
  g_cmdQueue.clear();
}

float SoundGetMasterVolume() { return g_masterVolume; }
float SoundGetSfxVolume() { return g_sfxVolume; }
float SoundGetMusicVolume() { return g_musicVolume; }
uint32_t SoundGetActiveVoiceCount() { return g_activeVoices; }
const char* SoundGetActiveMusicPath() { return g_activeMusic.c_str(); }

} // namespace aion_wasm
