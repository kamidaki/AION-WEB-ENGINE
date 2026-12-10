// frontend/js/audio/FmodFsbDecoder.js
// Real FMOD SoundBank (FSB3, FSB4, FSB5) header parser, subsound selector, and PCM/IMA-ADPCM decoder.
// Converts PCM8/16/24/32, PCMFLOAT, and FMOD 36-byte interleaved IMA-ADPCM into RIFF PCM16 WAV buffers
// for Web Audio decodeAudioData(), and returns raw frame slices for browser-decodable MPEG/Ogg streams.

const IMA_INDEX_TAB = new Int8Array([-1, -1, -1, -1, 2, 4, 6, 8, -1, -1, -1, -1, 2, 4, 6, 8]);
const IMA_STEP_TAB = new Int16Array([
  7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31,
  34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143,
  157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658,
  724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024,
  3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899,
  15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767
]);

const FSB5_FREQ_TAB = [0, 8000, 11000, 11025, 16000, 22050, 24000, 32000, 44100, 48000, 96000];
const FSB5_CH_TAB = [1, 2, 6, 8];
const FSB5_CODEC_NAMES = {
  1: 'pcm8', 2: 'pcm16', 3: 'pcm24', 4: 'pcm32', 5: 'pcmfloat',
  7: 'imaadpcm', 10: 'xma', 11: 'mpeg', 15: 'vorbis'
};

// FMOD_MODE bits for FSB3/FSB4 headers
const FSOUND_8BITS = 0x00000008;
const FSOUND_16BITS = 0x00000010;
const FSOUND_STEREO = 0x00000040;
const FSOUND_UNSIGNED = 0x00000080;
const FSOUND_SIGNED = 0x00000100;
const FSOUND_MPEG = 0x00000200;
const FSOUND_IMAADPCM = 0x00400000;
const FSOUND_XMA = 0x01000000;
const FSOUND_GCADPCM = 0x02000000;
const FSOUND_IMAADPCMSTEREO = 0x20000000;

function readCString(bytes, offset, maxLen) {
  let end = offset;
  const limit = Math.min(bytes.length, offset + maxLen);
  while (end < limit && bytes[end] !== 0) end++;
  let out = '';
  for (let i = offset; i < end; i++) out += String.fromCharCode(bytes[i]);
  return out.trim();
}

function clampS16(v) {
  return v > 32767 ? 32767 : (v < -32768 ? -32768 : v | 0);
}

export function buildPcm16Wav(channels, sampleRate, samplesInt16) {
  const ch = Math.max(1, Math.min(8, Math.trunc(Number(channels) || 1)));
  const srRaw = Number(sampleRate);
  const sr = Math.max(4000, Math.min(192000, Number.isFinite(srRaw) ? Math.trunc(srRaw) : 44100));
  const dataBytes = samplesInt16.length * 2;
  const buf = new ArrayBuffer(44 + dataBytes);
  const dv = new DataView(buf);
  const u8 = new Uint8Array(buf);
  u8.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  dv.setUint32(4, 36 + dataBytes, true);
  u8.set([0x57, 0x41, 0x56, 0x45, 0x66, 0x6D, 0x74, 0x20], 8); // WAVEfmt
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true); // PCM
  dv.setUint16(22, ch, true);
  dv.setUint32(24, sr, true);
  dv.setUint32(28, sr * ch * 2, true);
  dv.setUint16(32, ch * 2, true);
  dv.setUint16(34, 16, true);
  u8.set([0x64, 0x61, 0x74, 0x61], 36); // data
  dv.setUint32(40, dataBytes, true);
  for (let i = 0; i < samplesInt16.length; i++) {
    dv.setInt16(44 + i * 2, samplesInt16[i], true);
  }
  return u8;
}

function decodeFmodImaAdpcm(raw, channels, expectedSamplesPerCh = 0) {
  const ch = Math.max(1, Math.min(8, channels | 0));
  const blockBytes = ch * 36;
  const fullBlocks = Math.floor(raw.byteLength / blockBytes);
  if (fullBlocks <= 0) return new Int16Array(0);
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const outSamplesPerCh = expectedSamplesPerCh > 0
    ? Math.min(expectedSamplesPerCh, fullBlocks * 65)
    : fullBlocks * 65;
  const out = new Int16Array(outSamplesPerCh * ch);
  const pred = new Int32Array(ch);
  const stepIdx = new Int32Array(ch);
  let frameCursor = 0;

  for (let b = 0; b < fullBlocks && frameCursor < outSamplesPerCh; b++) {
    const base = b * blockBytes;
    for (let c = 0; c < ch; c++) {
      pred[c] = dv.getInt16(base + c * 4, true);
      stepIdx[c] = Math.max(0, Math.min(88, raw[base + c * 4 + 2]));
      out[frameCursor * ch + c] = pred[c];
    }
    frameCursor++;
    const payloadBase = base + ch * 4;
    // Stereo FMOD IMA-ADPCM uses 4 bytes/ch (8 groups); multichannel uses 2 bytes/ch (16 groups)
    const bytesPerGrp = ch === 2 ? 4 : 2;
    const groups = 32 / bytesPerGrp;
    const samplesPerGrp = bytesPerGrp * 2;
    const chOut = new Int16Array(ch * samplesPerGrp);
    for (let grp = 0; grp < groups && frameCursor < outSamplesPerCh; grp++) {
      for (let c = 0; c < ch; c++) {
        const bo = payloadBase + (grp * ch + c) * bytesPerGrp;
        for (let bi = 0; bi < bytesPerGrp; bi++) {
          const bv = raw[bo + bi];
          for (let np = 0; np < 2; np++) {
            const nibble = np === 0 ? (bv & 0x0F) : ((bv >> 4) & 0x0F);
            const step = IMA_STEP_TAB[stepIdx[c]];
            let diff = step >> 3;
            if (nibble & 1) diff += step >> 2;
            if (nibble & 2) diff += step >> 1;
            if (nibble & 4) diff += step;
            if (nibble & 8) diff = -diff;
            pred[c] = clampS16(pred[c] + diff);
            stepIdx[c] = Math.max(0, Math.min(88, stepIdx[c] + IMA_INDEX_TAB[nibble]));
            chOut[c * samplesPerGrp + bi * 2 + np] = pred[c];
          }
        }
      }
      for (let s = 0; s < samplesPerGrp && frameCursor < outSamplesPerCh; s++, frameCursor++) {
        for (let c = 0; c < ch; c++) out[frameCursor * ch + c] = chOut[c * samplesPerGrp + s];
      }
    }
  }
  return out;
}

export function isFmodFsbBytes(bytes) {
  return Boolean(
    bytes && bytes.byteLength >= 24
    && bytes[0] === 0x46 && bytes[1] === 0x53 && bytes[2] === 0x42
    && (bytes[3] === 0x33 || bytes[3] === 0x34 || bytes[3] === 0x35)
  );
}

export function splitFsbSubsoundSelector(pakEntryPath) {
  const raw = String(pakEntryPath || '');
  const hashIdx = raw.indexOf('#');
  if (hashIdx < 0) return { bankPath: raw, selector: 0 };
  const bankPath = raw.slice(0, hashIdx);
  const frag = raw.slice(hashIdx + 1).trim();
  if (/^\d+$/.test(frag)) return { bankPath, selector: Number(frag) };
  return { bankPath, selector: frag || 0 };
}

export function parseFmodFsbHeader(rawBytes) {
  const bytes = rawBytes instanceof Uint8Array
    ? rawBytes
    : (rawBytes instanceof ArrayBuffer ? new Uint8Array(rawBytes) : null);
  if (!isFmodFsbBytes(bytes)) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  const subsounds = [];

  if (magic === 'FSB3' || magic === 'FSB4') {
    const hdrSize = magic === 'FSB4' ? 48 : 24;
    if (bytes.byteLength < hdrSize) return null;
    const numSamples = dv.getUint32(4, true);
    const shdrSize = dv.getUint32(8, true);
    const dataSize = dv.getUint32(12, true);
    const version = dv.getUint32(16, true);
    const globalFlags = dv.getUint32(20, true);
    if ((globalFlags & 0x7C) !== 0) return null; // encrypted / big-endian / planar / padded MPEG unsupported
    const basicHeaders = (globalFlags & 0x02) !== 0;
    const dataBase = hdrSize + shdrSize;
    if (numSamples === 0 || numSamples > 4096 || dataBase > bytes.byteLength) return null;
    const dataEnd = Math.min(bytes.byteLength, dataBase + dataSize);
    let cursor = hdrSize;
    let dataCursor = dataBase;
    let baseCodec = 'pcm16', baseSr = 44100, baseCh = 1, baseUnsigned = true;
    for (let i = 0; i < numSamples; i++) {
      let name = `sub_${i}`, lengthSamples = 0, lengthCompressed = 0;
      let codec = baseCodec, sampleRate = baseSr, numCh = baseCh, pcm8Unsigned = baseUnsigned;
      if (i > 0 && basicHeaders) {
        if (cursor + 8 > dataBase) return null;
        lengthSamples = dv.getUint32(cursor, true);
        lengthCompressed = dv.getUint32(cursor + 4, true);
        cursor += 8;
      } else {
        if (cursor + 64 > dataBase) return null;
        const entrySize = dv.getUint16(cursor, true);
        if (entrySize < 64 || cursor + entrySize > dataBase) return null;
        name = readCString(bytes, cursor + 2, 30) || name;
        lengthSamples = dv.getUint32(cursor + 32, true);
        lengthCompressed = dv.getUint32(cursor + 36, true);
        const mode = dv.getUint32(cursor + 48, true);
        const rawSr = dv.getInt32(cursor + 52, true);
        sampleRate = rawSr > 0 ? rawSr : 44100;
        numCh = dv.getUint16(cursor + 62, true) || ((mode & FSOUND_STEREO) ? 2 : 1);
        if ((mode & (FSOUND_XMA | FSOUND_GCADPCM)) !== 0) codec = 'unsupported';
        else if ((mode & FSOUND_IMAADPCM) && (mode & FSOUND_IMAADPCMSTEREO) && numCh > 2) codec = 'unsupported';
        else if (mode & FSOUND_MPEG) codec = 'mpeg';
        else if (mode & FSOUND_IMAADPCM) codec = 'imaadpcm';
        else if (mode & FSOUND_8BITS) codec = 'pcm8';
        else codec = 'pcm16';
        pcm8Unsigned = (mode & FSOUND_UNSIGNED) !== 0 || (mode & FSOUND_SIGNED) === 0;
        if (i === 0) { baseCodec = codec; baseSr = sampleRate; baseCh = numCh; baseUnsigned = pcm8Unsigned; }
        cursor += entrySize;
      }
      const clampedEnd = Math.min(dataEnd, dataCursor + lengthCompressed);
      subsounds.push({
        index: i, name, codec, sampleRate, channels: Math.max(1, numCh), pcm8Unsigned,
        samples: lengthSamples, dataOffset: dataCursor, dataLength: Math.max(0, clampedEnd - dataCursor)
      });
      dataCursor = clampedEnd;
    }
    return { magic, version, numSamples: subsounds.length, dataSize, subsounds };
  }

  // FSB5 (60-byte header)
  if (bytes.byteLength < 60) return null;
  const version = dv.getUint32(4, true);
  if (version > 1) return null;
  const numSamples = dv.getUint32(8, true);
  const shdrSize = dv.getUint32(12, true);
  const nameSize = dv.getUint32(16, true);
  const dataSize = dv.getUint32(20, true);
  const modeId = dv.getUint32(24, true);
  const hdrSize = version === 0 ? 64 : 60;
  if (bytes.byteLength < hdrSize) return null;
  const nameBase = hdrSize + shdrSize;
  const dataBase = nameBase + nameSize;
  if (numSamples === 0 || numSamples > 4096 || dataBase > bytes.byteLength) return null;
  const codec = FSB5_CODEC_NAMES[modeId] || `unknown_${modeId}`;
  let cursor = hdrSize;
  for (let i = 0; i < numSamples && cursor + 8 <= nameBase; i++) {
    const lo = dv.getUint32(cursor, true);
    const hi = dv.getUint32(cursor + 4, true);
    cursor += 8;
    const hasMeta = (lo & 1) !== 0;
    const freqIdx = (lo >>> 1) & 0x0F;
    let sampleRate = FSB5_FREQ_TAB[freqIdx] || 44100;
    let channels = FSB5_CH_TAB[(lo >>> 5) & 0x03] || 1;
    const relOffUnits = ((lo >>> 7) | ((hi & 0x03) << 25)) >>> 0;
    const samples = (hi >>> 2) & 0x3FFFFFFF;
    let metaContinue = hasMeta;
    let metaBroken = false;
    while (metaContinue && cursor + 4 <= nameBase) {
      const mh = dv.getUint32(cursor, true);
      cursor += 4;
      metaContinue = (mh & 1) !== 0;
      const chunkLen = (mh >>> 1) & 0x00FFFFFF;
      const chunkType = (mh >>> 25) & 0x7F;
      if (cursor + chunkLen > nameBase) { metaBroken = true; break; }
      if (chunkType === 1 && chunkLen >= 1) channels = bytes[cursor] || channels;
      else if (chunkType === 2 && chunkLen >= 4) sampleRate = dv.getUint32(cursor, true) || sampleRate;
      cursor += chunkLen;
    }
    if (metaContinue || metaBroken) return null;
    let name = `sub_${i}`;
    if (nameSize >= (i + 1) * 4 && nameBase + (i + 1) * 4 <= bytes.byteLength) {
      const nRel = dv.getUint32(nameBase + i * 4, true);
      if (nRel < nameSize) name = readCString(bytes, nameBase + nRel, nameSize - nRel) || name;
    }
    subsounds.push({
      index: i, name, codec, sampleRate, channels, samples,
      dataOffset: dataBase + relOffUnits * 32, dataLength: 0
    });
  }
  if (subsounds.length !== numSamples) return null;
  const dataEnd = Math.min(bytes.byteLength, dataBase + dataSize);
  for (let i = 0; i < subsounds.length; i++) {
    const nextOff = (i + 1 < subsounds.length) ? subsounds[i + 1].dataOffset : dataEnd;
    subsounds[i].dataLength = Math.max(0, Math.min(dataEnd, nextOff) - subsounds[i].dataOffset);
  }
  return { magic, version, numSamples: subsounds.length, dataSize, subsounds };
}

export function decodeFmodFsbSubsound(rawBytes, selector = 0) {
  const bytes = rawBytes instanceof Uint8Array
    ? rawBytes
    : (rawBytes instanceof ArrayBuffer ? new Uint8Array(rawBytes) : null);
  const bank = parseFmodFsbHeader(bytes);
  if (!bank || bank.subsounds.length === 0) return null;
  let sub = null;
  if (typeof selector === 'string') {
    const want = selector.toLowerCase();
    sub = bank.subsounds.find((s) => s.name.toLowerCase() === want) || bank.subsounds[0];
  } else {
    const n = Number(selector);
    const idx = Number.isFinite(n) ? Math.max(0, Math.min(bank.subsounds.length - 1, Math.trunc(n))) : 0;
    sub = bank.subsounds[idx];
  }
  if (!sub || sub.channels < 1 || sub.channels > 8 || sub.dataLength <= 0 || sub.dataOffset + sub.dataLength > bytes.byteLength) return null;
  const payload = bytes.subarray(sub.dataOffset, sub.dataOffset + sub.dataLength);
  const dv = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  let outBytes = null;
  let container = 'wav';

  const capSamples = sub.samples > 0 ? sub.samples * sub.channels : Infinity;
  const trimFrames = (rawCnt) => {
    const c = Math.min(rawCnt, capSamples);
    return c - (c % sub.channels);
  };
  if (sub.codec === 'pcm8') {
    const count = trimFrames(payload.byteLength);
    if (count <= 0) return null;
    const pcm = new Int16Array(count);
    const unsigned = sub.pcm8Unsigned !== false;
    for (let i = 0; i < count; i++) pcm[i] = (unsigned ? (payload[i] - 128) : ((payload[i] << 24) >> 24)) * 256;
    outBytes = buildPcm16Wav(sub.channels, sub.sampleRate, pcm);
  } else if (sub.codec === 'pcm16') {
    const count = trimFrames(Math.floor(payload.byteLength / 2));
    if (count <= 0) return null;
    const pcm = new Int16Array(count);
    for (let i = 0; i < count; i++) pcm[i] = dv.getInt16(i * 2, true);
    outBytes = buildPcm16Wav(sub.channels, sub.sampleRate, pcm);
  } else if (sub.codec === 'pcm24') {
    const count = trimFrames(Math.floor(payload.byteLength / 3));
    if (count <= 0) return null;
    const pcm = new Int16Array(count);
    for (let i = 0; i < count; i++) pcm[i] = dv.getInt16(i * 3 + 1, true);
    outBytes = buildPcm16Wav(sub.channels, sub.sampleRate, pcm);
  } else if (sub.codec === 'pcm32') {
    const count = trimFrames(Math.floor(payload.byteLength / 4));
    if (count <= 0) return null;
    const pcm = new Int16Array(count);
    for (let i = 0; i < count; i++) pcm[i] = Math.trunc(dv.getInt32(i * 4, true) / 65536);
    outBytes = buildPcm16Wav(sub.channels, sub.sampleRate, pcm);
  } else if (sub.codec === 'pcmfloat') {
    const count = trimFrames(Math.floor(payload.byteLength / 4));
    if (count <= 0) return null;
    const pcm = new Int16Array(count);
    for (let i = 0; i < count; i++) {
      const rawF = dv.getFloat32(i * 4, true);
      const f = Number.isFinite(rawF) ? Math.max(-1.0, Math.min(1.0, rawF)) : 0.0;
      pcm[i] = clampS16(Math.round(f * 32767));
    }
    outBytes = buildPcm16Wav(sub.channels, sub.sampleRate, pcm);
  } else if (sub.codec === 'imaadpcm') {
    const pcm = decodeFmodImaAdpcm(payload, sub.channels, sub.samples);
    if (pcm.length === 0) return null;
    outBytes = buildPcm16Wav(sub.channels, sub.sampleRate, pcm);
  } else if (sub.codec === 'mpeg') {
    outBytes = payload.slice();
    container = 'mpeg';
  } else if (sub.codec === 'vorbis') {
    // Only pass raw Vorbis directly when framed in OggS container
    if (payload.byteLength >= 4 && payload[0] === 0x4F && payload[1] === 0x67 && payload[2] === 0x67 && payload[3] === 0x53) {
      outBytes = payload.slice();
      container = 'ogg';
    } else {
      return null;
    }
  } else {
    return null;
  }

  return { bank, subsound: sub, container, bytes: outBytes };
}
