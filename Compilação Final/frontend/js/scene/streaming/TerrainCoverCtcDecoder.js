// frontend/js/scene/streaming/TerrainCoverCtcDecoder.js
// Native CryEngine terrain/cover.ctc high-resolution sector texture decoder (verified via Cry3DEngine.dll)
// and per-surface terrain detail LUT + bilinear RGBA resampler + subdivided depth-aware water mesh builder.

/**
 * Decodes a single BC1/DXT1 4x4 block (8 bytes) into RGBA8 pixels inside dst at (dstX, dstY).
 * Used as fallback when a GPU backend lacks native BC1/S3TC compressed texture support.
 */
function decodeDxt1Block(src, off, dst, dstW, dstX, dstY) {
  const c0 = src[off] | (src[off + 1] << 8);
  const c1 = src[off + 2] | (src[off + 3] << 8);
  const r0 = ((c0 >> 11) & 31) * 255 / 31;
  const g0 = ((c0 >> 5) & 63) * 255 / 63;
  const b0 = (c0 & 31) * 255 / 31;
  const r1 = ((c1 >> 11) & 31) * 255 / 31;
  const g1 = ((c1 >> 5) & 63) * 255 / 63;
  const b1 = (c1 & 31) * 255 / 31;

  const palR = [r0, r1, c0 > c1 ? (2 * r0 + r1) / 3 : (r0 + r1) * 0.5, c0 > c1 ? (r0 + 2 * r1) / 3 : 0];
  const palG = [g0, g1, c0 > c1 ? (2 * g0 + g1) / 3 : (g0 + g1) * 0.5, c0 > c1 ? (g0 + 2 * g1) / 3 : 0];
  const palB = [b0, b1, c0 > c1 ? (2 * b0 + b1) / 3 : (b0 + b1) * 0.5, c0 > c1 ? (b0 + 2 * b1) / 3 : 0];

  const bits = (src[off + 4] | (src[off + 5] << 8) | (src[off + 6] << 16) | (src[off + 7] << 24)) >>> 0;
  for (let py = 0; py < 4; py++) {
    const rowOff = ((dstY + py) * dstW + dstX) * 4;
    for (let px = 0; px < 4; px++) {
      const code = (bits >>> ((py * 4 + px) * 2)) & 3;
      const di = rowOff + px * 4;
      dst[di] = palR[code] | 0;
      dst[di + 1] = palG[code] | 0;
      dst[di + 2] = palB[code] | 0;
      dst[di + 3] = 255;
    }
  }
}

export function decodeDxt1ToRgba(dxt1Bytes, width, height) {
  const bw = Math.max(1, width >> 2);
  const bh = Math.max(1, height >> 2);
  const rgba = new Uint8Array(width * height * 4);
  let off = 0;
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      decodeDxt1Block(dxt1Bytes, off, rgba, width, bx * 4, by * 4);
      off += 8;
    }
  }
  return rgba;
}

/**
 * Parses CryEngine terrain/cover.ctc binary header & sector layout.
 * Verified via Cry3DEngine.dll MakeSectorTextureDDS (0x1800f6390):
 *  - [0..3]: uint32 sectorTexSize (64 -> 64x64 DXT1 per terrain sector)
 *  - Sector (sx, sy) is indexed at sx * sectorsPerSide + sy (X-major)
 *  - Each sector stores full DXT1 mip chain (64->32->16->8->4->2->1 = 2744 bytes).
 */
export function parseTerrainCoverCtc(rawBytes, mapWorldSize = 3072) {
  if (!(rawBytes instanceof Uint8Array) || rawBytes.byteLength < 2052) return null;
  const dv = new DataView(rawBytes.buffer, rawBytes.byteOffset, rawBytes.byteLength);
  const sectorTexSize = dv.getUint32(0, true);
  if (sectorTexSize < 16 || sectorTexSize > 512 || (sectorTexSize & (sectorTexSize - 1)) !== 0) {
    return null;
  }
  // Compute expected DXT1 mip chain byte length per sector
  let expectedStride = 0;
  let dim = sectorTexSize;
  while (dim >= 1) {
    const bw = Math.max(1, Math.ceil(dim / 4));
    const bh = Math.max(1, Math.ceil(dim / 4));
    expectedStride += bw * bh * 8;
    if (dim === 1) break;
    dim >>= 1;
  }
  const payloadBytes = rawBytes.byteLength - 4;
  if (payloadBytes < expectedStride) return null;
  const totalSectors = Math.floor(payloadBytes / expectedStride);
  const sectorsPerSide = Math.round(Math.sqrt(totalSectors));
  if (sectorsPerSide < 1 || sectorsPerSide * sectorsPerSide * expectedStride !== payloadBytes) {
    return null;
  }
  return {
    bytes: rawBytes,
    sectorTexSize,
    sectorStride: expectedStride,
    sectorsPerSide,
    sectorMeters: mapWorldSize / sectorsPerSide,
    mapWorldSize
  };
}

/**
 * Extracts a stitched BC1 (and optional RGBA8 fallback) cover texture descriptor
 * for a 128x128m (or chunkSize) world terrain chunk covering [minCryX..minCryX+chunkSize], [minCryY..minCryY+chunkSize].
 */
export function extractChunkCoverTextureFromCtc(ctc, minCryX, minCryY, chunkSize = 128, includeRgbaFallback = false) {
  if (!ctc || !ctc.bytes) return null;
  const { bytes, sectorTexSize, sectorStride, sectorsPerSide, sectorMeters } = ctc;
  const secSpan = Math.max(1, Math.round(chunkSize / sectorMeters));
  const sx0 = Math.round(minCryX / sectorMeters);
  const sy0 = Math.round(minCryY / sectorMeters);
  if (sx0 < 0 || sy0 < 0 || sx0 + secSpan > sectorsPerSide || sy0 + secSpan > sectorsPerSide) {
    return null;
  }

  // Build stitched mip 0..mipN directly from CTC sector DXT1 blocks (no re-compression loss!)
  const outDim = sectorTexSize * secSpan;
  const mipLevels = [];
  const mipBuffers = [];
  let totalBcBytes = 0;
  let secMipOff = 0;
  let curSecDim = sectorTexSize;
  let mipIdx = 0;

  while (curSecDim >= 4) {
    const curOutDim = curSecDim * secSpan;
    const secBlocks = curSecDim >> 2;
    const outBlocks = curOutDim >> 2;
    const rowBytesSec = secBlocks * 8;
    const rowBytesOut = outBlocks * 8;
    const mipBytes = new Uint8Array(outBlocks * outBlocks * 8);

    for (let dsx = 0; dsx < secSpan; dsx++) {
      for (let dsy = 0; dsy < secSpan; dsy++) {
        const secIdx = (sx0 + dsx) * sectorsPerSide + (sy0 + dsy);
        const srcBase = 4 + secIdx * sectorStride + secMipOff;
        // Identity inner orientation verified against cover_low_000.dds:
        // local X (u) = CryY (+dsy), local Y (v) = CryX (+dsx).
        for (let by = 0; by < secBlocks; by++) {
          const srcRow = srcBase + by * rowBytesSec;
          const dstRow = ((dsx * secBlocks + by) * outBlocks + (dsy * secBlocks)) * 8;
          mipBytes.set(bytes.subarray(srcRow, srcRow + rowBytesSec), dstRow);
        }
      }
    }

    mipLevels.push({
      face: 0,
      mip: mipIdx,
      width: curOutDim,
      height: curOutDim,
      offset: totalBcBytes,
      byteSize: mipBytes.byteLength,
      bytesPerRow: rowBytesOut,
      rgbaOffset: 0,
      rgbaByteSize: 0
    });
    mipBuffers.push(mipBytes);
    totalBcBytes += mipBytes.byteLength;
    secMipOff += secBlocks * secBlocks * 8;
    curSecDim >>= 1;
    mipIdx++;
  }

  const bcAllData = new Uint8Array(totalBcBytes);
  let cursor = 0;
  for (const mb of mipBuffers) {
    bcAllData.set(mb, cursor);
    cursor += mb.byteLength;
  }

  const desc = {
    name: `ctc_${sx0}_${sy0}_${outDim}`,
    width: outDim,
    height: outDim,
    bcFormat: 2, // BC1 / DXT1
    bcBytesPerRow: (outDim >> 2) * 8,
    bcData: mipBuffers[0],
    bcAllData,
    mipCount: mipLevels.length,
    validMipCount: mipLevels.length,
    isCubemap: false,
    faceCount: 1,
    levels: mipLevels,
    clamp: true
  };

  if (includeRgbaFallback) {
    desc.rgbaData = decodeDxt1ToRgba(mipBuffers[0], outDim, outDim);
  }
  return desc;
}

/**
 * High-quality bilinear RGBA resampler (eliminates nearest-neighbor stair-stepping on terrain detail textures).
 */
export function resampleRgbaBilinear(rgba, srcW, srcH, dstW, dstH) {
  if (srcW === dstW && srcH === dstH && rgba.byteLength === dstW * dstH * 4) return rgba;
  const out = new Uint8Array(dstW * dstH * 4);
  const scaleX = srcW / dstW;
  const scaleY = srcH / dstH;
  for (let y = 0; y < dstH; y++) {
    const sy = (y + 0.5) * scaleY - 0.5;
    const y0 = Math.max(0, Math.min(srcH - 1, Math.floor(sy)));
    const y1 = Math.max(0, Math.min(srcH - 1, y0 + 1));
    const fy = Math.max(0, Math.min(1, sy - y0));
    const iy = 1 - fy;
    for (let x = 0; x < dstW; x++) {
      const sx = (x + 0.5) * scaleX - 0.5;
      const x0 = Math.max(0, Math.min(srcW - 1, Math.floor(sx)));
      const x1 = Math.max(0, Math.min(srcW - 1, x0 + 1));
      const fx = Math.max(0, Math.min(1, sx - x0));
      const ix = 1 - fx;

      const i00 = (y0 * srcW + x0) * 4;
      const i10 = (y0 * srcW + x1) * 4;
      const i01 = (y1 * srcW + x0) * 4;
      const i11 = (y1 * srcW + x1) * 4;
      const di = (y * dstW + x) * 4;

      const w00 = ix * iy;
      const w10 = fx * iy;
      const w01 = ix * fy;
      const w11 = fx * fy;

      out[di] = Math.round(rgba[i00] * w00 + rgba[i10] * w10 + rgba[i01] * w01 + rgba[i11] * w11);
      out[di + 1] = Math.round(rgba[i00 + 1] * w00 + rgba[i10 + 1] * w10 + rgba[i01 + 1] * w01 + rgba[i11 + 1] * w11);
      out[di + 2] = Math.round(rgba[i00 + 2] * w00 + rgba[i10 + 2] * w10 + rgba[i01 + 2] * w01 + rgba[i11 + 2] * w11);
      out[di + 3] = Math.round(rgba[i00 + 3] * w00 + rgba[i10 + 3] * w10 + rgba[i01 + 3] * w01 + rgba[i11 + 3] * w11);
    }
  }
  return out;
}

/**
 * Normalizes CryEngine terrain detail texture around luminance mean 128 while preserving authentic
 * subtle chromatic variation (42% chroma retention) so grass, moss, rock & sand stay rich and crisp.
 */
export function normalizeTerrainDetailRgba(rgba, pixelCount, chromaKeep = 0.42) {
  let sum = 0;
  for (let i = 0; i < pixelCount; i++) {
    const o = i * 4;
    sum += rgba[o] * 0.299 + rgba[o + 1] * 0.587 + rgba[o + 2] * 0.114;
  }
  const mean = Math.max(8, sum / Math.max(1, pixelCount));
  const k = 128.0 / mean;
  const out = new Uint8Array(pixelCount * 4);
  const cKeep = Math.max(0, Math.min(1, Number(chromaKeep) || 0));
  for (let i = 0; i < pixelCount; i++) {
    const o = i * 4;
    const r = rgba[o] * k;
    const g = rgba[o + 1] * k;
    const b = rgba[o + 2] * k;
    const l = r * 0.299 + g * 0.587 + b * 0.114;
    out[o] = Math.max(0, Math.min(255, Math.round(l + (r - l) * cKeep)));
    out[o + 1] = Math.max(0, Math.min(255, Math.round(l + (g - l) * cKeep)));
    out[o + 2] = Math.max(0, Math.min(255, Math.round(l + (b - l) * cKeep)));
    out[o + 3] = 255;
  }
  return out;
}

/**
 * Packs per-layer (detailScaleX, detailScaleY, projAxis, contrast) into a 64x1 RGBA8 LUT texture.
 * R = clamp(scaleX / 0.5, 0, 1), G = clamp(scaleY / 0.5, 0, 1), B = projAxis (0=Z,1=X,2=Y), A = contrast.
 */
export function buildTerrainSurfaceLutRgba(layerSpecs = []) {
  const rgba = new Uint8Array(64 * 4);
  for (let i = 0; i < 64; i++) {
    const sp = layerSpecs[i] || null;
    const sx = Math.max(0.005, Math.min(0.5, Number(sp?.detailScaleX) || 0.15));
    const sy = Math.max(0.005, Math.min(0.5, Number(sp?.detailScaleY) || sx));
    const axis = Math.max(0, Math.min(2, Math.round(Number(sp?.projAxis) || 0)));
    const contrast = axis > 0 ? 228 : 204;
    const o = i * 4;
    rgba[o] = Math.max(1, Math.min(255, Math.round((sx / 0.5) * 255)));
    rgba[o + 1] = Math.max(1, Math.min(255, Math.round((sy / 0.5) * 255)));
    rgba[o + 2] = axis;
    rgba[o + 3] = contrast;
  }
  return rgba;
}

/**
 * Builds a subdivided 48-byte-stride water plane mesh whose vertex alpha encodes true water depth
 * (clamp((waterLevel - terrainHeight) / 4.5, 0, 1)) for smooth transparent shorelines & Beer-Lambert depth.
 */
export function buildDepthAwareWaterMesh(waterLevel, mapWorldSize, sampleHeightFn = null, gridSteps = 64) {
  const steps = Math.max(8, Math.min(128, gridSteps | 0));
  const vertsPerSide = steps + 1;
  const vCount = vertsPerSide * vertsPerSide;
  const packed = new Uint8Array(vCount * 48);
  const dv = new DataView(packed.buffer);
  const tileUvScale = mapWorldSize / 48.0;

  for (let iz = 0; iz < vertsPerSide; iz++) {
    const fz = iz / steps;
    const wz = -fz * mapWorldSize;
    for (let ix = 0; ix < vertsPerSide; ix++) {
      const fx = ix / steps;
      const wx = fx * mapWorldSize;
      const vi = iz * vertsPerSide + ix;
      const off = vi * 48;
      dv.setFloat32(off + 0, wx, true);
      dv.setFloat32(off + 4, waterLevel, true);
      dv.setFloat32(off + 8, wz, true);
      dv.setFloat32(off + 12, 0.0, true);
      dv.setFloat32(off + 16, 1.0, true);
      dv.setFloat32(off + 20, 0.0, true);
      dv.setFloat32(off + 24, fx * tileUvScale, true);
      dv.setFloat32(off + 28, fz * tileUvScale, true);
      dv.setInt16(off + 32, 32767, true);
      dv.setInt16(off + 34, 0, true);
      dv.setInt16(off + 36, 0, true);
      dv.setInt16(off + 38, 32767, true);

      let depthNorm = 0.72;
      if (typeof sampleHeightFn === 'function') {
        const th = sampleHeightFn(wx, wz);
        if (Number.isFinite(th)) {
          depthNorm = Math.max(0.0, Math.min(1.0, (waterLevel - th) / 4.5));
        }
      }
      packed[off + 40] = 255;
      packed[off + 41] = 255;
      packed[off + 42] = 255;
      packed[off + 43] = Math.round(depthNorm * 255);
    }
  }

  const indices = new Uint32Array(steps * steps * 6);
  let idx = 0;
  for (let iz = 0; iz < steps; iz++) {
    for (let ix = 0; ix < steps; ix++) {
      const a = iz * vertsPerSide + ix;
      const b = a + 1;
      const c = a + vertsPerSide;
      const d = c + 1;
      indices[idx++] = a;
      indices[idx++] = b;
      indices[idx++] = c;
      indices[idx++] = b;
      indices[idx++] = d;
      indices[idx++] = c;
    }
  }

  return {
    vertexCount: vCount,
    indexCount: indices.length,
    vertexStride: 48,
    vertices48: packed,
    indices
  };
}
