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

namespace {

static std::vector<uint8_t> g_decodedWavPcm;

static uint16_t ReadLE16(const uint8_t* p) {
  return static_cast<uint16_t>(p[0]) | (static_cast<uint16_t>(p[1]) << 8);
}

static int16_t ReadLES16(const uint8_t* p) {
  return static_cast<int16_t>(ReadLE16(p));
}

static void WriteLE16(std::vector<uint8_t>& out, uint16_t v) {
  out.push_back(static_cast<uint8_t>(v & 0xFF));
  out.push_back(static_cast<uint8_t>((v >> 8) & 0xFF));
}

static void WriteLE32(std::vector<uint8_t>& out, uint32_t v) {
  out.push_back(static_cast<uint8_t>(v & 0xFF));
  out.push_back(static_cast<uint8_t>((v >> 8) & 0xFF));
  out.push_back(static_cast<uint8_t>((v >> 16) & 0xFF));
  out.push_back(static_cast<uint8_t>((v >> 24) & 0xFF));
}

static int16_t ClampS16(int32_t v) {
  if (v > 32767) return 32767;
  if (v < -32768) return -32768;
  return static_cast<int16_t>(v);
}

// Direct port of CrySoundSystem CADPCMDecoder::AdpcmDecode + AdpcmBlockExpandI (MS-ADPCM)
static const int32_t kMsAdpcmStepAdapt[16] = {
  230, 230, 230, 230, 307, 409, 512, 614,
  768, 614, 512, 409, 307, 230, 230, 230
};

static const int16_t kDefaultMsCoefs[7][2] = {
  { 256, 0 }, { 512, -256 }, { 0, 0 }, { 192, 64 },
  { 240, 0 }, { 460, -208 }, { 392, -232 }
};

struct MsAdpcmChannelState {
  int32_t step = 16;
  int16_t coef0 = 256;
  int16_t coef1 = 0;
  int32_t sample1 = 0;
  int32_t sample2 = 0;
};

static int16_t MsAdpcmDecodeNibble(uint8_t nibble, MsAdpcmChannelState& st) {
  const int32_t predictor = ((st.sample1 * st.coef0) + (st.sample2 * st.coef1)) >> 8;
  int32_t delta = static_cast<int32_t>(nibble);
  if (delta & 8) delta -= 16;
  const int32_t sample = ClampS16(predictor + delta * st.step);
  st.sample2 = st.sample1;
  st.sample1 = sample;
  int32_t nextStep = (kMsAdpcmStepAdapt[nibble & 0x0F] * st.step) >> 8;
  st.step = (nextStep < 16) ? 16 : nextStep;
  return static_cast<int16_t>(sample);
}

// IMA-ADPCM step index / step tables (FormatTag = 0x0011)
static const int32_t kImaIndexTab[16] = {
  -1, -1, -1, -1, 2, 4, 6, 8,
  -1, -1, -1, -1, 2, 4, 6, 8
};

static const int32_t kImaStepTab[89] = {
  7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31,
  34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143,
  157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658,
  724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024,
  3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899,
  15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767
};

static int16_t ImaDecodeNibble(uint8_t nibble, int32_t& predictor, int32_t& index) {
  const int32_t step = kImaStepTab[std::max(0, std::min(88, index))];
  int32_t diff = step >> 3;
  if (nibble & 1) diff += step >> 2;
  if (nibble & 2) diff += step >> 1;
  if (nibble & 4) diff += step;
  if (nibble & 8) diff = -diff;
  predictor = ClampS16(predictor + diff);
  index = std::max(0, std::min(88, index + kImaIndexTab[nibble & 0x0F]));
  return static_cast<int16_t>(predictor);
}

static void BuildPcm16Wav(uint16_t channels, uint32_t sampleRate, const std::vector<int16_t>& pcm, std::vector<uint8_t>& outWav) {
  outWav.clear();
  const uint32_t dataBytes = static_cast<uint32_t>(pcm.size() * 2);
  outWav.reserve(44 + dataBytes);
  const uint16_t blockAlign = static_cast<uint16_t>(channels * 2);
  const uint32_t byteRate = sampleRate * blockAlign;

  outWav.insert(outWav.end(), { 'R', 'I', 'F', 'F' });
  WriteLE32(outWav, 36u + dataBytes);
  outWav.insert(outWav.end(), { 'W', 'A', 'V', 'E', 'f', 'm', 't', ' ' });
  WriteLE32(outWav, 16u);
  WriteLE16(outWav, 1u); // PCM
  WriteLE16(outWav, channels);
  WriteLE32(outWav, sampleRate);
  WriteLE32(outWav, byteRate);
  WriteLE16(outWav, blockAlign);
  WriteLE16(outWav, 16u);
  outWav.insert(outWav.end(), { 'd', 'a', 't', 'a' });
  WriteLE32(outWav, dataBytes);
  const size_t hdr = outWav.size();
  outWav.resize(hdr + dataBytes);
  if (dataBytes > 0) {
    std::memcpy(outWav.data() + hdr, pcm.data(), dataBytes);
  }
}

} // namespace

bool SoundDecodeWavAdpcmBytes(const uint8_t* data, size_t len) {
  g_decodedWavPcm.clear();
  if (!data || len < 44) return false;
  if (std::memcmp(data, "RIFF", 4) != 0 || std::memcmp(data + 8, "WAVE", 4) != 0) {
    return false;
  }

  size_t pos = 12;
  uint16_t fmtTag = 0;
  uint16_t channels = 0;
  uint32_t sampleRate = 0;
  uint16_t blockAlign = 0;
  uint16_t samplesPerBlock = 0;
  std::vector<int16_t> coefs;
  const uint8_t* audioData = nullptr;
  size_t audioSize = 0;

  while (pos + 8 <= len) {
    const uint8_t* cid = data + pos;
    const uint32_t csize = ReadLE32(data + pos + 4);
    pos += 8;
    const size_t avail = std::min<size_t>(csize, len - pos);
    if (std::memcmp(cid, "fmt ", 4) == 0 && avail >= 16) {
      fmtTag = ReadLE16(data + pos);
      channels = ReadLE16(data + pos + 2);
      sampleRate = ReadLE32(data + pos + 4);
      blockAlign = ReadLE16(data + pos + 12);
      if (avail >= 20) samplesPerBlock = ReadLE16(data + pos + 18);
      if (fmtTag == 0x0002 && avail >= 22) {
        const uint16_t nCoef = std::min<uint16_t>(32, ReadLE16(data + pos + 20));
        if (avail >= 22u + static_cast<size_t>(nCoef) * 4u) {
          coefs.resize(static_cast<size_t>(nCoef) * 2u);
          for (uint16_t i = 0; i < nCoef; ++i) {
            coefs[i * 2] = ReadLES16(data + pos + 22 + i * 4);
            coefs[i * 2 + 1] = ReadLES16(data + pos + 22 + i * 4 + 2);
          }
        }
      }
    } else if (std::memcmp(cid, "data", 4) == 0) {
      audioData = data + pos;
      audioSize = avail;
      break;
    }
    pos += static_cast<size_t>(csize) + (csize & 1u);
  }

  if (!audioData || audioSize == 0 || channels == 0 || channels > 2 || sampleRate == 0) {
    return false;
  }

  if (fmtTag == 0x0001) { // Already uncompressed PCM
    g_decodedWavPcm.assign(data, data + len);
    return true;
  }

  std::vector<int16_t> pcm;
  if (fmtTag == 0x0002) { // Microsoft ADPCM (CrySoundSystem CADPCMDecoder)
    if (coefs.empty()) {
      coefs.resize(14);
      for (int i = 0; i < 7; ++i) {
        coefs[i * 2] = kDefaultMsCoefs[i][0];
        coefs[i * 2 + 1] = kDefaultMsCoefs[i][1];
      }
    }
    const size_t nCoefPairs = coefs.size() / 2;
    const size_t blk = (blockAlign >= channels * 7) ? blockAlign : audioSize;
    for (size_t off = 0; off < audioSize; off += blk) {
      const size_t rem = std::min(blk, audioSize - off);
      const size_t hdrLen = static_cast<size_t>(channels) * 7u;
      if (rem < hdrLen) break;
      const uint8_t* p = audioData + off;
      MsAdpcmChannelState st[2];
      for (uint16_t ch = 0; ch < channels; ++ch) {
        const size_t ci = std::min<size_t>(p[ch], nCoefPairs - 1);
        st[ch].coef0 = coefs[ci * 2];
        st[ch].coef1 = coefs[ci * 2 + 1];
      }
      p += channels;
      for (uint16_t ch = 0; ch < channels; ++ch) {
        st[ch].step = ReadLES16(p);
        p += 2;
      }
      for (uint16_t ch = 0; ch < channels; ++ch) {
        st[ch].sample1 = ReadLES16(p);
        p += 2;
      }
      for (uint16_t ch = 0; ch < channels; ++ch) {
        st[ch].sample2 = ReadLES16(p);
        p += 2;
      }
      for (uint16_t ch = 0; ch < channels; ++ch) pcm.push_back(static_cast<int16_t>(st[ch].sample2));
      for (uint16_t ch = 0; ch < channels; ++ch) pcm.push_back(static_cast<int16_t>(st[ch].sample1));

      const size_t nibbleBytes = rem - hdrLen;
      const uint32_t maxNibbles = (samplesPerBlock > 2)
        ? (samplesPerBlock - 2) * channels
        : static_cast<uint32_t>(nibbleBytes * 2);
      uint32_t emitted = 0;
      for (size_t bi = 0; bi < nibbleBytes && emitted < maxNibbles; ++bi) {
        const uint8_t byteVal = p[bi];
        const uint16_t chHi = (channels == 2) ? 0 : 0;
        pcm.push_back(MsAdpcmDecodeNibble(static_cast<uint8_t>((byteVal >> 4) & 0x0F), st[chHi]));
        ++emitted;
        if (emitted >= maxNibbles) break;
        const uint16_t chLo = (channels == 2) ? 1 : 0;
        pcm.push_back(MsAdpcmDecodeNibble(static_cast<uint8_t>(byteVal & 0x0F), st[chLo]));
        ++emitted;
      }
    }
  } else if (fmtTag == 0x0011) { // IMA ADPCM
    const size_t blk = (blockAlign >= channels * 4) ? blockAlign : audioSize;
    for (size_t off = 0; off < audioSize; off += blk) {
      const size_t rem = std::min(blk, audioSize - off);
      const size_t hdrLen = static_cast<size_t>(channels) * 4u;
      if (rem < hdrLen) break;
      const uint8_t* p = audioData + off;
      int32_t pred[2] = {0, 0};
      int32_t idx[2] = {0, 0};
      for (uint16_t ch = 0; ch < channels; ++ch) {
        pred[ch] = ReadLES16(p + ch * 4);
        idx[ch] = p[ch * 4 + 2];
        pcm.push_back(static_cast<int16_t>(pred[ch]));
      }
      p += hdrLen;
      const size_t payload = rem - hdrLen;
      if (channels == 1) {
        for (size_t bi = 0; bi < payload; ++bi) {
          const uint8_t b = p[bi];
          pcm.push_back(ImaDecodeNibble(b & 0x0F, pred[0], idx[0]));
          pcm.push_back(ImaDecodeNibble((b >> 4) & 0x0F, pred[0], idx[0]));
        }
      } else {
        // Stereo IMA-ADPCM interleaves 4 bytes Left (8 samples), 4 bytes Right (8 samples)
        for (size_t bi = 0; bi + 8 <= payload; bi += 8) {
          int16_t lOut[8], rOut[8];
          for (int k = 0; k < 4; ++k) {
            lOut[k * 2] = ImaDecodeNibble(p[bi + k] & 0x0F, pred[0], idx[0]);
            lOut[k * 2 + 1] = ImaDecodeNibble((p[bi + k] >> 4) & 0x0F, pred[0], idx[0]);
            rOut[k * 2] = ImaDecodeNibble(p[bi + 4 + k] & 0x0F, pred[1], idx[1]);
            rOut[k * 2 + 1] = ImaDecodeNibble((p[bi + 4 + k] >> 4) & 0x0F, pred[1], idx[1]);
          }
          for (int s = 0; s < 8; ++s) {
            pcm.push_back(lOut[s]);
            pcm.push_back(rOut[s]);
          }
        }
      }
    }
  } else {
    return false;
  }

  if (pcm.empty()) return false;
  BuildPcm16Wav(channels, sampleRate, pcm, g_decodedWavPcm);
  return true;
}

bool SoundDecodeWavAdpcmFromPak(const char* virtualPath) {
  if (!virtualPath || !*virtualPath) return false;
  std::vector<uint8_t> bytes;
  if (!GetWebCrySystem()->GetWebPak()->ReadEntryBytes(virtualPath, bytes) || bytes.empty()) {
    return false;
  }
  return SoundDecodeWavAdpcmBytes(bytes.data(), bytes.size());
}

const uint8_t* SoundGetDecodedWavPtr() {
  return g_decodedWavPcm.empty() ? nullptr : g_decodedWavPcm.data();
}

uint32_t SoundGetDecodedWavSize() {
  return static_cast<uint32_t>(g_decodedWavPcm.size());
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
