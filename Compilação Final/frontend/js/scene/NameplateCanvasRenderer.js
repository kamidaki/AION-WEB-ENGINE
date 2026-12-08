// frontend/js/scene/NameplateCanvasRenderer.js
// Crisp HiDPI 3D Billboard Nameplate Renderer matching Aion Classic 5.0 native typography
// (Aion0006/Aion0013/Aion0014 parity): preserves full Unicode/Portuguese accents, crisp outline + shadow,
// authentic faction/NPC/hostile/self palette, <Title> subtitle, and quest/teleporter emblems.

const PALETTES = {
  self: { name: '#84FF46', title: '#8CE8FF' },
  friendlyPc: { name: '#8CE8FF', title: '#D4F2FF' },
  enemyPc: { name: '#FF5448', title: '#FFB0A8' },
  friendlyNpc: { name: '#66F4C6', title: '#A6F7DC' },
  neutralNpc: { name: '#FFE168', title: '#FFF2B2' },
  hostileNpc: { name: '#FF6A4E', title: '#FFB8A8' }
};

/**
 * Renders an authentic Aion Classic nameplate to an RGBA8 descriptor ready for GPU upload.
 * Falls back cleanly to null in headless Node environments (caller falls back to CryFont WASM).
 */
export function renderAionNameplateRgba({
  name = '',
  title = '',
  category = 'friendlyNpc',
  isTarget = false,
  questMarker = '',
  isTeleporter = false,
  fontFamily = '"AIONAtreia", "Segoe UI", "Inter", sans-serif'
} = {}) {
  const cleanName = String(name || '').trim();
  if (!cleanName || typeof document === 'undefined' || typeof document.createElement !== 'function') return null;

  const cleanTitle = String(title || '').trim();
  const formattedTitle = cleanTitle
    ? (/^<.*>$/.test(cleanTitle) ? cleanTitle : `<${cleanTitle}>`)
    : '';
  const pal = PALETTES[category] || PALETTES.friendlyNpc;

  // High-DPI 2x backing canvas for crisp antialiased glyphs at any camera distance
  const namePx = 28;
  const titlePx = 22;
  const padX = 24;
  const padY = 10;
  const lineGap = 4;
  const questBandH = questMarker ? 34 : 0;

  const measureCv = document.createElement('canvas');
  const mctx = measureCv.getContext?.('2d');
  if (!mctx) return null;

  const nameFont = `600 ${namePx}px ${fontFamily}`;
  const titleFont = `500 ${titlePx}px ${fontFamily}`;
  const displayName = cleanName;
  const targetOrbPad = isTarget ? 44 : 0;

  mctx.font = nameFont;
  const nameW = Math.ceil(mctx.measureText(displayName).width) + targetOrbPad + (isTeleporter ? 26 : 0);
  let titleW = 0;
  if (formattedTitle) {
    mctx.font = titleFont;
    titleW = Math.ceil(mctx.measureText(formattedTitle).width);
  }

  const contentW = Math.max(nameW, titleW, 48);
  const width = Math.min(1024, Math.max(64, (contentW + padX * 2 + 3) & ~3));
  const textH = namePx + (formattedTitle ? (titlePx + lineGap) : 0);
  const height = Math.min(256, Math.max(40, (questBandH + textH + padY * 2 + 3) & ~3));

  const cv = document.createElement('canvas');
  cv.width = width;
  cv.height = height;
  const ctx = cv.getContext?.('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, width, height);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  const cx = width * 0.5;

  // Optional golden CryEngine quest/mission emblem floating above NPC title
  if (questMarker) {
    const qy = padY + 14;
    ctx.save();
    ctx.translate(cx, qy);
    ctx.fillStyle = questMarker === 'mission' ? '#FFD54F' : (questMarker === 'reward' ? '#FFE066' : '#5FD3FF');
    ctx.strokeStyle = '#181006';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, -12);
    ctx.lineTo(10, 0);
    ctx.lineTo(0, 12);
    ctx.lineTo(-10, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#1A1104';
    ctx.font = `700 16px ${fontFamily}`;
    ctx.fillText(questMarker === 'reward' ? '?' : '!', 0, 1);
    ctx.restore();
  }

  const drawOutlinedText = (text, x, y, font, fillColor, strokeW) => {
    ctx.font = font;
    // Soft dark drop shadow matching CryEngine HUD text legibility
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.92)';
    ctx.shadowBlur = 4;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 2;
    ctx.strokeStyle = 'rgba(4, 8, 14, 0.96)';
    ctx.lineWidth = strokeW;
    ctx.strokeText(text, x, y);
    ctx.restore();
    ctx.fillStyle = fillColor;
    ctx.fillText(text, x, y);
  };

  let curY = padY + questBandH;
  if (formattedTitle) {
    curY += titlePx * 0.5;
    drawOutlinedText(formattedTitle, cx, curY, titleFont, pal.title, 4.2);
    curY += titlePx * 0.5 + lineGap;
  }
  curY += namePx * 0.5;
  drawOutlinedText(displayName, cx, curY, nameFont, pal.name, 4.8);

  // Authentic Aion Classic 5.0 glowing crimson flanking target spheres (AAion0032..AAion0035)
  if (isTarget) {
    ctx.font = nameFont;
    const rawW = ctx.measureText(displayName).width;
    const orbOffset = rawW * 0.5 + 16;
    const drawOrb = (ox, oy) => {
      const grad = ctx.createRadialGradient(ox - 2, oy - 2, 1, ox, oy, 8);
      grad.addColorStop(0, '#ffecec');
      grad.addColorStop(0.35, '#ff4842');
      grad.addColorStop(0.8, '#b81612');
      grad.addColorStop(1, 'rgba(184, 22, 18, 0)');
      ctx.save();
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(ox, oy, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };
    drawOrb(cx - orbOffset, curY);
    drawOrb(cx + orbOffset, curY);
  }

  const imgData = ctx.getImageData(0, 0, width, height);
  return {
    width,
    height,
    rgbaData: new Uint8Array(imgData.data.buffer, imgData.data.byteOffset, imgData.data.byteLength),
    clamp: true,
    noMips: false,
    hasTitle: Boolean(formattedTitle),
    hasQuest: Boolean(questMarker)
  };
}
