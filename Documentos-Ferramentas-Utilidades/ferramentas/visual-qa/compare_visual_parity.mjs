// Documentos-Ferramentas-Utilidades/ferramentas/visual-qa/compare_visual_parity.mjs
// Objective visual comparison tool for AION WEB ENGINE vs native Aion Classic 5.0 screenshots.
// Computes Global SSIM, Pixel MAE/Diff%, RGB/Luminance Color Delta, Sharpness Ratio, and 6-Region HUD Parity.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const HUD_REGIONS = [
  { name: 'top_center_target',     x0: 0.34, y0: 0.00, x1: 0.66, y1: 0.14 },
  { name: 'top_right_radar',       x0: 0.80, y0: 0.00, x1: 1.00, y1: 0.32 },
  { name: 'bottom_left_chat',      x0: 0.00, y0: 0.68, x1: 0.28, y1: 0.99 },
  { name: 'bottom_center_hud',     x0: 0.28, y0: 0.80, x1: 0.76, y1: 1.00 },
  { name: 'bottom_right_startbar', x0: 0.78, y0: 0.88, x1: 1.00, y1: 1.00 },
  { name: 'center_3d_viewport',    x0: 0.22, y0: 0.16, x1: 0.78, y1: 0.78 }
];

function computeRegionStats(rgbaA, rgbaB, w, h, x0, y0, x1, y1) {
  const rx0 = Math.max(0, Math.floor(x0 * w));
  const ry0 = Math.max(0, Math.floor(y0 * h));
  const rx1 = Math.min(w, Math.ceil(x1 * w));
  const ry1 = Math.min(h, Math.ceil(y1 * h));
  let n = 0;
  let sumA = 0, sumB = 0;
  let sumR_A = 0, sumG_A = 0, sumB_A = 0;
  let sumR_B = 0, sumG_B = 0, sumB_B = 0;
  let absRgbDiff = 0;
  let diffPixels = 0;

  for (let y = ry0; y < ry1; y++) {
    for (let x = rx0; x < rx1; x++) {
      const i = (y * w + x) * 4;
      const rA = rgbaA[i], gA = rgbaA[i + 1], bA = rgbaA[i + 2];
      const rB = rgbaB[i], gB = rgbaB[i + 1], bB = rgbaB[i + 2];
      const lA = 0.299 * rA + 0.587 * gA + 0.114 * bA;
      const lB = 0.299 * rB + 0.587 * gB + 0.114 * bB;
      sumA += lA; sumB += lB;
      sumR_A += rA; sumG_A += gA; sumB_A += bA;
      sumR_B += rB; sumG_B += gB; sumB_B += bB;
      const pxDiff = (Math.abs(rA - rB) + Math.abs(gA - gB) + Math.abs(bA - bB)) / 3;
      absRgbDiff += pxDiff;
      if (pxDiff > 24) diffPixels++;
      n++;
    }
  }
  if (n === 0) return { ssim: 1, mae: 0, diffPct: 0, lumaDelta: 0, colorDeltaRgb: [0, 0, 0] };

  const meanA = sumA / n;
  const meanB = sumB / n;
  let varA = 0, varB = 0, covAB = 0;
  let lapA = 0, lapB = 0, lapN = 0;

  for (let y = ry0; y < ry1; y++) {
    for (let x = rx0; x < rx1; x++) {
      const i = (y * w + x) * 4;
      const lA = 0.299 * rgbaA[i] + 0.587 * rgbaA[i + 1] + 0.114 * rgbaA[i + 2];
      const lB = 0.299 * rgbaB[i] + 0.587 * rgbaB[i + 1] + 0.114 * rgbaB[i + 2];
      const dA = lA - meanA;
      const dB = lB - meanB;
      varA += dA * dA;
      varB += dB * dB;
      covAB += dA * dB;
      if (x > rx0 && x + 1 < rx1 && y > ry0 && y + 1 < ry1) {
        const luma = (buf, px, py) => {
          const idx = (py * w + px) * 4;
          return 0.299 * buf[idx] + 0.587 * buf[idx + 1] + 0.114 * buf[idx + 2];
        };
        const edgeA = Math.abs(4 * lA - luma(rgbaA, x - 1, y) - luma(rgbaA, x + 1, y) - luma(rgbaA, x, y - 1) - luma(rgbaA, x, y + 1));
        const edgeB = Math.abs(4 * lB - luma(rgbaB, x - 1, y) - luma(rgbaB, x + 1, y) - luma(rgbaB, x, y - 1) - luma(rgbaB, x, y + 1));
        lapA += edgeA;
        lapB += edgeB;
        lapN++;
      }
    }
  }
  varA /= n;
  varB /= n;
  covAB /= n;

  const C1 = (0.01 * 255) ** 2;
  const C2 = (0.03 * 255) ** 2;
  const ssim = ((2 * meanA * meanB + C1) * (2 * covAB + C2))
    / ((meanA * meanA + meanB * meanB + C1) * (varA + varB + C2));

  const sharpA = lapN > 0 ? lapA / lapN : 0;
  const sharpB = lapN > 0 ? lapB / lapN : 0;

  return {
    ssim: Number(Math.max(-1, Math.min(1, ssim)).toFixed(4)),
    mae: Number((absRgbDiff / n).toFixed(2)),
    diffPct: Number(((diffPixels / n) * 100).toFixed(2)),
    lumaMeanRef: Number(meanA.toFixed(1)),
    lumaMeanCand: Number(meanB.toFixed(1)),
    lumaDelta: Number((meanB - meanA).toFixed(1)),
    colorDeltaRgb: [
      Number(((sumR_B - sumR_A) / n).toFixed(1)),
      Number(((sumG_B - sumG_A) / n).toFixed(1)),
      Number(((sumB_B - sumB_A) / n).toFixed(1))
    ],
    sharpnessRef: Number(sharpA.toFixed(2)),
    sharpnessCand: Number(sharpB.toFixed(2)),
    sharpnessRatio: sharpA > 0.1 ? Number((sharpB / sharpA).toFixed(3)) : 1.0
  };
}

export function computeImageMetrics(rgbaRef, rgbaCand, width, height) {
  const global = computeRegionStats(rgbaRef, rgbaCand, width, height, 0, 0, 1, 1);
  const regions = {};
  for (const reg of HUD_REGIONS) {
    regions[reg.name] = computeRegionStats(rgbaRef, rgbaCand, width, height, reg.x0, reg.y0, reg.x1, reg.y1);
  }
  return { width, height, global, regions };
}

export function decodeImageToRgbaWindows(imagePath, targetW = 480, targetH = 270) {
  const abs = path.resolve(imagePath);
  if (!fs.existsSync(abs)) throw new Error(`Image not found: ${abs}`);
  const psScript = [
    'Add-Type -AssemblyName System.Drawing;',
    `$src = [System.Drawing.Image]::FromFile('${abs.replace(/'/g, "''")}');`,
    `$bmp = New-Object System.Drawing.Bitmap(${targetW}, ${targetH}, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb);`,
    '$g = [System.Drawing.Graphics]::FromImage($bmp);',
    '$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic;',
    `$g.DrawImage($src, 0, 0, ${targetW}, ${targetH});`,
    '$g.Dispose(); $src.Dispose();',
    `$rect = New-Object System.Drawing.Rectangle(0, 0, ${targetW}, ${targetH});`,
    '$bd = $bmp.LockBits($rect, [System.Drawing.Imaging.ImageLockMode]::ReadOnly, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb);',
    `$len = ${targetW * targetH * 4};`,
    '$bytes = New-Object byte[] $len;',
    '[System.Runtime.InteropServices.Marshal]::Copy($bd.Scan0, $bytes, 0, $len);',
    '$bmp.UnlockBits($bd); $bmp.Dispose();',
    '[Console]::OpenStandardOutput().Write($bytes, 0, $len);'
  ].join(' ');
  const bgra = execFileSync('powershell.exe', ['-NoProfile', '-Command', psScript], { maxBuffer: targetW * targetH * 4 + 4096 });
  const rgba = new Uint8Array(targetW * targetH * 4);
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i + 0] = bgra[i + 2];
    rgba[i + 1] = bgra[i + 1];
    rgba[i + 2] = bgra[i + 0];
    rgba[i + 3] = bgra[i + 3];
  }
  return rgba;
}

export function compareImageFiles(refPath, candPath, { width = 480, height = 270 } = {}) {
  const rgbaRef = decodeImageToRgbaWindows(refPath, width, height);
  const rgbaCand = decodeImageToRgbaWindows(candPath, width, height);
  return {
    refFile: path.basename(refPath),
    candFile: path.basename(candPath),
    ...computeImageMetrics(rgbaRef, rgbaCand, width, height)
  };
}

// CLI entrypoint
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const [refArg, candArg, wArg, hArg] = process.argv.slice(2);
  if (!refArg || !candArg) {
    console.error('Usage: node compare_visual_parity.mjs <ref_image> <candidate_image> [width=480] [height=270]');
    process.exit(1);
  }
  const report = compareImageFiles(refArg, candArg, {
    width: Number(wArg) || 480,
    height: Number(hArg) || 270
  });
  console.log(JSON.stringify(report, null, 2));
}
