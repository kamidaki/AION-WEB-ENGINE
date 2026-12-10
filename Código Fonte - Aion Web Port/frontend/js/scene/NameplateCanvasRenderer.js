// frontend/js/scene/NameplateCanvasRenderer.js
// Crisp Aion Classic 5.0 overhead nameplate rasterizer (Aion0025/0026/0035/0036):
// - Players: title ABOVE name (no < >), Abyss rank + name (#8BF739 local, #8CE8FF ally, #FF524A enemy)
// - NPCs: name colored by CreatureType/rank/level-diff, <Title> BELOW name (with < >)
// - Functional city NPC service icons, quest markers (! / ?), rank ornaments, target flanking orbs & mini HP bar.

const CATEGORY_COLORS = {
  selfPc:      { name: '#8BF739', title: '#E6E6E6', stroke: 'rgba(0,0,0,0.94)' },
  friendlyNpc: { name: '#6CF2B8', title: '#DADADA', stroke: 'rgba(0,0,0,0.94)' },
  peaceNpc:    { name: '#9CE8A6', title: '#DADADA', stroke: 'rgba(0,0,0,0.94)' },
  serviceNpc:  { name: '#5FE6F0', title: '#E0E8EE', stroke: 'rgba(0,0,0,0.94)' },
  neutralNpc:  { name: '#FFE88A', title: '#E4D4B0', stroke: 'rgba(0,0,0,0.94)' },
  hostileNpc:  { name: '#FF5448', title: '#E89088', stroke: 'rgba(0,0,0,0.94)' },
  friendlyPc:  { name: '#8CE8FF', title: '#E6E6E6', stroke: 'rgba(0,0,0,0.94)' },
  enemyPc:     { name: '#FF524A', title: '#F29C96', stroke: 'rgba(0,0,0,0.94)' }
};

export function resolveLevelDiffColor(mobLevel, playerLevel, isAggressive = false) {
  const diff = (Number(mobLevel) || 1) - (Number(playerLevel) || 1);
  if (diff <= -10) return '#A0A8B0';
  if (diff <= -4) return '#78D6FF';
  if (diff <= -1) return '#9CF084';
  if (diff <= 1) return isAggressive ? '#FFE6D8' : '#FFF4C2';
  if (diff <= 3) return '#FFD257';
  if (diff <= 5) return '#FF8A38';
  if (diff <= 8) return '#FF4D45';
  return '#E42460';
}

export function classifyNpcServiceIcon(npcTpl, titleText = '', nameText = '') {
  const hay = `${npcTpl?.npcFunctionType || ''} ${npcTpl?.uiType || ''} ${npcTpl?.cursorType || ''} ${titleText} ${nameText}`.toLowerCase();
  if (/postbox|mailbox|correio|caixa de correio|shugo.*mail|express/.test(hay)) return 'mailbox';
  if (/teleport|flight|voo|teleporte|airship|gatekeeper/.test(hay)) return 'teleporter';
  if (/warehouse|account_?warehouse|legion_?warehouse|armaz[eé]m|ba[uú]|storage/.test(hay)) return 'warehouse';
  if (/broker|exchange|auction|leil[aã]o|corretor/.test(hay)) return 'broker';
  if (/stigma|estigma/.test(hay)) return 'stigma';
  if (/soul_?heal|healer|curandeir.*alma|soulbind/.test(hay)) return 'soulhealer';
  if (/bind|obelisk|kisk|ressurrei|v[ií]nculo/.test(hay)) return 'obelisk';
  if (/merchant|vendor|trade|shop|store|comerciante|mercador|vendedor|loja|grocery|weapon|armor|alchemy|potion/.test(hay)) return 'shop';
  return '';
}

export function resolveNpcNameplateMeta(ent, playerLevel = 1, wasmClient = null) {
  const npcTpl = (ent?.isNpc && ent?.templateId) ? (wasmClient?.lookupNpcById?.(ent.templateId) || null) : null;
  let titleText = String(ent?.title || '').trim();
  if ((!titleText || /^#\d+$/.test(titleText)) && Number(ent?.titleId) > 0) {
    titleText = wasmClient?.lookupStringById?.(Number(ent.titleId)) || '';
  }
  if ((!titleText || /^#\d+$/.test(titleText)) && Number(npcTpl?.titleDesc) > 0) {
    titleText = wasmClient?.lookupStringById?.(Number(npcTpl.titleDesc)) || '';
  }
  if ((!titleText || /^#\d+$/.test(titleText)) && npcTpl?.titleKey) {
    const s = wasmClient?.lookupString?.(npcTpl.titleKey) || '';
    if (s && s !== npcTpl.titleKey) titleText = s;
  }
  if (/^#\d+$/.test(titleText)) titleText = '';

  const ct = Number(ent?.creatureType);
  const rawRank = String(npcTpl?.rating || npcTpl?.uiType || ent?.rank || '').toLowerCase();
  const rank = /legend|boss|overlord/.test(rawRank) ? 'legend' : (/hero|commander/.test(rawRank) ? 'hero' : (/elite/.test(rawRank) ? 'elite' : 'normal'));
  if (!ent?.isNpc) {
    const isHostile = Boolean(ent?.isHostile || ent?.isEnemy);
    return { titleText, rank, serviceIcon: '', attitude: isHostile ? 'hostile' : 'friendly', category: isHostile ? 'enemyPc' : 'friendlyPc', nameColor: '' };
  }
  const serviceIcon = classifyNpcServiceIcon(npcTpl, titleText, ent?.resolvedName || ent?.name || '');
  if (ct === 8 || ent?.isHostile) {
    return { titleText, rank, serviceIcon: '', attitude: 'hostile', category: 'hostileNpc', nameColor: resolveLevelDiffColor(ent.level, playerLevel, true) };
  }
  if (ct === 0) {
    return { titleText, rank, serviceIcon: '', attitude: 'neutral', category: 'neutralNpc', nameColor: resolveLevelDiffColor(ent.level, playerLevel, false) };
  }
  if (ct === 2) {
    return { titleText, rank, serviceIcon, attitude: 'friendly', category: serviceIcon ? 'serviceNpc' : 'peaceNpc', nameColor: '' };
  }
  return { titleText, rank, serviceIcon, attitude: 'friendly', category: serviceIcon ? 'serviceNpc' : 'friendlyNpc', nameColor: '' };
}

function drawServiceIcon(ctx, kind, cx, cy, r) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = 'rgba(10,16,28,0.78)';
  ctx.beginPath();
  ctx.arc(0, 0, r + 1.5, 0, Math.PI * 2);
  ctx.fill();
  const colorMap = { shop: '#ffd45a', teleporter: '#62dcff', warehouse: '#e6a84c', mailbox: '#fff2c2', broker: '#ffe07d', stigma: '#c88cff', soulhealer: '#7efce0', obelisk: '#6ee8ff' };
  ctx.strokeStyle = colorMap[kind] || '#ffe07d';
  ctx.fillStyle = colorMap[kind] || '#ffe07d';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(0, 0, r + 0.5, 0, Math.PI * 2);
  ctx.stroke();
  if (kind === 'shop') {
    ctx.beginPath(); ctx.arc(0, 2, r * 0.52, 0, Math.PI * 2); ctx.fill();
    ctx.fillRect(-r * 0.32, -r * 0.55, r * 0.64, r * 0.28);
  } else if (kind === 'mailbox') {
    ctx.strokeRect(-r * 0.56, -r * 0.36, r * 1.12, r * 0.72);
    ctx.beginPath(); ctx.moveTo(-r * 0.56, -r * 0.36); ctx.lineTo(0, r * 0.08); ctx.lineTo(r * 0.56, -r * 0.36); ctx.stroke();
  } else if (kind === 'teleporter') {
    ctx.beginPath(); ctx.moveTo(-r * 0.65, 2); ctx.quadraticCurveTo(0, -r * 0.8, r * 0.65, 2); ctx.lineTo(0, -1); ctx.closePath(); ctx.fill();
  } else if (kind === 'warehouse') {
    ctx.fillRect(-r * 0.52, -r * 0.32, r * 1.04, r * 0.68);
    ctx.fillStyle = '#3b2408'; ctx.fillRect(-2, -1, 4, 4);
  } else if (kind === 'broker') {
    ctx.beginPath(); ctx.moveTo(-r * 0.55, -2); ctx.lineTo(r * 0.55, -2); ctx.moveTo(0, -r * 0.5); ctx.lineTo(0, r * 0.5); ctx.stroke();
  } else if (kind === 'soulhealer') {
    ctx.fillRect(-2, -r * 0.54, 4, r * 1.08); ctx.fillRect(-r * 0.54, -2, r * 1.08, 4);
  } else {
    ctx.beginPath(); ctx.moveTo(0, -r * 0.62); ctx.lineTo(r * 0.45, 0); ctx.lineTo(0, r * 0.62); ctx.lineTo(-r * 0.45, 0); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

function drawQuestGlyph(ctx, marker, cx, cy) {
  const isMission = marker === 'mission' || marker === 'mission_reward' || marker === 'mission_progress';
  const isTurnIn = marker === 'reward' || marker === 'mission_reward';
  const isProgress = marker === 'progress' || marker === 'mission_progress';
  const isUpcoming = marker === 'quest_upcoming';
  const isImportant = marker === 'quest_important';
  const fill = isUpcoming
    ? 'rgba(196, 206, 218, 0.72)'
    : (isProgress
      ? (isMission ? '#f4d97c' : '#cbd6e2')
      : (isMission ? '#ffd648' : (isImportant ? '#5ce1ff' : '#4ec2ff')));
  ctx.save();
  ctx.translate(cx, cy);
  ctx.font = 'bold 28px "AionUiSans","Segoe UI",sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 4.8;
  ctx.strokeStyle = isImportant ? 'rgba(22, 16, 4, 0.96)' : 'rgba(0,0,0,0.95)';
  const ch = isTurnIn ? '\u2605' : (isProgress ? '?' : (isMission ? '\u25C6' : '!'));
  ctx.strokeText(ch, 0, 0);
  if (isImportant || isMission || isTurnIn) {
    ctx.shadowColor = isMission ? 'rgba(255, 208, 60, 0.85)' : 'rgba(84, 214, 255, 0.85)';
    ctx.shadowBlur = 6;
  }
  ctx.fillStyle = fill;
  ctx.fillText(ch, 0, 0);
  ctx.restore();
}

function drawTargetOrb(ctx, cx, cy, attitude) {
  const core = attitude === 'hostile' ? '#ff968e' : (attitude === 'neutral' ? '#fff0a8' : '#d2ffc4');
  const rim = attitude === 'hostile' ? '#ff2a1f' : (attitude === 'neutral' ? '#ffbb22' : '#42f52a');
  const g = ctx.createRadialGradient(cx, cy, 1, cx, cy, 8.5);
  g.addColorStop(0, core);
  g.addColorStop(0.55, rim);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, 8.5, 0, Math.PI * 2);
  ctx.fill();
}

function drawOutlinedText(ctx, text, x, y, fill, stroke, lineWidth = 4) {
  ctx.lineWidth = lineWidth;
  ctx.strokeStyle = stroke;
  ctx.lineJoin = 'round';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

export function renderAionNameplateRgba({
  name = '',
  title = '',
  abyssRank = '',
  category = 'friendlyNpc',
  nameColorOverride = '',
  rank = 'normal',
  questMarker = '',
  serviceIcon = '',
  isTeleporter = false,
  isTarget = false,
  hpPercent = 100,
  attitude = 'friendly',
  titleAbove = null,
  fontSize = 21
} = {}) {
  const decodeEntities = (s) => {
    let cur = String(s || '');
    for (let i = 0; i < 2; i++) {
      cur = cur
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&apos;|&#(?:39|x27);/gi, "'")
        .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
        .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
        .replace(/&amp;/gi, '&');
    }
    return cur;
  };
  const cleanName = decodeEntities(name).trim();
  if (!cleanName || typeof document === 'undefined') return null;
  const isPlayer = category === 'selfPc' || category === 'friendlyPc' || category === 'enemyPc';
  const showTitleAbove = titleAbove !== null ? Boolean(titleAbove) : isPlayer;
  const rawTitle = decodeEntities(title).trim().replace(/^<+|>+$/g, '').trim();
  const formattedTitle = rawTitle ? (isPlayer ? rawTitle : `<${rawTitle}>`) : '';
  const cleanAbyss = abyssRank ? decodeEntities(abyssRank).trim() : '';
  const rankPrefix = rank === 'legend' ? '\u2605 ' : (rank === 'hero' ? '\u25C6\u25C6 ' : (rank === 'elite' ? '\u25C6 ' : ''));
  const displayName = `${rankPrefix}${cleanAbyss ? `${cleanAbyss} ` : ''}${cleanName}`;
  const effIcon = serviceIcon || (isTeleporter ? 'teleporter' : '');
  const pal = CATEGORY_COLORS[category] || CATEGORY_COLORS.friendlyNpc;
  const nameFill = nameColorOverride || pal.name;

  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext?.('2d');
  if (!ctx) return null;

  const titleFontSize = Math.max(15, Math.round(fontSize * 0.80));
  const nameFont = `700 ${fontSize}px "AionUiSans","Malgun Gothic","Segoe UI",sans-serif`;
  const titleFont = `600 ${titleFontSize}px "AionUiSans","Malgun Gothic","Segoe UI",sans-serif`;
  ctx.font = nameFont;
  const nameW = Math.ceil(ctx.measureText(displayName).width);
  let titleW = 0;
  if (formattedTitle) {
    ctx.font = titleFont;
    titleW = Math.ceil(ctx.measureText(formattedTitle).width);
  }
  const iconPad = effIcon ? 28 : 0;
  const orbPad = isTarget ? 42 : 0;
  const questH = questMarker ? 30 : 0;
  const hpBarH = isTarget ? 14 : 0;
  const lineGap = 4;
  const nameH = Math.ceil(fontSize * 1.25);
  const titleH = formattedTitle ? Math.ceil(titleFontSize * 1.25) + lineGap : 0;
  const padX = 14;
  const padY = 6;

  const width = Math.min(1024, Math.max(96, Math.ceil(Math.max(nameW + iconPad + orbPad, titleW, isTarget ? 116 : 0) + padX * 2)));
  const height = Math.min(256, padY * 2 + questH + hpBarH + nameH + titleH);
  canvas.width = width;
  canvas.height = height;

  ctx.clearRect(0, 0, width, height);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const cx = width * 0.5;
  let curY = padY;

  if (questMarker) {
    drawQuestGlyph(ctx, questMarker, cx, curY + questH * 0.5);
    curY += questH;
  }
  if (isTarget) {
    const bw = Math.min(132, Math.max(88, Math.round(nameW * 0.85)));
    const bh = 6;
    const bx = Math.round(cx - bw * 0.5);
    const by = curY + 3;
    ctx.fillStyle = 'rgba(0,0,0,0.88)';
    ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
    const hpNum = Number(hpPercent);
    const pct = Number.isFinite(hpNum) ? Math.max(0, Math.min(1, hpNum / 100)) : 1;
    ctx.fillStyle = attitude === 'friendly' ? '#e03e38' : '#f02f28';
    ctx.fillRect(bx, by, Math.round(bw * pct), bh);
    ctx.fillStyle = 'rgba(255,210,190,0.35)';
    ctx.fillRect(bx, by, Math.round(bw * pct), 2);
    curY += hpBarH;
  }

  const drawTitleAt = (y) => {
    ctx.font = titleFont;
    drawOutlinedText(ctx, formattedTitle, cx, y, pal.title, pal.stroke, 3.6);
  };
  const drawNameAt = (y) => {
    const textX = effIcon ? (cx + 12) : cx;
    if (effIcon) drawServiceIcon(ctx, effIcon, textX - nameW * 0.5 - 15, y, 9.5);
    if (isTarget) {
      drawTargetOrb(ctx, (effIcon ? textX - nameW * 0.5 - 32 : cx - nameW * 0.5 - 14), y, attitude);
      drawTargetOrb(ctx, textX + nameW * 0.5 + 14, y, attitude);
    }
    ctx.font = nameFont;
    drawOutlinedText(ctx, displayName, textX, y, nameFill, pal.stroke, 4.4);
  };

  if (formattedTitle && showTitleAbove) {
    drawTitleAt(curY + (titleH - lineGap) * 0.5);
    curY += titleH;
    drawNameAt(curY + nameH * 0.5);
  } else {
    drawNameAt(curY + nameH * 0.5);
    curY += nameH;
    if (formattedTitle) drawTitleAt(curY + lineGap + (titleH - lineGap) * 0.5);
  }

  const img = ctx.getImageData(0, 0, width, height);
  return {
    width,
    height,
    rgbaData: new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.byteLength),
    clamp: true,
    hasTitle: Boolean(formattedTitle),
    hasQuest: Boolean(questMarker),
    isTarget: Boolean(isTarget)
  };
}
