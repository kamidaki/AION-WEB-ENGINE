// engine-wasm/src/CrySoundAion.h
// Web Audio PAL replacement for CrySoundSystem + fmodex64 (Ogg Vorbis VFS parser + 3D spatial sound queue).
#pragma once

#include <cstdint>
#include <string>
#include <vector>

namespace aion_wasm {

struct OggVorbisHeaderInfo {
  bool isOggS = false;
  bool isVorbis = false;
  uint8_t channels = 0;
  uint32_t sampleRate = 0;
  int32_t bitrateNominal = 0;
  uint32_t serialNumber = 0;
};

enum SoundCommandType : uint32_t {
  SND_CMD_PLAY_2D     = 1,
  SND_CMD_PLAY_3D     = 2,
  SND_CMD_PLAY_MUSIC  = 3,
  SND_CMD_STOP_CHANNEL = 4,
  SND_CMD_STOP_MUSIC  = 5,
  SND_CMD_SET_LISTENER = 6,
  SND_CMD_SET_VOLUMES = 7
};

struct QueuedSoundCommand {
  uint32_t type = 0;
  int32_t channelId = 0;
  bool loop = false;
  std::string pakEntryPath;
  float pos[3] = {0.0f, 0.0f, 0.0f};
  float forward[3] = {0.0f, 0.0f, -1.0f};
  float up[3] = {0.0f, 1.0f, 0.0f};
  float volume = 1.0f;
  float minDist = 2.0f;
  float maxDist = 45.0f;
};

void SoundSystemReset();
bool SoundInspectOggFromPak(const char* virtualPath, OggVorbisHeaderInfo& outInfo);
int32_t SoundQueuePlay2D(const char* pakEntryPath, float volume, bool loop);
int32_t SoundQueuePlay3D(const char* pakEntryPath, float x, float y, float z, float volume, bool loop, float minDist, float maxDist);
int32_t SoundQueuePlayMusic(const char* pakEntryPath, float volume, bool loop);
void SoundQueueStopMusic();
void SoundQueueStopChannel(int32_t channelId);
void SoundSetListener(float px, float py, float pz, float fx, float fy, float fz, float ux, float uy, float uz);
void SoundSetVolumes(float masterVol, float sfxVol, float musicVol);

uint32_t SoundGetCommandCount();
const QueuedSoundCommand* SoundGetCommand(uint32_t index);
void SoundClearCommands();

float SoundGetMasterVolume();
float SoundGetSfxVolume();
float SoundGetMusicVolume();
uint32_t SoundGetActiveVoiceCount();
const char* SoundGetActiveMusicPath();

// Etapa 6: MS-ADPCM (0x0002) & IMA-ADPCM (0x0011) WAV decoder ported from CrySoundSystem CADPCMDecoder
bool SoundDecodeWavAdpcmBytes(const uint8_t* data, size_t len);
bool SoundDecodeWavAdpcmFromPak(const char* virtualPath);
bool SoundDecodeFsbSubsoundBytes(const uint8_t* data, size_t len, int32_t subsoundIndex);
const uint8_t* SoundGetDecodedWavPtr();
uint32_t SoundGetDecodedWavSize();

} // namespace aion_wasm
