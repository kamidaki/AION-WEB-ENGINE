// engine-wasm/src/CrySoundAion.cpp
// Web Audio PAL sound manager & OggS Vorbis container parser backing CrySoundSystem.

#include "CrySoundAion.h"
#include "WebSystemPal.h"

#include <algorithm>
#include <cmath>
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

static std::vector<uint8_t> g_decodedWavPcm;

static bool OverlapsDecodedBuffer(const uint8_t* data, size_t len) {
  if (!data || len == 0 || g_decodedWavPcm.capacity() == 0) return false;
  const uintptr_t s = reinterpret_cast<uintptr_t>(data);
  const uintptr_t e = s + len;
  const uintptr_t bs = reinterpret_cast<uintptr_t>(g_decodedWavPcm.data());
  const uintptr_t be = bs + g_decodedWavPcm.capacity();
  return (e < s) || (s < be && e > bs);
}

void SoundSystemReset() {
  g_cmdQueue.clear();
  std::vector<uint8_t>().swap(g_decodedWavPcm);
  g_nextChannelId = 1;
  g_activeVoices = 0;
  g_activeMusic.clear();
}

namespace {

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
  const int64_t predictor = (static_cast<int64_t>(st.sample1) * st.coef0 + static_cast<int64_t>(st.sample2) * st.coef1) / 256;
  int64_t delta = static_cast<int64_t>(nibble & 0x0Fu);
  if (delta & 8) delta -= 16;
  const int64_t rawSample = predictor + delta * static_cast<int64_t>(st.step);
  const int32_t sample = ClampS16(rawSample > 32767 ? 32767 : (rawSample < -32768 ? -32768 : static_cast<int32_t>(rawSample)));
  st.sample2 = st.sample1;
  st.sample1 = sample;
  const int64_t nextStep = (static_cast<int64_t>(kMsAdpcmStepAdapt[nibble & 0x0Fu]) * static_cast<int64_t>(st.step)) / 256;
  st.step = static_cast<int32_t>(nextStep < 16 ? 16 : (nextStep > 32767 ? 32767 : nextStep));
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

static bool BuildPcm16Wav(uint16_t channels, uint32_t sampleRate, const std::vector<int16_t>& pcm, std::vector<uint8_t>& outWav) {
  outWav.clear();
  if (channels == 0 || channels > 8 || sampleRate == 0 || pcm.size() > 0x3FFFFFD0u) return false;
  const uint32_t clampedSr = std::max<uint32_t>(4000u, std::min<uint32_t>(192000u, sampleRate));
  const uint32_t dataBytes = static_cast<uint32_t>(pcm.size() * 2u);
  outWav.reserve(44 + dataBytes);
  const uint16_t blockAlign = static_cast<uint16_t>(channels * 2u);
  const uint32_t byteRate = clampedSr * blockAlign;

  outWav.insert(outWav.end(), { 'R', 'I', 'F', 'F' });
  WriteLE32(outWav, 36u + dataBytes);
  outWav.insert(outWav.end(), { 'W', 'A', 'V', 'E', 'f', 'm', 't', ' ' });
  WriteLE32(outWav, 16u);
  WriteLE16(outWav, 1u); // PCM
  WriteLE16(outWav, channels);
  WriteLE32(outWav, clampedSr);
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
  return true;
}

} // namespace

bool SoundDecodeWavAdpcmBytes(const uint8_t* data, size_t len) {
  if (!data || len < 44 || OverlapsDecodedBuffer(data, len)) return false;
  g_decodedWavPcm.clear();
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

  while (len - pos >= 8) {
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
    const uint64_t nextPos = static_cast<uint64_t>(pos) + static_cast<uint64_t>(csize) + static_cast<uint64_t>(csize & 1u);
    if (nextPos > static_cast<uint64_t>(len) || nextPos < static_cast<uint64_t>(pos)) break;
    pos = static_cast<size_t>(nextPos);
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
        const int32_t rawStep = ReadLES16(p);
        st[ch].step = std::max<int32_t>(16, std::min<int32_t>(32767, rawStep));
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
      const uint64_t maxNibbles = (samplesPerBlock > 2)
        ? static_cast<uint64_t>(samplesPerBlock - 2) * static_cast<uint64_t>(channels)
        : static_cast<uint64_t>(nibbleBytes) * 2ull;
      uint64_t emitted = 0;
      for (size_t bi = 0; bi < nibbleBytes && emitted < maxNibbles; ++bi) {
        const uint8_t byteVal = p[bi];
        pcm.push_back(MsAdpcmDecodeNibble(static_cast<uint8_t>((byteVal >> 4) & 0x0F), st[0]));
        ++emitted;
        if (emitted >= maxNibbles) break;
        const uint16_t chLo = (channels == 2) ? 1 : 0;
        pcm.push_back(MsAdpcmDecodeNibble(static_cast<uint8_t>(byteVal & 0x0F), st[chLo]));
        ++emitted;
      }
      if (blk > audioSize - off) break;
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
      if (blk > audioSize - off) break;
    }
  } else {
    return false;
  }

  if (pcm.empty()) return false;
  return BuildPcm16Wav(channels, sampleRate, pcm, g_decodedWavPcm);
}

bool SoundDecodeFsbSubsoundBytes(const uint8_t* data, size_t len, int32_t subsoundIndex) {
  if (!data || len < 24 || OverlapsDecodedBuffer(data, len)) return false;
  g_decodedWavPcm.clear();
  if (data[0] != 'F' || data[1] != 'S' || data[2] != 'B') return false;
  const char verChar = static_cast<char>(data[3]);
  if (verChar != '3' && verChar != '4' && verChar != '5') return false;
  const uint64_t totalLen = static_cast<uint64_t>(len);
  uint32_t sampleRate = 44100;
  uint16_t channels = 1;
  uint32_t codecKind = 0; // 1=pcm8, 2=pcm16, 3=pcm24, 4=pcm32, 5=float, 7=ima, 11=mpeg, 15=vorbis
  bool pcm8Unsigned = true;
  uint64_t subOff = 0, subLen = 0;
  uint32_t expectedSamples = 0;
  bool foundWant = false;

  if (verChar == '3' || verChar == '4') {
    const uint64_t hdrSize = (verChar == '4') ? 48ull : 24ull;
    if (totalLen < hdrSize) return false;
    const uint32_t numSamples = ReadLE32(data + 4);
    const uint32_t shdrSize = ReadLE32(data + 8);
    const uint32_t dataSize = ReadLE32(data + 12);
    const uint32_t globalFlags = ReadLE32(data + 20);
    // Reject encrypted, big-endian PCM, non-interleaved, or padded-MPEG banks we do not strip
    if ((globalFlags & 0x7Cu) != 0u) return false;
    const bool basicHeaders = (globalFlags & 0x02u) != 0u;
    const uint64_t dataBase = hdrSize + static_cast<uint64_t>(shdrSize);
    if (numSamples == 0 || numSamples > 4096 || dataBase > totalLen) return false;
    const uint64_t dataEnd = std::min<uint64_t>(totalLen, dataBase + static_cast<uint64_t>(dataSize));
    const uint32_t want = static_cast<uint32_t>(std::max<int32_t>(0, std::min<int32_t>(subsoundIndex, static_cast<int32_t>(numSamples) - 1)));
    uint64_t cur = hdrSize, dCur = dataBase;
    uint32_t baseMode = 0, baseSr = 44100u;
    uint16_t baseCh = 1u;
    for (uint32_t i = 0; i <= want; ++i) {
      uint32_t nSamp = 0, compLen = 0, mode = baseMode, srU = baseSr;
      uint16_t ch = baseCh;
      if (i > 0 && basicHeaders) {
        if (cur + 8ull > dataBase) return false;
        nSamp = ReadLE32(data + cur);
        compLen = ReadLE32(data + cur + 4);
        cur += 8ull;
      } else {
        if (cur + 64ull > dataBase) return false;
        const uint16_t entrySize = ReadLE16(data + cur);
        if (entrySize < 64u || cur + static_cast<uint64_t>(entrySize) > dataBase) return false;
        nSamp = ReadLE32(data + cur + 32);
        compLen = ReadLE32(data + cur + 36);
        mode = ReadLE32(data + cur + 48);
        const int32_t sr = ReadLEI32(data + cur + 52);
        srU = (sr > 0) ? static_cast<uint32_t>(sr) : 44100u;
        const uint16_t rawCh = ReadLE16(data + cur + 62);
        ch = (rawCh > 0) ? rawCh : ((mode & 0x40u) ? 2u : 1u);
        if (i == 0) { baseMode = mode; baseSr = srU; baseCh = ch; }
        cur += static_cast<uint64_t>(entrySize);
      }
      if (i == want) {
        if ((mode & 0x03000000u) != 0u) return false; // reject hardware XMA / GCADPCM
        if ((mode & 0x400000u) && (mode & 0x20000000u) && ch > 2u) return false; // reject multichannel stereo-pair IMA
        expectedSamples = nSamp;
        sampleRate = srU;
        channels = ch;
        codecKind = (mode & 0x200u) ? 11u : ((mode & 0x400000u) ? 7u : ((mode & 0x08u) ? 1u : 2u));
        pcm8Unsigned = (mode & 0x80u) != 0u || (mode & 0x100u) == 0u;
        subOff = dCur;
        subLen = (dCur <= dataEnd) ? std::min<uint64_t>(compLen, dataEnd - dCur) : 0ull;
        foundWant = true;
      }
      const uint64_t nextD = dCur + static_cast<uint64_t>(compLen);
      dCur = (nextD < dCur || nextD > dataEnd) ? dataEnd : nextD;
    }
  } else {
    static const uint32_t kFsb5Freq[11] = {0, 8000, 11000, 11025, 16000, 22050, 24000, 32000, 44100, 48000, 96000};
    static const uint16_t kFsb5Ch[4] = {1u, 2u, 6u, 8u};
    if (totalLen < 60ull) return false;
    const uint32_t version = ReadLE32(data + 4);
    if (version > 1u) return false;
    const uint32_t numSamples = ReadLE32(data + 8);
    const uint32_t shdrSize = ReadLE32(data + 12);
    const uint32_t nameSize = ReadLE32(data + 16);
    const uint32_t dataSize = ReadLE32(data + 20);
    codecKind = ReadLE32(data + 24);
    const uint64_t hdrSize = (version == 0u) ? 64ull : 60ull;
    if (totalLen < hdrSize) return false;
    const uint64_t nameBase = hdrSize + static_cast<uint64_t>(shdrSize);
    const uint64_t dataBase = nameBase + static_cast<uint64_t>(nameSize);
    if (numSamples == 0 || numSamples > 4096 || nameBase > totalLen || dataBase > totalLen) return false;
    const uint64_t dataEnd = std::min<uint64_t>(totalLen, dataBase + static_cast<uint64_t>(dataSize));
    const uint32_t want = static_cast<uint32_t>(std::max<int32_t>(0, std::min<int32_t>(subsoundIndex, static_cast<int32_t>(numSamples) - 1)));
    const bool needNext = (want + 1u) < numSamples;
    bool foundNext = !needNext;
    uint64_t cur = hdrSize;
    uint64_t wantOff = dataBase;
    uint64_t nextOff = dataEnd;
    for (uint32_t i = 0; i < numSamples && cur + 8ull <= nameBase; ++i) {
      const uint32_t lo = ReadLE32(data + cur);
      const uint32_t hi = ReadLE32(data + cur + 4);
      cur += 8ull;
      bool hasMeta = (lo & 1u) != 0u;
      const uint32_t fIdx = (lo >> 1) & 0x0Fu;
      uint32_t sr = (fIdx < 11u && kFsb5Freq[fIdx] > 0u) ? kFsb5Freq[fIdx] : 44100u;
      uint16_t ch = kFsb5Ch[(lo >> 5) & 0x03u];
      const uint64_t relUnits = static_cast<uint64_t>((lo >> 7) | ((hi & 0x03u) << 25));
      const uint64_t off = dataBase + relUnits * 32ull;
      const uint32_t nSamp = (hi >> 2) & 0x3FFFFFFFu;
      while (hasMeta && cur + 4ull <= nameBase) {
        const uint32_t mh = ReadLE32(data + cur);
        cur += 4ull;
        hasMeta = (mh & 1u) != 0u;
        const uint64_t cLen = static_cast<uint64_t>((mh >> 1) & 0x00FFFFFFu);
        const uint32_t cType = (mh >> 25) & 0x7Fu;
        if (cur + cLen > nameBase) return false;
        if (cType == 1u && cLen >= 1ull && data[cur] > 0u) ch = data[cur];
        else if (cType == 2u && cLen >= 4ull) { const uint32_t ov = ReadLE32(data + cur); if (ov > 0u) sr = ov; }
        cur += cLen;
      }
      if (hasMeta) return false;
      if (i == want) { wantOff = off; sampleRate = sr; channels = ch; expectedSamples = nSamp; foundWant = true; }
      else if (i == want + 1u) { nextOff = std::min<uint64_t>(dataEnd, off); foundNext = true; break; }
    }
    if (!foundNext) return false;
    subOff = wantOff;
    subLen = (foundWant && nextOff > wantOff && wantOff < dataEnd) ? (nextOff - wantOff) : 0ull;
  }

  if (!foundWant || subLen == 0ull || subOff > totalLen || subLen > totalLen - subOff || channels == 0u || channels > 8u) return false;
  const uint8_t* p = data + static_cast<size_t>(subOff);
  const size_t sLen = static_cast<size_t>(subLen);
  if (codecKind == 11u) { // MPEG (MP2/MP3); note FSB5 codec 10 is Xbox XMA (not browser-playable)
    g_decodedWavPcm.assign(p, p + sLen);
    return true;
  }
  if (codecKind == 15u) { // Vorbis passthrough only when wrapped in OggS framing
    if (sLen >= 4u && std::memcmp(p, "OggS", 4) == 0) {
      g_decodedWavPcm.assign(p, p + sLen);
      return true;
    }
    return false;
  }
  const uint64_t capSamples = (expectedSamples > 0u)
    ? static_cast<uint64_t>(expectedSamples) * static_cast<uint64_t>(channels)
    : UINT64_MAX;
  auto trimWholeFrames = [channels](uint64_t rawCnt, uint64_t cap) -> size_t {
    uint64_t cnt = std::min<uint64_t>(rawCnt, cap);
    cnt -= cnt % static_cast<uint64_t>(channels);
    return (cnt > 0ull && cnt <= 0x10000000ull) ? static_cast<size_t>(cnt) : 0u;
  };
  std::vector<int16_t> pcm;
  if (codecKind == 1u) {
    const size_t cnt = trimWholeFrames(sLen, capSamples);
    if (cnt == 0u) return false;
    pcm.resize(cnt);
    for (size_t i = 0; i < cnt; ++i) {
      const int32_t s8 = pcm8Unsigned ? (static_cast<int32_t>(p[i]) - 128) : static_cast<int32_t>(static_cast<int8_t>(p[i]));
      pcm[i] = static_cast<int16_t>(s8 * 256);
    }
  } else if (codecKind == 2u) {
    const size_t cnt = trimWholeFrames(sLen / 2u, capSamples);
    if (cnt == 0u) return false;
    pcm.resize(cnt);
    for (size_t i = 0; i < cnt; ++i) pcm[i] = ReadLES16(p + i * 2u);
  } else if (codecKind == 3u) {
    const size_t cnt = trimWholeFrames(sLen / 3u, capSamples);
    if (cnt == 0u) return false;
    pcm.resize(cnt);
    for (size_t i = 0; i < cnt; ++i) pcm[i] = ReadLES16(p + i * 3u + 1u);
  } else if (codecKind == 4u) {
    const size_t cnt = trimWholeFrames(sLen / 4u, capSamples);
    if (cnt == 0u) return false;
    pcm.resize(cnt);
    for (size_t i = 0; i < cnt; ++i) pcm[i] = static_cast<int16_t>(ReadLEI32(p + i * 4u) / 65536);
  } else if (codecKind == 5u) {
    const size_t cnt = trimWholeFrames(sLen / 4u, capSamples);
    if (cnt == 0u) return false;
    pcm.resize(cnt);
    for (size_t i = 0; i < cnt; ++i) {
      float f = 0.0f;
      std::memcpy(&f, p + i * 4u, 4);
      if (!std::isfinite(f)) f = 0.0f;
      f = std::max(-1.0f, std::min(1.0f, f));
      pcm[i] = ClampS16(static_cast<int32_t>(std::lround(f * 32767.0f)));
    }
  } else if (codecKind == 7u) {
    const size_t blk = static_cast<size_t>(channels) * 36u;
    const size_t nBlk = sLen / blk;
    if (nBlk == 0u) return false;
    const uint64_t totalBlkFrames = static_cast<uint64_t>(nBlk) * 65ull;
    const uint64_t maxFrames64 = (expectedSamples > 0u) ? std::min<uint64_t>(expectedSamples, totalBlkFrames) : totalBlkFrames;
    if (maxFrames64 * static_cast<uint64_t>(channels) > 0x10000000ull) return false;
    const size_t maxFrames = static_cast<size_t>(maxFrames64);
    pcm.reserve(maxFrames * channels);
    int32_t pred[8] = {}, idx[8] = {};
    size_t frames = 0;
    const size_t bytesPerGrp = (channels == 2u) ? 4u : 2u; // Stereo uses 4B/ch (XBOX/FMOD IMA); multichannel uses 2B/ch
    const size_t groups = 32u / bytesPerGrp;
    const size_t samplesPerGrp = bytesPerGrp * 2u;
    for (size_t b = 0; b < nBlk && frames < maxFrames; ++b) {
      const uint8_t* bp = p + b * blk;
      for (uint16_t c = 0; c < channels; ++c) {
        pred[c] = ReadLES16(bp + c * 4u);
        idx[c] = std::max<int32_t>(0, std::min<int32_t>(88, bp[c * 4u + 2u]));
        pcm.push_back(static_cast<int16_t>(pred[c]));
      }
      ++frames;
      const uint8_t* pay = bp + channels * 4u;
      for (size_t grp = 0; grp < groups && frames < maxFrames; ++grp) {
        int16_t chOut[8][8];
        for (uint16_t c = 0; c < channels; ++c) {
          const size_t baseOff = (grp * channels + c) * bytesPerGrp;
          for (size_t bi = 0; bi < bytesPerGrp; ++bi) {
            const uint8_t bv = pay[baseOff + bi];
            chOut[c][bi * 2u] = ImaDecodeNibble(bv & 0x0Fu, pred[c], idx[c]);
            chOut[c][bi * 2u + 1u] = ImaDecodeNibble((bv >> 4) & 0x0Fu, pred[c], idx[c]);
          }
        }
        for (size_t s = 0; s < samplesPerGrp && frames < maxFrames; ++s, ++frames) {
          for (uint16_t c = 0; c < channels; ++c) pcm.push_back(chOut[c][s]);
        }
      }
    }
  } else {
    return false;
  }
  if (pcm.empty()) return false;
  return BuildPcm16Wav(channels, sampleRate, pcm, g_decodedWavPcm);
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
