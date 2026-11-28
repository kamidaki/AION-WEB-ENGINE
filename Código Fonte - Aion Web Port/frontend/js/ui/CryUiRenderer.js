// public/js/ui/CryUiRenderer.js
// AION WEB ENGINE — Authentic CryEngine Binary XML Interpreter & Skin/Preset Renderer
// Single Source of Truth: UI_Preload.xml, ui_colortable.xml, UI_Login.xml, ui_serverselect.xml,
// UI_Select.xml, UI_Create.xml, and game_hud_s2 / game_hud_s1 HUD Dialog XMLs.

import { resolveEngineProfile } from '../profiles/EngineProfileRegistry.js';
import { DialogHtmlEngine, DIALOG_ACTIONS } from './DialogHtmlEngine.js';
import { MapRadarWidget } from './MapRadarWidget.js';

export const LAST_CHAR_STORAGE_KEY = 'aion_last_selected_char_id';

export const CLASS_SKILL_VIDEO_PREFIX = {
  0: 'Fight',
  1: 'Gladiator',
  2: 'Templar',
  3: 'Assassin',
  4: 'Assassin',
  5: 'Ranger',
  6: 'Sorcerer',
  7: 'Sorcerer',
  8: 'Spiritmaster',
  9: 'Cleric',
  10: 'Cleric',
  11: 'Chanter',
  12: 'Thunder',
  13: 'Thunder',
  15: 'Fight',
  16: 'Fight',
  17: 'Lumines',
  18: 'Lumines',
  19: 'Lumines',
  20: 'Lumines',
  21: 'Gunner',
  22: 'Gunner',
  24: 'Runeblade',
  25: 'Runeblade'
};

export function getClassSkillVideos(classId) {
  const prefix = CLASS_SKILL_VIDEO_PREFIX[Number(classId)] || 'Gladiator';
  return [1, 2, 3].map((idx) => {
    const filename = `${prefix}_0${idx}.bik`;
    return {
      index: idx,
      filename,
      relPath: `L10N/BRA/Data/CutScene/skill/${filename}`,
      url: `/api/byoc/video?path=${encodeURIComponent(filename)}`
    };
  });
}

export function resolveClassSymbolState(classId) {
  const cid = Number(classId);
  if (cid === 0 || cid === 1 || cid === 2) return '0'; // Warrior / Gladiator / Templar
  if (cid === 3 || cid === 4 || cid === 5) return '1'; // Scout / Assassin / Ranger
  if (cid === 6 || cid === 7 || cid === 8) return '2'; // Mage / Sorcerer / Spiritmaster
  if (cid === 9 || cid === 10 || cid === 11) return '3'; // Priest / Cleric / Chanter
  return '4'; // Technist / Muse / Painter / Luminess
}

export function resolveServerStatusSkinName(srv = {}) {
  if (srv.online === false) return 'v2_server_status_Gray';
  const load = Number(srv.loadLevel || 0);
  if (load >= 3) return 'v2_server_status_Red';
  if (load === 2) return 'v2_server_status_Orange';
  if (load === 1) return 'v2_server_status_Yellow';
  return 'v2_server_status_Green';
}

export function packRgbBytesToAionColor([r, g, b]) {
  return ((0xFF << 24) | ((r & 0xFF) << 16) | ((g & 0xFF) << 8) | (b & 0xFF)) >>> 0;
}

export function aionColorToCssHex(val, fallback = '#dfc4b4') {
  const v = Number(val) >>> 0;
  if (!v) return fallback;
  const r = (v >>> 16) & 0xFF;
  const g = (v >>> 8) & 0xFF;
  const b = v & 0xFF;
  return '#' + [r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('');
}

export function shuffleKeypadDigits(rng = Math.random) {
  const digits = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
  for (let i = digits.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = digits[i];
    digits[i] = digits[j];
    digits[j] = tmp;
  }
  return digits;
}

function parseRect(str, fallback = [0, 0, 0, 0]) {
  if (!str) return fallback;
  const parts = String(str).split(',').map((n) => Number(n.trim()));
  if (parts.length < 4 || parts.some((n) => !Number.isFinite(n))) return fallback;
  return [parts[0], parts[1], parts[2], parts[3]];
}

function parseColorRgba(str, fallback = 'rgba(235, 242, 232, 0.96)', colorTable = null, forceByteScale = false) {
  if (str === undefined || str === null || str === '') return fallback;
  const raw = String(str).trim();
  if (!raw) return fallback;
  if (colorTable && colorTable.has(raw.toLowerCase())) {
    return colorTable.get(raw.toLowerCase());
  }
  const parts = raw.split(',').map((n) => Number(n.trim()));
  if (parts.length < 3 || parts.some((n) => !Number.isFinite(n))) return fallback;
  const isByteScale = forceByteScale || parts.some((n) => n > 1.0);
  const norm = (v, isAlpha = false) => {
    const f = isByteScale ? (v / 255.0) : v;
    const clamped = Math.max(0, Math.min(1, f));
    return isAlpha ? clamped : Math.round(clamped * 255);
  };
  const r = norm(parts[0]);
  const g = norm(parts[1]);
  const b = norm(parts[2]);
  const a = parts.length >= 4 && Number.isFinite(parts[3]) ? norm(parts[3], true) : 1;
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

export class CryUiRenderer {
  constructor(options = {}) {
    this.wasm = options.wasmClient || null;
    this.protocol = options.protocolClient || null;
    this.scene = options.scene || null;
    this.engineProfile = resolveEngineProfile(options.engineProfile || null);
    this.uiDialect = this.engineProfile?.uiDialect || {
      loginXml: 'ui_login.xml',
      preloadSkinXmls: ['v3_lobby.xml', 'v4_lobby.xml', 'login.xml', 'ver5.xml'],
      creditsHtml: ['credit_ver_5_0.html', 'credit.html']
    };
    this.rootEl = options.rootEl || (typeof document !== 'undefined' ? document.getElementById('cry-ui-root') : null);
    this.onOpenOptions = options.onOpenOptions || null;
    this.onReturnToLogin = options.onReturnToLogin || null;
    this.onEnterCharSelect = options.onEnterCharSelect || null;
    this.onUpdateCharPreview = options.onUpdateCharPreview || null;
    this.onNextTargetRequested = options.onNextTargetRequested || (() => this.selectNextTarget());

    this.skins = new Map();
    this.presets = new Map();
    this.colorTable = new Map();
    this.textureCanvases = new Map();
    this.spriteDataUrls = new Map();
    this.fontLoaded = false;
    this.fontFamilyName = 'AIONAtreia';
    this._currentScreenMode = 'login';
    this.uiStrings = {};
    this._activeModalEl = null;
    this._loginDialogEls = null;
    this._resizeBound = false;
    this._isSubmittingLogin = false;
    this._lastScreenTree = null;
    this._lastScreenArgs = null;
    this._lastResizeHandler = null;
    this._hudWidgets = null;
    this._activeChatTab = 0;
  }

  tr(keyOrText) {
    const raw = String(keyOrText || '').trim();
    if (!raw) return '';
    if (this.wasm?.lookupString && /^STR_[A-Z0-9_]+$/i.test(raw)) {
      const serverNewMatch = /^STR_SERVER_(FREE|NORMAL|CROWDED|FULL|DOWN)(?:_NEW)?$/i.exec(raw);
      if (serverNewMatch) {
        const tier = serverNewMatch[1].toUpperCase();
        const baseKey = `STR_SERVER_${tier}`;
        const resolvedBase = this.wasm.lookupString(baseKey);
        if (resolvedBase && resolvedBase !== baseKey) return resolvedBase;
        if (tier === 'FULL') {
          const crowded = this.wasm.lookupString('STR_SERVER_CROWDED');
          if (crowded && crowded !== 'STR_SERVER_CROWDED') return crowded;
        }
        if (tier === 'NORMAL') {
          const freeStr = this.wasm.lookupString('STR_SERVER_FREE');
          if (freeStr && freeStr !== 'STR_SERVER_FREE') return freeStr;
        }
        return '';
      }
      const key = raw === 'STR_LOBBY_CHARACTER__TITLE' ? 'STR_LOBBY_SELECT__TITLE' : raw;
      const resolved = this.wasm.lookupString(key);
      if (resolved && resolved !== key) return resolved;
    }
    return raw;
  }

  _cleanDisplayText(txt) {
    const clean = String(txt || '').trim();
    if (!clean || /^STR_[A-Z0-9_]+$/i.test(clean)) return '';
    return clean;
  }

  _collectColorTable(node) {
    if (!node || typeof node !== 'object') return;
    if (node.tag === 'color' && node.attrs?.desc && node.attrs?.value) {
      const css = parseColorRgba(node.attrs.value, null, null, true);
      if (css) this.colorTable.set(String(node.attrs.desc).trim().toLowerCase(), css);
    }
    if (Array.isArray(node.children)) {
      for (const ch of node.children) this._collectColorTable(ch);
    }
  }

  async loadSkinCatalog() {
    if (!this.wasm?.initialized) return { skinCount: 0, presetCount: 0 };
    const xmlEntries = this.wasm.listEntries('.xml') || [];

    // 1. Parse official ui_colortable.xml if mounted
    const colorEntry = xmlEntries.find((e) => /(?:^|\/)ui_colortable\.xml$/i.test(e));
    if (colorEntry) {
      const colorDec = await this.wasm.decodeXmlFromPakAsync(colorEntry);
      if (colorDec?.ok && colorDec.tree) {
        this._collectColorTable(colorDec.tree);
      }
    }

    // 2. Follow official UI_Preload.xml <Preload name="..."/> load order first
    const preloadEntry = xmlEntries.find((e) => /(?:^|\/)ui_preload\.xml$/i.test(e));
    const preloadOrder = [];
    if (preloadEntry) {
      const pDec = await this.wasm.decodeXmlFromPakAsync(preloadEntry);
      if (pDec?.ok && pDec.tree) {
        const collectNames = (n) => {
          if (!n || typeof n !== 'object') return;
          if (/^preload$/i.test(n.tag || '') && n.attrs?.name) {
            preloadOrder.push(String(n.attrs.name).trim().toLowerCase());
          }
          if (Array.isArray(n.children)) {
            for (const c of n.children) collectNames(c);
          }
        };
        collectNames(pDec.tree);
      }
    }

    const preloadFiles = xmlEntries.filter((e) =>
      /(?:^|\/)preload\/[^/]+\.xml$/i.test(e) ||
      /(?:^|\/)(?:v3_lobby|v4_lobby|hud_s1|hud_s2|hud_s3|login|ver4|ver5|version3|version4|version5)\.xml$/i.test(e)
    );
    const seenFiles = new Set();
    const ordered = [];

    for (const name of preloadOrder) {
      const matches = preloadFiles.filter((f) => {
        const lf = f.toLowerCase();
        return lf.endsWith(`/preload/${name}.xml`) || lf.endsWith(`/${name}.xml`) || lf === `${name}.xml`;
      });
      for (const m of matches) {
        if (!seenFiles.has(m)) {
          seenFiles.add(m);
          ordered.push(m);
        }
      }
    }

    const weight = (p) => {
      const l = p.toLowerCase();
      if (l.includes('version3') || l.includes('v3_lobby')) return 10;
      if (l.includes('ver4') || l.includes('version4') || l.includes('v4_lobby')) return 20;
      if (l.includes('hud_s')) return 30;
      if (l.includes('ver5') || l.includes('version5') || l.includes('login.xml')) return 40;
      return 15;
    };
    const remaining = preloadFiles
      .filter((f) => !seenFiles.has(f))
      .sort((a, b) => (weight(a) - weight(b)) || a.localeCompare(b));
    ordered.push(...remaining);

    for (const file of ordered) {
      const dec = await this.wasm.decodeXmlFromPakAsync(file);
      if (!dec?.ok || !dec.tree) continue;
      this._indexSkinTree(dec.tree);
    }
    return { skinCount: this.skins.size, presetCount: this.presets.size, colorCount: this.colorTable.size };
  }

  _indexSkinTree(node) {
    if (!node || typeof node !== 'object') return;
    if (node.tag === 'Skin' && node.attrs?.name) {
      this.skins.set(node.attrs.name, { attrs: node.attrs, children: node.children || [] });
    } else if (node.tag === 'Preset' && node.attrs?.name) {
      const states = {};
      const statesByMain = {};
      for (const ch of (node.children || [])) {
        if (ch.tag === 'SkinRef' && ch.attrs?.name) {
          const stKey = String(ch.attrs.sub_state || ch.attrs.state || 'default').toLowerCase();
          const mainState = String(ch.attrs.main_state ?? ch.attrs.state ?? '0');
          statesByMain[`${mainState}:${stKey}`] = ch.attrs.name;
          if (mainState === '0' || !(stKey in states)) {
            states[stKey] = ch.attrs.name;
          }
        }
      }
      this.presets.set(node.attrs.name, { attrs: node.attrs, states, statesByMain });
    }
    if (Array.isArray(node.children)) {
      for (const c of node.children) this._indexSkinTree(c);
    }
  }

  async ensureAtreiaFontLoaded() {
    if (this.fontLoaded || typeof document === 'undefined' || typeof FontFace === 'undefined') return false;
    try {
      const ttfEntries = this.wasm.listEntries('.ttf');
      const target = ttfEntries.find((e) => /aionatreia\.ttf$/i.test(e)) || ttfEntries[0];
      if (!target) return false;
      const bytes = await this.wasm.readEntryBytesAsync(target);
      if (!bytes || bytes.byteLength < 1024) return false;
      const fontFace = new FontFace(this.fontFamilyName, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
      await fontFace.load();
      document.fonts.add(fontFace);
      this.fontLoaded = true;
      return true;
    } catch {
      return false;
    }
  }

  async _ensureDdsTextureCanvas(texPathRaw) {
    const clean = String(texPathRaw || '').trim().replace(/\\/g, '/').toLowerCase();
    if (!clean) return null;
    const normDds = clean.endsWith('.dds') ? clean : `${clean}.dds`;
    if (this.textureCanvases.has(normDds)) return this.textureCanvases.get(normDds);

    await this.wasm.locateAndMountMissingPaks?.([normDds]);
    const tex = await this.wasm.loadDdsFromPakAsync(normDds);
    if (!tex || !tex.rgbaData || !tex.width || !tex.height) {
      this.textureCanvases.set(normDds, null);
      return null;
    }

    if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
      const stub = { width: tex.width, height: tex.height, rgbaData: tex.rgbaData };
      this.textureCanvases.set(normDds, stub);
      return stub;
    }

    const cv = document.createElement('canvas');
    cv.width = tex.width;
    cv.height = tex.height;
    const ctx = cv.getContext('2d');
    const imgData = new ImageData(new Uint8ClampedArray(tex.rgbaData), tex.width, tex.height);
    ctx.putImageData(imgData, 0, 0);
    this.textureCanvases.set(normDds, cv);
    return cv;
  }

  _collectRequiredTexturesFromTree(node, texSet = new Set()) {
    if (!node || typeof node !== 'object') return texSet;
    const flags = String(node.attrs?.flag || '').toLowerCase();
    if (flags.includes('not_visible')) return texSet;

    const addSkinTex = (skinName) => {
      const sk = this.skins.get(skinName);
      if (sk?.attrs?.texture) texSet.add(sk.attrs.texture);
    };

    if (node.tag === 'Skin' && node.attrs?.name) {
      addSkinTex(node.attrs.name);
    }
    if (node.attrs?.preset) {
      const pr = this.presets.get(node.attrs.preset);
      if (pr?.states) {
        for (const skName of Object.values(pr.states)) addSkinTex(skName);
      }
      if (pr?.statesByMain) {
        for (const skName of Object.values(pr.statesByMain)) addSkinTex(skName);
      }
    }
    if (Array.isArray(node.children)) {
      for (const ch of node.children) this._collectRequiredTexturesFromTree(ch, texSet);
    }
    return texSet;
  }

  renderSkinDataUrl(skinName, targetW, targetH) {
    if (!skinName || typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
    const sk = this.skins.get(skinName);
    if (!sk) return null;
    const a = sk.attrs;
    const w = Math.max(1, Math.round(targetW));
    const h = Math.max(1, Math.round(targetH));
    const cacheKey = `${skinName}:${w}x${h}`;
    if (this.spriteDataUrls.has(cacheKey)) return this.spriteDataUrls.get(cacheKey);

    const texKey = String(a.texture || '').trim().replace(/\\/g, '/').toLowerCase();
    const normDds = texKey.endsWith('.dds') ? texKey : `${texKey}.dds`;
    const atlas = this.textureCanvases.get(normDds);
    if (!atlas || typeof atlas.getContext !== 'function') return null;

    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const ctx = out.getContext('2d');
    ctx.imageSmoothingEnabled = true;

    if (a.type === 'tiled' || a.src_middle_middle || a.src_left_middle) {
      const lt = parseRect(a.src_left_top);
      const mt = parseRect(a.src_middle_top);
      const rt = parseRect(a.src_right_top);
      const lm = parseRect(a.src_left_middle);
      const mm = parseRect(a.src_middle_middle);
      const rm = parseRect(a.src_right_middle);
      const lb = parseRect(a.src_left_bottom);
      const mb = parseRect(a.src_middle_bottom);
      const rb = parseRect(a.src_right_bottom);

      const sLT = parseRect(a.size_left_top, [lt[2], lt[3], 0, 0]);
      const sRT = parseRect(a.size_right_top, [rt[2], rt[3], 0, 0]);
      const sLM = parseRect(a.size_left_middle, [lm[2], lm[3], 0, 0]);
      const sRM = parseRect(a.size_right_middle, [rm[2], rm[3], 0, 0]);
      const sLB = parseRect(a.size_left_bottom, [lb[2], lb[3], 0, 0]);

      const leftW = Math.min(w * 0.45, Math.max(sLT[0], sLM[0], sLB[0], 0));
      const rightW = Math.min(w * 0.45, Math.max(sRT[0], sRM[0], 0));
      const topH = Math.min(h * 0.45, Math.max(sLT[1], sRT[1], 0));
      const botH = Math.min(h * 0.45, Math.max(sLB[1], parseRect(a.size_right_bottom, [0, rb[3], 0, 0])[1], 0));
      const midW = Math.max(0, w - leftW - rightW);
      const midH = Math.max(0, h - topH - botH);

      const drawPatch = (src, dx, dy, dw, dh) => {
        if (src[2] > 0 && src[3] > 0 && dw > 0 && dh > 0) {
          ctx.drawImage(atlas, src[0], src[1], src[2], src[3], dx, dy, dw, dh);
        }
      };

      drawPatch(lt, 0, 0, leftW, topH);
      drawPatch(mt, leftW, 0, midW, topH);
      drawPatch(rt, leftW + midW, 0, rightW, topH);

      drawPatch(lm, 0, topH, leftW, midH);
      drawPatch(mm, leftW, topH, midW, midH);
      drawPatch(rm, leftW + midW, topH, rightW, midH);

      drawPatch(lb, 0, topH + midH, leftW, botH);
      drawPatch(mb, leftW, topH + midH, midW, botH);
      drawPatch(rb, leftW + midW, topH + midH, rightW, botH);
    } else if (a.src_image) {
      const [sx, sy, sw, sh] = parseRect(a.src_image);
      if (sw > 0 && sh > 0) {
        ctx.drawImage(atlas, sx, sy, sw, sh, 0, 0, w, h);
      }
    }

    const url = out.toDataURL('image/png');
    this.spriteDataUrls.set(cacheKey, url);
    return url;
  }

  async prepareUiAssets(screenTree) {
    if (this.skins.size === 0) await this.loadSkinCatalog();
    await this.ensureAtreiaFontLoaded();
    const requiredTex = this._collectRequiredTexturesFromTree(screenTree);
    for (const skName of ['lobby_dialog_frame', 'lobby_button_default_up', 'v3_hud_char', 'v4_hud_char_s1']) {
      const sk = this.skins.get(skName);
      if (sk?.attrs?.texture) requiredTex.add(sk.attrs.texture);
    }
    await Promise.all([...requiredTex].map((t) => this._ensureDdsTextureCanvas(t)));
    return { texturesLoaded: requiredTex.size };
  }

  resolveScreenLayout(screenTree, viewportW = 1280, viewportH = 720) {
    if (!screenTree?.children) return [];
    const results = [];

    const deco = screenTree.children.find((d) => d.attrs?.name === 'decoration_dialog');
    if (deco) {
      const decoFlags = String(deco.attrs?.flag || '').toLowerCase();
      if (!decoFlags.includes('not_visible')) {
        const [, , refW, refH] = parseRect(deco.attrs?.frame, [0, 0, 1680, 1050]);
        const scaleW = viewportW / Math.max(1, refW);
        const scaleBar = Math.max(0.55, Math.min(1.25, scaleW));
        const collectDeco = (node, offsetX = 0, offsetY = 0, vAlignParent = null) => {
          for (const ch of (node.children || [])) {
            if (ch.tag === 'Skin') {
              results.push({
                kind: 'skin',
                skin: ch.attrs?.name,
                x: offsetX * scaleBar,
                y: offsetY,
                w: (node.attrs?.frame ? parseRect(node.attrs.frame)[2] : 0) * scaleBar,
                h: (node.attrs?.frame ? parseRect(node.attrs.frame)[3] : 0) * scaleBar,
                vAlign: vAlignParent || node.attrs?.v_pos_align || 'top'
              });
              continue;
            }
            const chFlags = String(ch.attrs?.flag || '').toLowerCase();
            if (chFlags.includes('not_visible')) continue;
            const [fx, fy, fw, fh] = parseRect(ch.attrs?.frame);
            const vAlign = ch.attrs?.v_pos_align || vAlignParent || 'top';
            let baseY = offsetY + fy * scaleBar;
            if (vAlign === 'bottom' && ch.attrs?.v_pos_align === 'bottom') {
              baseY = viewportH - (refH - fy) * scaleBar;
            }
            const childHasSkins = (ch.children || []).some((gc) => gc.tag === 'Skin');
            if (childHasSkins) {
              const sk = ch.children.find((gc) => gc.tag === 'Skin');
              const xCentered = (viewportW - refW * scaleBar) * 0.5 + (offsetX + fx) * scaleBar;
              results.push({
                kind: 'skin',
                skin: sk.attrs?.name,
                x: xCentered,
                y: baseY,
                w: fw * scaleBar,
                h: fh * scaleBar,
                vAlign
              });
            } else {
              collectDeco(ch, offsetX + fx, baseY, vAlign);
            }
          }
        };
        collectDeco(deco, 0, 0, 'top');
      }
    }

    const loginDlg = screenTree.children.find((d) => d.attrs?.name === 'login_dialog');
    if (loginDlg) {
      const [, , refW, refH] = parseRect(loginDlg.attrs?.frame, [0, 0, 1280, 960]);
      const scale = Math.min(viewportW / refW, viewportH / refH, 1.15);
      const originX = (viewportW - refW * scale) * 0.5;
      const originY = (viewportH - refH * scale) * 0.5;

      const walkWidgets = (node, px = 0, py = 0) => {
        for (const ch of (node.children || [])) {
          if (ch.tag !== 'Widget') continue;
          const flags = String(ch.attrs?.flag || '').toLowerCase();
          if (flags.includes('not_visible') || (ch.attrs?.name || '') === 'prototype') continue;

          const [fx, fy, fw, fh] = parseRect(ch.attrs?.frame);
          const absX = px + fx;
          const absY = py + fy;
          const screenX = originX + absX * scale;
          let screenY = originY + absY * scale;
          if (ch.attrs?.v_pos_align === 'bottom' && node === loginDlg) {
            const marginBottom = (refH - fy - fh) * scale;
            screenY = viewportH - Math.max(marginBottom, 34 * scale) - fh * scale;
          }

          const skinChild = (ch.children || []).find((gc) => gc.tag === 'Skin');
          const item = {
            kind: ch.attrs?.type || 'static',
            name: ch.attrs?.name || '',
            action: ch.attrs?.action || '',
            flags,
            preset: ch.attrs?.preset || null,
            skin: skinChild?.attrs?.name || null,
            text: this.tr(ch.attrs?.text || ''),
            textKey: ch.attrs?.text || '',
            textColor: parseColorRgba(ch.attrs?.text_color, undefined, this.colorTable),
            textOverColor: parseColorRgba(ch.attrs?.text_over_color || ch.attrs?.text_color, undefined, this.colorTable),
            halign: ch.attrs?.halign || 'center',
            valign: ch.attrs?.valign || 'middle',
            fontSize: Math.max(10, Math.round(Math.abs(Number(ch.attrs?.font_size) || 13) * scale)),
            tabstop: Number(ch.attrs?.tabstop) || 0,
            x: screenX,
            y: screenY,
            w: fw * scale,
            h: fh * scale,
            refW: fw,
            refH: fh,
            rawNode: ch
          };
          results.push(item);

          if ((ch.children || []).some((gc) => gc.tag === 'Widget')) {
            walkWidgets(ch, absX, absY);
          }
        }
      };
      walkWidgets(loginDlg, 0, 0);
    }

    return results;
  }

  async renderLoginScreen(screenTree, { targetContainer = null } = {}) {
    this._lastScreenTree = screenTree;
    this._lastScreenArgs = { screenTree, targetContainer };
    this._currentScreenMode = 'login';
    if (targetContainer) this.rootEl = targetContainer;
    if (!screenTree) return { ok: false, widgetCount: 0 };

    await this.prepareUiAssets(screenTree);

    if (typeof document === 'undefined' || !this.rootEl) {
      const layout = this.resolveScreenLayout(screenTree, 1280, 720);
      return { ok: true, widgetCount: layout.length, headless: true };
    }

    this._mountLoginDom(screenTree);

    if (!this._resizeBound && typeof window !== 'undefined') {
      this._resizeBound = true;
      this._lastResizeHandler = () => {
        if (!this.rootEl || this.rootEl.style.display === 'none') return;
        if (this._currentScreenMode === 'login' && this._lastScreenTree) {
          this._mountLoginDom(this._lastScreenTree, true);
        }
      };
      window.addEventListener('resize', this._lastResizeHandler, { passive: true });
    }

    return { ok: true, widgetCount: this.rootEl.children.length };
  }

  _mountLoginDom(screenTree, preserveValues = false) {
    if (!this.rootEl || typeof document === 'undefined') return;
    this._currentScreenMode = 'login';
    const prevAccount = preserveValues && this._loginDialogEls?.accountInput ? this._loginDialogEls.accountInput.value : '';
    const prevPassword = preserveValues && this._loginDialogEls?.passwordInput ? this._loginDialogEls.passwordInput.value : '';

    const vw = window.innerWidth || document.documentElement?.clientWidth || 1280;
    const vh = window.innerHeight || document.documentElement?.clientHeight || 720;
    const items = this.resolveScreenLayout(screenTree, vw, vh);

    this.rootEl.innerHTML = '';
    this.rootEl.style.display = 'block';

    const fontStack = `"${this.fontFamilyName}", "Cinzel", "Inter", sans-serif`;
    let accountInput = null;
    let passwordInput = null;

    for (const item of items) {
      if (item.w <= 0 || item.h <= 0) continue;
      if (item.kind === 'container') continue;
      // Web runtime does not exit to desktop from Login screen
      if (item.name === 'login_exit' || item.action === 'Quit-Yes') continue;

      if (item.kind === 'editbox' || item.kind === 'edit') {
        const input = document.createElement('input');
        input.type = item.flags.includes('password') ? 'password' : 'text';
        input.name = item.name || 'edit';
        input.id = item.name ? `cry-ui-${item.name}` : '';
        input.dataset.xmlWidget = item.name || '';
        input.dataset.xmlKind = item.kind;
        input.className = 'cry-ui-editbox';
        input.autocomplete = item.flags.includes('password') ? 'current-password' : 'username';
        input.spellcheck = false;
        input.style.left = `${Math.round(item.x)}px`;
        input.style.top = `${Math.round(item.y)}px`;
        input.style.width = `${Math.round(item.w)}px`;
        input.style.height = `${Math.round(item.h)}px`;
        input.style.color = item.textColor;
        input.style.fontSize = `${item.fontSize}px`;
        input.style.fontFamily = fontStack;
        if (item.name === 'account') {
          input.value = prevAccount;
          accountInput = input;
        } else if (item.name === 'password') {
          input.value = prevPassword;
          passwordInput = input;
        }
        input.addEventListener('keydown', (e) => {
          e.stopPropagation();
          if (e.key === 'Enter') {
            if (item.action === 'next_tabstop' && passwordInput) {
              passwordInput.focus();
            } else if (item.action === 'login_auth_server') {
              this._submitLoginCredentials();
            }
          }
        });
        this.rootEl.appendChild(input);
        continue;
      }

      if (item.kind === 'button') {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cry-ui-button';
        btn.id = item.name ? `cry-ui-${item.name}` : '';
        btn.dataset.xmlWidget = item.name || '';
        btn.dataset.xmlKind = item.kind;
        btn.textContent = item.text;
        btn.style.left = `${Math.round(item.x)}px`;
        btn.style.top = `${Math.round(item.y)}px`;
        btn.style.width = `${Math.round(item.w)}px`;
        btn.style.height = `${Math.round(item.h)}px`;
        btn.style.color = item.textColor;
        btn.style.fontSize = `${item.fontSize}px`;
        btn.style.fontFamily = fontStack;

        const upSkin = this._resolvePresetSkin(item.preset, 'up') || item.skin;
        const overSkin = this._resolvePresetSkin(item.preset, 'over') || upSkin;
        const downSkin = this._resolvePresetSkin(item.preset, 'down') || overSkin;
        const upUrl = upSkin ? this.renderSkinDataUrl(upSkin, item.refW, item.refH) : null;
        const overUrl = overSkin ? this.renderSkinDataUrl(overSkin, item.refW, item.refH) : upUrl;
        const downUrl = downSkin ? this.renderSkinDataUrl(downSkin, item.refW, item.refH) : overUrl;

        if (upUrl) {
          btn.style.backgroundImage = `url("${upUrl}")`;
          btn.style.backgroundSize = '100% 100%';
          btn.style.border = 'none';
          btn.style.backgroundColor = 'transparent';
        }
        btn.addEventListener('mouseenter', () => {
          if (overUrl) btn.style.backgroundImage = `url("${overUrl}")`;
          btn.style.color = item.textOverColor;
        });
        btn.addEventListener('mouseleave', () => {
          if (upUrl) btn.style.backgroundImage = `url("${upUrl}")`;
          btn.style.color = item.textColor;
        });
        btn.addEventListener('mousedown', () => {
          if (downUrl) btn.style.backgroundImage = `url("${downUrl}")`;
        });
        btn.addEventListener('mouseup', () => {
          if (overUrl || upUrl) btn.style.backgroundImage = `url("${overUrl || upUrl}")`;
        });
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          this._playUiClickSound();
          this._dispatchUiAction(item.action, item.name);
        });
        this.rootEl.appendChild(btn);
        continue;
      }

      if (item.kind === 'skin' || item.skin) {
        const div = document.createElement('div');
        div.className = 'cry-ui-skin';
        if (item.name) div.id = `cry-ui-${item.name}`;
        div.dataset.xmlWidget = item.name || '';
        div.dataset.xmlKind = item.kind;
        div.style.left = `${Math.round(item.x)}px`;
        div.style.top = `${Math.round(item.y)}px`;
        div.style.width = `${Math.round(item.w)}px`;
        div.style.height = `${Math.round(item.h)}px`;
        const spriteUrl = this.renderSkinDataUrl(item.skin, item.refW || item.w, item.refH || item.h);
        if (spriteUrl) {
          div.style.backgroundImage = `url("${spriteUrl}")`;
          div.style.backgroundSize = '100% 100%';
        }
        this.rootEl.appendChild(div);
      }

      if (item.text) {
        const lbl = document.createElement('div');
        lbl.className = 'cry-ui-label';
        if (item.name) lbl.dataset.xmlWidget = item.name;
        lbl.textContent = item.text;
        lbl.style.left = `${Math.round(item.x)}px`;
        lbl.style.top = `${Math.round(item.y)}px`;
        lbl.style.width = `${Math.round(item.w)}px`;
        lbl.style.height = `${Math.round(item.h)}px`;
        lbl.style.color = item.textColor;
        lbl.style.fontSize = `${item.fontSize}px`;
        lbl.style.fontFamily = fontStack;
        lbl.style.justifyContent =
          item.halign === 'right' ? 'flex-end' :
          item.halign === 'left' ? 'flex-start' : 'center';
        this.rootEl.appendChild(lbl);
      }
    }

    this._loginDialogEls = { accountInput, passwordInput };
  }

  _playUiClickSound() {
    try {
      const uiSnd = this.scene?.wasmAudioCatalog?.uiClick;
      if (uiSnd && this.wasm?.playSound2D && this.scene?.soundBridge?.ctx?.state === 'running') {
        this.wasm.playSound2D(uiSnd, 0.72, false);
        this.scene.soundBridge.drainWasmCommands();
      }
    } catch {}
  }

  async _dispatchUiAction(action, name) {
    if (action === 'login_auth_server' || name === 'ok') {
      await this._submitLoginCredentials();
      return;
    }
    if (action === 'option' || name === 'lobby_option') {
      if (typeof this.onOpenOptions === 'function') {
        this.onOpenOptions();
      } else {
        const m = document.getElementById('settings-modal');
        if (m) m.style.display = 'flex';
      }
      return;
    }
    if (action === 'credit' || name === 'lobby_credit') {
      await this._showCreditsModal();
      return;
    }
    if (action === 'new_account' || name === 'login_new' || name === 'login_password') {
      const label = name === 'login_password'
        ? this.tr('STR_LOBBY_LOGIN__CREATE_PASSWORD')
        : this.tr('STR_LOBBY_LOGIN__CREATE_ACCOUNT');
      this.showMessageBox({
        title: label || 'Conta',
        message: 'Autenticação gerida pelo LoginServer oficial configurado.'
      });
      return;
    }
    if (action === 'Quit-Yes' || name === 'login_exit') {
      if (this.protocol) this.protocol.disconnect();
      this.showMessageBox({
        title: this.tr('STR_LOBBY_LOGIN__QUIT') || 'Sair',
        message: 'Sessão encerrada com segurança.'
      });
    }
  }

  async _showCreditsModal() {
    let text = 'AION WEB ENGINE Runtime';
    try {
      const creditNames = Array.isArray(this.uiDialect?.creditsHtml) && this.uiDialect.creditsHtml.length > 0
        ? this.uiDialect.creditsHtml
        : ['credit_ver_5_0.html', 'credit.html'];
      const entries = this.wasm?.listEntries('.html') || [];
      let creditEntry = null;
      for (const candidate of creditNames) {
        const clean = String(candidate || '').toLowerCase();
        creditEntry = entries.find((e) => e.toLowerCase().endsWith('/' + clean) || e.toLowerCase() === clean);
        if (creditEntry) break;
      }
      if (creditEntry) {
        const bytes = await this.wasm.readEntryBytesAsync(creditEntry);
        if (bytes && bytes.byteLength > 0) {
          const decoded = bytes[0] === 0xff && bytes[1] === 0xfe
            ? new TextDecoder('utf-16le').decode(bytes.subarray(2))
            : new TextDecoder('utf-8').decode(bytes);
          text = decoded.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 650) || text;
        }
      }
    } catch {}
    this.showMessageBox({
      title: this.tr('STR_LOBBY_LOGIN__CREDIT') || 'Créditos',
      message: text
    });
  }

  async _submitLoginCredentials() {
    if (this._isSubmittingLogin) return;
    const username = this._loginDialogEls?.accountInput?.value?.trim() || '';
    const password = this._loginDialogEls?.passwordInput?.value || '';

    if (!username || !password) {
      this.showMessageBox({
        title: this.tr('STR_LOBBY_LOGIN__TITLE') || 'Conectar',
        message: `${this.tr('STR_LOBBY_LOGIN__ACCOUNT') || 'Conta'} / ${this.tr('STR_LOBBY_LOGIN__PASSWORD') || 'Senha'}: Preencha conta e senha.`
      });
      return;
    }

    if (!this.protocol) {
      this.showMessageBox({
        title: this.tr('STR_LOBBY_LOGIN__TITLE') || 'Conectar',
        message: this.tr('STR_LOGIN_ERROR_CONNECTION_FAIL') || 'Não é possível conectar-se ao servidor de login.'
      });
      return;
    }

    this._isSubmittingLogin = true;
    const netCfg = this.wasm?.clientConfig?.network || {};
    const cfgAddr = this.wasm?.clientConfig?.serverAddr || {};
    const resolvedLoginHost = netCfg.loginHost || (cfgAddr.port !== 10241 ? cfgAddr.host : null) || '127.0.0.1';
    const resolvedLoginPort = netCfg.loginPort || (cfgAddr.port && cfgAddr.port !== 10241 ? cfgAddr.port : 2106);
    const okBtn = typeof document !== 'undefined' ? document.getElementById('cry-ui-ok') : null;
    if (okBtn) okBtn.disabled = true;

    let errorHandled = false;
    const baseOnError = this._baseProtoOnError || (this._baseProtoOnError = this.protocol.onError);
    const baseOnServers = this._baseProtoOnServers || (this._baseProtoOnServers = this.protocol.onServers);

    const showConnError = (rawErr) => {
      if (errorHandled && this._currentScreenMode === 'login') return;
      errorHandled = true;
      this._isSubmittingLogin = false;
      if (okBtn) okBtn.disabled = false;
      for (const id of ['cry-ui-btn-server-enter', 'cry-ui-btn-enter-world', 'cry-create-confirm']) {
        const el = typeof document !== 'undefined' ? document.getElementById(id) : null;
        if (el) el.disabled = false;
      }
      const isConnErr = !rawErr || /WebSocket|ECONNREFUSED|Connection|Timeout|conectar|network|PROXY_ERROR/i.test(String(rawErr));
      const fallbackMsg = this.tr('STR_LOGIN_ERROR_CONNECTION_FAIL');
      const finalMsg = (this._currentScreenMode === 'login' && isConnErr && fallbackMsg && fallbackMsg !== 'STR_LOGIN_ERROR_CONNECTION_FAIL')
        ? fallbackMsg
        : (rawErr || 'Não é possível conectar-se ao servidor.');
      this.showMessageBox({
        title: this._currentScreenMode === 'login'
          ? (this.tr('STR_LOBBY_LOGIN__TITLE') || 'Conectar')
          : 'AION WEB PORT',
        message: finalMsg
      });
    };

    this.protocol.onError = (errMsg) => {
      showConnError(errMsg);
      baseOnError?.(errMsg);
    };
    this.protocol.onServers = (servers, meta) => {
      this._isSubmittingLogin = false;
      if (okBtn) okBtn.disabled = false;
      this.renderServerSelectOverlay(servers, meta);
      baseOnServers?.(servers, meta);
    };

    try {
      await this.protocol.connectLogin({
        username,
        password,
        loginHost: resolvedLoginHost,
        loginPort: resolvedLoginPort
      });
    } catch (err) {
      showConnError(err?.message);
    } finally {
      setTimeout(() => {
        if (this._isSubmittingLogin && this.protocol.phase === 'DISCONNECTED') {
          this._isSubmittingLogin = false;
          if (okBtn) okBtn.disabled = false;
        }
      }, 2500);
    }
  }

  renderServerSelectOverlay(servers = [], meta = null) {
    return this.renderServerSelectScreen(servers, meta);
  }

  _resolvePresetSkin(presetName, state = 'up', mainState = '0') {
    const pr = presetName ? this.presets.get(presetName) : null;
    if (!pr?.states) return null;
    const st = String(state || 'up').toLowerCase();
    if (pr.statesByMain) {
      const exact = pr.statesByMain[`${mainState}:${st}`] || pr.statesByMain[`${mainState}:gauge`] || pr.statesByMain[`${mainState}:bg`];
      if (exact) return exact;
    }
    return pr.states[st] || pr.states.gauge || pr.states.bg || pr.states.default || pr.states.normal || pr.states.up || Object.values(pr.states)[0] || null;
  }

  _applyWidgetBackground(el, item) {
    if (!el || !item) return false;
    const w = Math.max(1, Math.round(item.refW || item.w || 64));
    const h = Math.max(1, Math.round(item.refH || item.h || 32));
    if (item.skin) {
      const url = this.renderSkinDataUrl(item.skin, w, h);
      if (url) {
        el.style.backgroundImage = `url("${url}")`;
        el.style.backgroundSize = '100% 100%';
        el.style.border = 'none';
        el.style.backgroundColor = 'transparent';
        return true;
      }
    }
    if (item.preset) {
      const preferredState = (item.kind === 'gauge' || item.kind === 'flygauge') ? 'gauge' : 'up';
      const skUp = this._resolvePresetSkin(item.preset, preferredState) || this._resolvePresetSkin(item.preset, 'bg');
      const skOver = this._resolvePresetSkin(item.preset, 'over') || skUp;
      const skDown = this._resolvePresetSkin(item.preset, 'down') || skOver;
      const upUrl = skUp ? this.renderSkinDataUrl(skUp, w, h) : null;
      const overUrl = skOver ? this.renderSkinDataUrl(skOver, w, h) : upUrl;
      const downUrl = skDown ? this.renderSkinDataUrl(skDown, w, h) : overUrl;
      if (upUrl) {
        el.style.backgroundImage = `url("${upUrl}")`;
        el.style.backgroundSize = '100% 100%';
        el.style.border = 'none';
        el.style.backgroundColor = 'transparent';
        if (item.kind === 'button' || item.kind === 'tabbutton') {
          el.addEventListener('mouseenter', () => { if (overUrl) el.style.backgroundImage = `url("${overUrl}")`; });
          el.addEventListener('mouseleave', () => { if (upUrl) el.style.backgroundImage = `url("${upUrl}")`; });
          el.addEventListener('mousedown', () => { if (downUrl) el.style.backgroundImage = `url("${downUrl}")`; });
          el.addEventListener('mouseup', () => { if (overUrl || upUrl) el.style.backgroundImage = `url("${overUrl || upUrl}")`; });
        }
        return true;
      }
    }
    return false;
  }

  setGaugeValue(gaugeEl, ratio, labelText = null) {
    if (!gaugeEl) return;
    const clamped = Math.max(0, Math.min(1, Number.isFinite(Number(ratio)) ? Number(ratio) : 0));
    const fill = gaugeEl.querySelector?.('.cry-ui-xml-gauge-fill') || gaugeEl;
    fill.style.clipPath = `inset(0 ${((1 - clamped) * 100).toFixed(2)}% 0 0)`;
    if (labelText !== null && labelText !== undefined) {
      let lbl = gaugeEl.querySelector?.('.cry-ui-widget-text');
      if (!lbl && typeof document !== 'undefined') {
        lbl = document.createElement('div');
        lbl.className = 'cry-ui-widget-text';
        lbl.style.fontFamily = `"${this.fontFamilyName}", "Cinzel", "Inter", sans-serif`;
        lbl.style.justifyContent = 'center';
        lbl.style.fontSize = '11px';
        lbl.style.color = '#f4f6ee';
        gaugeEl.appendChild(lbl);
      }
      if (lbl) lbl.textContent = String(labelText);
    }
  }

  resolveDialogLayout(dialogNode, viewportW = 1280, viewportH = 720, { refScreenW = 1920, refScreenH = 1080, skipNames = null, hudDock = false, forceHAlign = null, forceVAlign = null, leftOffset = 0, topOffset = 0, bottomOffset = 0, rightOffset = 0 } = {}) {
    if (!dialogNode) return { dialogRect: { x: 0, y: 0, w: viewportW, h: viewportH, scale: 1 }, items: [] };
    const [dfx, dfy, dfw, dfh] = parseRect(dialogNode.attrs?.frame, [0, 0, refScreenW, refScreenH]);
    const flagsDlg = String(dialogNode.attrs?.flag || '').toLowerCase();
    const isFullScreen = !hudDock && (flagsDlg.includes('alwaysfittoscreen') || (dfw >= refScreenW * 0.9 && dfh >= refScreenH * 0.9));
    let scale = 1.0;
    let dlgX = 0, dlgY = 0, dlgW = viewportW, dlgH = viewportH;

    if (isFullScreen) {
      scale = Math.min(viewportW / Math.max(1, dfw), viewportH / Math.max(1, dfh));
      dlgW = dfw * scale;
      dlgH = dfh * scale;
      dlgX = (viewportW - dlgW) * 0.5;
      dlgY = (viewportH - dlgH) * 0.5;
    } else if (hudDock) {
      scale = Math.max(0.65, Math.min(viewportW / Math.max(1, refScreenW), viewportH / Math.max(1, refScreenH), 1.0));
      dlgW = Math.max(1, Math.min(viewportW, dfw * scale));
      dlgH = Math.max(1, dfh * scale);
      const ha = forceHAlign || dialogNode.attrs?.h_pos_align || 'left';
      const va = forceVAlign || dialogNode.attrs?.v_pos_align || 'top';
      if (ha === 'right') dlgX = Math.max(0, viewportW - dlgW - (rightOffset || 6));
      else if (ha === 'center') dlgX = Math.max(0, (viewportW - dlgW) * 0.5);
      else dlgX = Math.max(4, Math.min(viewportW - dlgW, leftOffset || (dfx * scale)));

      if (va === 'bottom') dlgY = Math.max(0, viewportH - dlgH - (bottomOffset || 4));
      else if (va === 'middle') dlgY = Math.max(0, (viewportH - dlgH) * 0.5);
      else dlgY = Math.max(4, Math.min(viewportH - dlgH, topOffset || (dfy * scale)));
    } else {
      scale = Math.max(0.65, Math.min(viewportW / Math.max(1, refScreenW), viewportH / Math.max(1, refScreenH), 1.15));
      dlgW = Math.max(1, dfw * scale);
      dlgH = Math.max(1, dfh * scale);
      const ha = forceHAlign || dialogNode.attrs?.h_pos_align || 'left';
      const va = forceVAlign || dialogNode.attrs?.v_pos_align || 'top';
      dlgX = ha === 'right'
        ? viewportW - Math.max(12, (refScreenW - dfx - dfw) * scale) - dlgW
        : ha === 'center'
          ? (viewportW - refScreenW * scale) * 0.5 + dfx * scale
          : dfx * scale;
      dlgY = va === 'bottom'
        ? viewportH - Math.max(8, (refScreenH - dfy - dfh) * scale) - dlgH
        : va === 'middle'
          ? (viewportH - refScreenH * scale) * 0.5 + dfy * scale
          : dfy * scale;
    }

    const items = [];
    const dlgSkinChild = (dialogNode.children || []).find((gc) => gc.tag === 'Skin');
    if (!flagsDlg.includes('transparent') && (dialogNode.attrs?.preset || dlgSkinChild?.attrs?.name)) {
      items.push({
        kind: 'dialog_bg',
        name: dialogNode.attrs?.name || 'dialog',
        parentName: '',
        preset: dialogNode.attrs?.preset || null,
        skin: dlgSkinChild?.attrs?.name || null,
        flags: flagsDlg,
        text: '',
        textColor: 'rgba(240,245,236,1)',
        textOverColor: 'rgba(255,255,255,1)',
        halign: 'left',
        fontSize: 13,
        x: dlgX,
        y: dlgY,
        w: dlgW,
        h: dlgH,
        refW: dfw,
        refH: dfh
      });
    }

    const walk = (node, px = 0, py = 0, parentName = '', tabCtx = null) => {
      for (const ch of (node.children || [])) {
        if (ch.tag !== 'Widget') continue;
        const name = ch.attrs?.name || '';
        if (skipNames && skipNames.has(name)) continue;
        const flags = String(ch.attrs?.flag || '').toLowerCase();
        if (flags.includes('not_visible') || name === 'prototype') continue;

        const kind = ch.attrs?.type || 'static';
        const [fx, fy, fw, fh] = parseRect(ch.attrs?.frame);
        if (node === dialogNode && isFullScreen && (fy >= dfh || fx >= dfw || fx + fw <= 0 || fy + fh <= 0)) {
          continue;
        }

        let childTabCtx = tabCtx;
        let itemTabsheet = tabCtx?.tabsheetName || null;
        let itemTabPageIdx = tabCtx?.tabPageIndex;
        let itemTabBtnIdx = undefined;

        if (kind === 'tabsheet') {
          childTabCtx = { tabsheetName: name || 'tabsheet', tabPageIndex: undefined, _nextPage: 0, _nextBtn: 0 };
        } else if (kind === 'tabpage' && tabCtx?.tabsheetName) {
          itemTabsheet = tabCtx.tabsheetName;
          itemTabPageIdx = tabCtx._nextPage++;
          childTabCtx = { ...tabCtx, tabPageIndex: itemTabPageIdx };
        } else if (kind === 'tabbutton' && tabCtx?.tabsheetName) {
          itemTabsheet = tabCtx.tabsheetName;
          itemTabBtnIdx = tabCtx._nextBtn++;
        }

        let absX = px + fx;
        let absY = py + fy;
        let sx = dlgX + absX * scale;
        let sy = dlgY + absY * scale;
        if (node === dialogNode && isFullScreen) {
          const ha = ch.attrs?.h_pos_align;
          const va = ch.attrs?.v_pos_align;
          if (ha === 'right') sx = viewportW - Math.max(8, (dfw - fx - fw) * scale) - fw * scale;
          else if (ha === 'left') sx = Math.max(8, fx * scale);
          if (va === 'bottom') sy = viewportH - Math.max(8, (dfh - fy - fh) * scale) - fh * scale;
          else if (va === 'top') sy = Math.max(8, fy * scale);
          if (ha === 'left' && va === 'bottom' && (name === 'server_left_btn' || name === 'lobby_left_btn')) {
            sx += 108;
          }
          absX = (sx - dlgX) / scale;
          absY = (sy - dlgY) / scale;
        }
        const rawColor = ch.attrs?.text_color;
        const parsedColor = (rawColor === '0.0,0.0,0.0,1.0' && isFullScreen)
          ? '#f0edd4'
          : parseColorRgba(rawColor, undefined, this.colorTable);
        const skinChild = (ch.children || []).find((gc) => gc.tag === 'Skin');
        items.push({
          kind,
          name,
          parentName,
          tabsheetName: itemTabsheet,
          tabPageIndex: itemTabPageIdx,
          tabButtonIndex: itemTabBtnIdx,
          action: ch.attrs?.action || '',
          flags,
          preset: ch.attrs?.preset || null,
          skin: skinChild?.attrs?.name || null,
          text: this.tr(ch.attrs?.text || ''),
          textKey: ch.attrs?.text || '',
          textColor: parsedColor,
          textOverColor: parseColorRgba(ch.attrs?.text_over_color || ch.attrs?.text_color, undefined, this.colorTable),
          halign: ch.attrs?.halign || 'center',
          valign: ch.attrs?.valign || 'middle',
          fontSize: Math.max(10, Math.round(Math.abs(Number(ch.attrs?.font_size) || 13) * scale)),
          x: sx,
          y: sy,
          w: Math.max(0, fw * scale),
          h: Math.max(0, fh * scale),
          refW: fw,
          refH: fh,
          rawNode: ch
        });
        if ((ch.children || []).some((gc) => gc.tag === 'Widget')) {
          walk(ch, absX, absY, name || parentName, childTabCtx);
        }
      }
    };
    walk(dialogNode, 0, 0, '', null);
    return { dialogRect: { x: dlgX, y: dlgY, w: dlgW, h: dlgH, scale }, items };
  }

  async _ensureDialogTree(screenKey, fallbackPath) {
    const existing = this.wasm?.uiScreens?.[screenKey]?.tree;
    if (existing) return existing;
    if (!this.wasm?.decodeXmlFromPakAsync || !fallbackPath) return null;
    await this.wasm.locateAndMountMissingPaks?.([fallbackPath]);
    const dec = await this.wasm.decodeXmlFromPakAsync(fallbackPath);
    if (dec?.ok && dec.tree) {
      if (!this.wasm.uiScreens) this.wasm.uiScreens = {};
      this.wasm.uiScreens[screenKey] = { path: fallbackPath, rootTag: dec.rootTag, nodeCount: dec.nodeCount, tree: dec.tree };
      return dec.tree;
    }
    return null;
  }

  activateTabPage(container, tabsheetName, pageIndex) {
    if (!container || !tabsheetName) return;
    const idxStr = String(pageIndex);
    const children = container.children || [];
    for (let i = 0; i < children.length; i++) {
      const el = children[i];
      if (!el?.dataset) continue;
      if (el.dataset.tabSheet === tabsheetName && el.dataset.tabPageIndex !== undefined) {
        el.style.display = el.dataset.tabPageIndex === idxStr ? '' : 'none';
      }
      if (el.dataset.tabSheetTarget === tabsheetName && el.dataset.tabButtonIndex !== undefined) {
        el.classList?.toggle?.('active', el.dataset.tabButtonIndex === idxStr);
      }
    }
  }

  _mountResolvedDialogItems(container, items, { onButtonClick = null, onWidgetCreated = null } = {}) {
    const fontStack = `"${this.fontFamilyName}", "Cinzel", "Inter", sans-serif`;
    const createdByName = new Map();
    const listByName = new Map();
    const register = (item, el) => {
      if (item.tabsheetName) el.dataset.tabSheet = item.tabsheetName;
      if (Number.isInteger(item.tabPageIndex)) {
        el.dataset.tabPageIndex = String(item.tabPageIndex);
        if (item.tabPageIndex > 0) el.style.display = 'none';
      }
      if (Number.isInteger(item.tabButtonIndex)) {
        el.dataset.tabButtonIndex = String(item.tabButtonIndex);
        el.dataset.tabSheetTarget = item.tabsheetName || '';
        if (item.tabButtonIndex === 0) el.classList?.add?.('active');
      }
      if (item.name) {
        if (!createdByName.has(item.name)) createdByName.set(item.name, el);
        if (!listByName.has(item.name)) listByName.set(item.name, []);
        listByName.get(item.name).push(el);
      }
      if (typeof onWidgetCreated === 'function') onWidgetCreated(item, el);
    };

    for (const item of items) {
      if (item.w <= 0 || item.h <= 0) continue;
      if (item.kind === 'container' && !item.skin && !item.preset
        && item.name !== 'htmlview_class_detail' && item.name !== 'class_desc'
        && item.name !== 'main_grid' && item.name !== 'server_grid' && item.name !== 'char_list') continue;

      if (item.kind === 'button' || item.kind === 'tabbutton') {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = item.kind === 'tabbutton' ? 'cry-ui-button cry-ui-xml-tabbtn' : 'cry-ui-button cry-ui-xml-btn';
        if (item.name) btn.id = `cry-ui-${item.name}`;
        btn.dataset.xmlWidget = item.name || '';
        btn.dataset.xmlKind = item.kind;
        if (item.parentName) btn.dataset.xmlParent = item.parentName;
        btn.textContent = this._cleanDisplayText(item.text);
        btn.style.left = `${Math.round(item.x)}px`;
        btn.style.top = `${Math.round(item.y)}px`;
        btn.style.width = `${Math.round(item.w)}px`;
        btn.style.height = `${Math.round(item.h)}px`;
        btn.style.color = item.textColor;
        btn.style.fontSize = `${item.fontSize}px`;
        btn.style.fontFamily = fontStack;
        if (item.valign === 'bottom') btn.style.alignItems = 'flex-end';
        else if (item.valign === 'top') btn.style.alignItems = 'flex-start';
        this._applyWidgetBackground(btn, item);
        btn.addEventListener('mouseenter', () => { btn.style.color = item.textOverColor; });
        btn.addEventListener('mouseleave', () => { btn.style.color = item.textColor; });
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          this._playUiClickSound();
          if (item.kind === 'tabbutton' && item.tabsheetName && Number.isInteger(item.tabButtonIndex)) {
            this.activateTabPage(container, item.tabsheetName, item.tabButtonIndex);
          }
          if (typeof onButtonClick === 'function') onButtonClick(item, btn, e);
        });
        container.appendChild(btn);
        register(item, btn);
        continue;
      }

      if (item.kind === 'editbox' || item.kind === 'edit') {
        const input = document.createElement('input');
        input.type = item.flags.includes('password') ? 'password' : 'text';
        input.className = 'cry-ui-editbox';
        if (item.name) input.id = `cry-ui-${item.name}`;
        input.dataset.xmlWidget = item.name || '';
        input.dataset.xmlKind = item.kind;
        const maxLen = Number(item.rawNode?.attrs?.max_length);
        if (Number.isInteger(maxLen) && maxLen > 0) input.maxLength = maxLen;
        input.style.left = `${Math.round(item.x)}px`;
        input.style.top = `${Math.round(item.y)}px`;
        input.style.width = `${Math.round(item.w)}px`;
        input.style.height = `${Math.round(item.h)}px`;
        input.style.zIndex = '2';
        input.style.color = item.textColor || '#f4f0dc';
        input.style.fontSize = `${item.fontSize}px`;
        input.style.fontFamily = fontStack;
        this._applyWidgetBackground(input, item);
        container.appendChild(input);
        register(item, input);
        continue;
      }

      if (item.kind === 'slide') {
        const slider = document.createElement('input');
        slider.type = 'range';
        slider.className = 'cry-ui-xml-slider';
        if (item.name) slider.id = `cry-ui-${item.name}`;
        slider.dataset.xmlWidget = item.name || '';
        slider.dataset.xmlKind = 'slide';
        if (item.name === 'height_ruler') {
          slider.min = '85';
          slider.max = '115';
          slider.step = '1';
          slider.value = '100';
        } else {
          slider.min = '-100';
          slider.max = '100';
          slider.step = '1';
          slider.value = '0';
        }
        slider.style.left = `${Math.round(item.x)}px`;
        slider.style.top = `${Math.round(item.y)}px`;
        slider.style.width = `${Math.round(item.w)}px`;
        slider.style.height = `${Math.max(14, Math.round(item.h))}px`;
        slider.style.zIndex = '4';
        container.appendChild(slider);
        register(item, slider);
        continue;
      }

      if (item.kind === 'gauge' || item.kind === 'flygauge') {
        const wrap = document.createElement('div');
        wrap.className = 'cry-ui-skin cry-ui-xml-gauge';
        if (item.name) wrap.id = `cry-ui-${item.name}`;
        wrap.dataset.xmlWidget = item.name || '';
        wrap.dataset.xmlKind = item.kind;
        if (item.parentName) wrap.dataset.xmlParent = item.parentName;
        wrap.style.left = `${Math.round(item.x)}px`;
        wrap.style.top = `${Math.round(item.y)}px`;
        wrap.style.width = `${Math.round(item.w)}px`;
        wrap.style.height = `${Math.round(item.h)}px`;

        const fill = document.createElement('div');
        fill.className = 'cry-ui-xml-gauge-fill';
        this._applyWidgetBackground(fill, item);
        wrap.appendChild(fill);
        if (item.text) {
          this.setGaugeValue(wrap, 1, item.text);
        }
        container.appendChild(wrap);
        register(item, wrap);
        continue;
      }

      if (item.kind === 'checkbox') {
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'cry-ui-xml-checkbox';
        if (item.name) cb.id = `cry-ui-${item.name}`;
        cb.dataset.xmlWidget = item.name || '';
        cb.dataset.xmlKind = item.kind;
        cb.style.left = `${Math.round(item.x)}px`;
        cb.style.top = `${Math.round(item.y)}px`;
        cb.style.width = `${Math.round(item.w)}px`;
        cb.style.height = `${Math.round(item.h)}px`;
        container.appendChild(cb);
        register(item, cb);
        continue;
      }

      const div = document.createElement('div');
      div.className = item.kind === 'dialog_bg' ? 'cry-ui-skin cry-ui-dialog-bg' : `cry-ui-skin cry-ui-kind-${item.kind}`;
      if (item.name) div.id = `cry-ui-${item.name}`;
      div.dataset.xmlWidget = item.name || '';
      div.dataset.xmlKind = item.kind;
      if (item.parentName) div.dataset.xmlParent = item.parentName;
      div.style.left = `${Math.round(item.x)}px`;
      div.style.top = `${Math.round(item.y)}px`;
      div.style.width = `${Math.round(item.w)}px`;
      div.style.height = `${Math.round(item.h)}px`;
      if (item.kind === 'grid' || item.kind === 'listbox' || item.kind === 'combobox' || item.kind === 'itemview' || item.kind === 'staticex' || item.flags.includes('active')) {
        div.style.pointerEvents = 'auto';
      }
      this._applyWidgetBackground(div, item);
      const cleanLabel = this._cleanDisplayText(item.text);
      if (cleanLabel && item.kind !== 'grid') {
        const lbl = document.createElement('div');
        lbl.className = 'cry-ui-widget-text';
        lbl.textContent = cleanLabel;
        lbl.style.color = item.textColor;
        lbl.style.fontSize = `${item.fontSize}px`;
        lbl.style.fontFamily = fontStack;
        lbl.style.justifyContent = item.halign === 'right' ? 'flex-end' : item.halign === 'left' ? 'flex-start' : 'center';
        div.appendChild(lbl);
      }
      container.appendChild(div);
      register(item, div);
    }
    createdByName._allByName = listByName;
    return createdByName;
  }

  _makeSkinnedButton(id, text, w = 132, h = 28, onClick = null) {
    const btn = document.createElement('button');
    btn.type = 'button';
    if (id) btn.id = id;
    btn.className = 'cry-ui-panel-btn';
    btn.textContent = text;
    btn.style.fontFamily = `"${this.fontFamilyName}", "Cinzel", "Inter", sans-serif`;
    const upSkin = this._resolvePresetSkin('v4_button', 'up') || 'lobby_button_default_up';
    const overSkin = this._resolvePresetSkin('v4_button', 'over') || 'lobby_button_default_over';
    const downSkin = this._resolvePresetSkin('v4_button', 'down') || 'lobby_button_default_down';
    const upUrl = this.renderSkinDataUrl(upSkin, w, h);
    const overUrl = this.renderSkinDataUrl(overSkin, w, h) || upUrl;
    const downUrl = this.renderSkinDataUrl(downSkin, w, h) || overUrl;
    if (upUrl) {
      btn.style.backgroundImage = `url("${upUrl}")`;
      btn.style.backgroundSize = '100% 100%';
      btn.style.border = 'none';
      btn.style.backgroundColor = 'transparent';
    }
    btn.addEventListener('mouseenter', () => { if (overUrl) btn.style.backgroundImage = `url("${overUrl}")`; });
    btn.addEventListener('mouseleave', () => { if (upUrl) btn.style.backgroundImage = `url("${upUrl}")`; });
    btn.addEventListener('mousedown', () => { if (downUrl) btn.style.backgroundImage = `url("${downUrl}")`; });
    btn.addEventListener('mouseup', () => { if (overUrl || upUrl) btn.style.backgroundImage = `url("${overUrl || upUrl}")`; });
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      this._playUiClickSound();
      if (typeof onClick === 'function') onClick(e);
    });
    return btn;
  }

  handlePlayFail(ev = null) {
    if (typeof document !== 'undefined') {
      for (const id of ['cry-ui-btn-server-enter', 'cry-ui-start_button', 'cry-ui-prev_button']) {
        const el = document.getElementById(id);
        if (el) el.disabled = false;
      }
    }
    this._showServerUnavailableModal(ev?.reason ? `Falha ao conectar ao servidor do jogo (código ${ev.reason}).` : null);
  }

  _showServerUnavailableModal(customMsg = null) {
    const rawMsg = customMsg
      || this._cleanDisplayText(this.tr('STR_MSG_CANT_CONNECT_GAMESERVER'))
      || this._cleanDisplayText(this.tr('STR_LOGIN_ERROR_CONNECTION_FAIL'))
      || 'Falha ao conectar ao servidor do jogo.';
    this.showMessageBox({
      title: this._cleanDisplayText(this.tr('STR_LOBBY_SELECT__SERVER_LIST')) || 'Servidores',
      message: rawMsg
    });
  }

  _resolveServerDescription(srv) {
    const bits = Number(srv?.bits || 0);
    const isSpecial = (bits & 0x0800) !== 0;
    const key = isSpecial ? 'STR_DIALOG_SERVER_LIST_TITLE_SPECIAL_01_DESC' : 'STR_DIALOG_SERVER_LIST_TITLE_DESC';
    const localized = this._cleanDisplayText(this.tr(key));
    if (localized && localized !== key && !/^STR_/i.test(localized)) return localized;
    return isSpecial
      ? 'Um servidor cuja moeda principal é Kinah.'
      : 'Um servidor onde vários conteúdos podem ser reproduzidos.';
  }

  async renderServerSelectScreen(servers = [], meta = null) {
    if (!this.rootEl || typeof document === 'undefined') return;
    this.dismissMessageBox();
    this._currentScreenMode = 'server_select';
    this._lastServers = Array.isArray(servers) ? servers : [];
    if (meta && meta.lastServerId !== undefined) {
      this._lastServerMeta = { ...(this._lastServerMeta || {}), ...meta };
    }
    const lastServerId = Number(meta?.lastServerId ?? this._lastServerMeta?.lastServerId ?? this.protocol?.lastServerId ?? 0);
    this._lastScreenArgs = { servers: this._lastServers, meta: { lastServerId } };

    await this.wasm?.ensureClientCatalogsAsync?.();
    const screenTree = await this._ensureDialogTree('serverSelect', 'ui/ui_serverselect.xml');
    if (screenTree) await this.prepareUiAssets(screenTree);

    const vw = window.innerWidth || document.documentElement?.clientWidth || 1280;
    const vh = window.innerHeight || document.documentElement?.clientHeight || 720;
    const srvDlg = screenTree?.children?.find((d) => d.attrs?.name === 'server_select_dialog') || null;

    const wrap = document.createElement('div');
    wrap.id = 'cry-ui-server-select';
    wrap.className = 'cry-ui-dialog-layer';

    const preferredLast = lastServerId > 0 ? this._lastServers.find((s) => Number(s.id) === lastServerId && s.online) : null;
    let selectedId = (preferredLast || this._lastServers.find((s) => s.online) || this._lastServers[0])?.id ?? null;

    const tryEnterServer = (srv, triggerBtn = null) => {
      if (!srv) return;
      if (!srv.online) {
        this._showServerUnavailableModal();
        return;
      }
      if (triggerBtn) triggerBtn.disabled = true;
      this.protocol?.selectServer(srv.id);
    };

    if (srvDlg) {
      const { items } = this.resolveDialogLayout(srvDlg, vw, vh, {
        refScreenW: 1920,
        refScreenH: 1080,
        skipNames: new Set(['serverList_origin', 'security_button'])
      });
      const widgets = this._mountResolvedDialogItems(wrap, items, {
        onButtonClick: (item, btn) => {
          if (item.name === 'quit_button') {
            this.protocol?.disconnect();
            this.onReturnToLogin?.();
            if (this._lastScreenTree) this._mountLoginDom(this._lastScreenTree, true);
          } else if (item.name === 'prev_button') {
            const lastSrv = this._lastServers.find((s) => Number(s.id) === lastServerId) || this._lastServers.find((s) => s.online) || null;
            if (!lastSrv) {
              this.protocol?.disconnect();
              this.onReturnToLogin?.();
              if (this._lastScreenTree) this._mountLoginDom(this._lastScreenTree, true);
              return;
            }
            selectedId = lastSrv.id;
            tryEnterServer(lastSrv, btn);
          } else if (item.name === 'start_button' || item.action === 'next_step') {
            const curSrv = this._lastServers.find((s) => s.id === selectedId) || null;
            tryEnterServer(curSrv, btn);
          }
        }
      });

      const gridEl = widgets.get('main_grid') || widgets.get('server_grid');
      const startBtn = widgets.get('start_button');
      if (startBtn) {
        startBtn.id = 'cry-ui-btn-server-enter';
        if (selectedId == null) startBtn.disabled = true;
      }
      const prevTxt = widgets.get('create_prev_txt');
      if (prevTxt && lastServerId > 0) {
        const lbl = prevTxt.querySelector?.('.cry-ui-widget-text') || prevTxt;
        lbl.textContent = this._cleanDisplayText(this.tr('STR_LOBBY_SERVER__LAST_SERVER')) || 'Último servidor';
      }

      const cardUpSkin = this._resolvePresetSkin('origin_server_dialog', 'up', '0') || 'origin_server_up';
      const cardOverSkin = this._resolvePresetSkin('origin_server_dialog', 'over', '1') || 'origin_server_over';
      const cardSelSkin = this._resolvePresetSkin('server_seleted', 'up', '0') || 'server_seleted';
      const charInfoSkin = this._resolvePresetSkin('Server_character_info', 'up', '0') || 'v2_Server_character_info_01';
      const lastLoginText = this._cleanDisplayText(this.tr('STR_LOBBY_SERVER__LAST_LOGIN')) || 'Último login';

      if (gridEl) {
        gridEl.classList.add('cry-ui-xml-server-grid');
        const renderRows = () => {
          gridEl.innerHTML = '';
          if (this._lastServers.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'cry-ui-empty-hint';
            empty.textContent = this.tr('STR_SERVER_LIST_EMPTY') || 'Nenhum servidor informado pelo LoginServer.';
            gridEl.appendChild(empty);
            return;
          }
          for (const srv of this._lastServers) {
            const isSelected = srv.id === selectedId;
            const isLastLogin = lastServerId > 0 && Number(srv.id) === lastServerId;
            const cardMeta = this.wasm?.resolveServerCardMeta?.(srv.id);
            const srvBgPreset = cardMeta?.bgImg || 'origin_server_dialog';
            const cardSkin = this._resolvePresetSkin(srvBgPreset, 'up', '0') || cardUpSkin;
            const hoverSkin = this._resolvePresetSkin(srvBgPreset, 'over', '1') || cardOverSkin;

            const card = document.createElement('button');
            card.type = 'button';
            card.className = `cry-ui-server-card cry-ui-server-row${isSelected ? ' selected' : ''}${srv.online ? '' : ' offline'}`;
            card.dataset.serverId = String(srv.id);

            const bgUrl = cardSkin ? this.renderSkinDataUrl(cardSkin, 497, 112) : null;
            const overUrl = hoverSkin ? this.renderSkinDataUrl(hoverSkin, 497, 112) : bgUrl;
            const selFrameUrl = isSelected && cardSelSkin ? this.renderSkinDataUrl(cardSelSkin, 497, 116) : null;
            if (selFrameUrl) {
              card.style.backgroundImage = `url("${selFrameUrl}")${bgUrl ? `, url("${bgUrl}")` : ''}`;
            } else if (bgUrl) {
              card.style.backgroundImage = `url("${bgUrl}")`;
            }
            if (!isSelected && overUrl && bgUrl) {
              card.addEventListener('mouseenter', () => { card.style.backgroundImage = `url("${overUrl}")`; });
              card.addEventListener('mouseleave', () => { card.style.backgroundImage = `url("${bgUrl}")`; });
            }

            const topRow = document.createElement('div');
            topRow.className = 'cry-ui-server-card-top';
            const lastEl = document.createElement('span');
            lastEl.className = 'cry-ui-server-card-lastlogin';
            lastEl.textContent = isLastLogin ? lastLoginText : '';
            topRow.appendChild(lastEl);

            if ((Number(srv.bits) & 0x0400) !== 0) {
              const badge = document.createElement('span');
              badge.className = 'cry-ui-server-card-badge';
              badge.textContent = 'Classic 5.0';
              topRow.appendChild(badge);
            }

            const nameCol = document.createElement('div');
            nameCol.className = 'cry-ui-server-card-name';
            nameCol.textContent = srv.name || cardMeta?.name || this.wasm?.resolveServerDisplayName?.(srv.id) || String(srv.id);

            const footerRow = document.createElement('div');
            footerRow.className = 'cry-ui-server-card-footer';

            const dot = document.createElement('span');
            dot.className = `cry-ui-server-dot ${srv.online ? 'online' : 'offline'}`;
            const dotSkin = resolveServerStatusSkinName(srv);
            const dotUrl = this.renderSkinDataUrl(dotSkin, 18, 18);
            if (dotUrl) {
              dot.style.backgroundImage = `url("${dotUrl}")`;
            } else {
              dot.style.backgroundColor = !srv.online ? '#7f8791' : Number(srv.loadLevel) >= 3 ? '#d84545' : Number(srv.loadLevel) === 2 ? '#e68c32' : Number(srv.loadLevel) === 1 ? '#e2cb4b' : '#43d16f';
            }

            const descEl = document.createElement('span');
            descEl.className = 'cry-ui-server-desc';
            descEl.textContent = this._resolveServerDescription(srv);

            const charCol = document.createElement('span');
            charCol.className = 'cry-ui-server-charcount';
            const charIconUrl = charInfoSkin ? this.renderSkinDataUrl(charInfoSkin, 18, 18) : null;
            if (charIconUrl) {
              const img = document.createElement('span');
              img.style.display = 'inline-block';
              img.style.width = '16px';
              img.style.height = '16px';
              img.style.backgroundImage = `url("${charIconUrl}")`;
              img.style.backgroundSize = '100% 100%';
              charCol.appendChild(img);
            }
            const cntSpan = document.createElement('span');
            cntSpan.textContent = String(srv.charCount ?? 0);
            charCol.appendChild(cntSpan);

            footerRow.appendChild(dot);
            footerRow.appendChild(descEl);
            footerRow.appendChild(charCol);

            card.appendChild(topRow);
            card.appendChild(nameCol);
            card.appendChild(footerRow);

            card.addEventListener('click', (e) => {
              e.stopPropagation();
              selectedId = srv.id;
              if (startBtn) startBtn.disabled = false;
              renderRows();
            });
            card.addEventListener('dblclick', (e) => {
              e.stopPropagation();
              selectedId = srv.id;
              tryEnterServer(srv, startBtn);
            });
            gridEl.appendChild(card);
          }
        };
        renderRows();
      }
      wrap.tabIndex = -1;
      wrap.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && selectedId != null) {
          const curSrv = this._lastServers.find((s) => s.id === selectedId);
          e.preventDefault();
          tryEnterServer(curSrv, startBtn);
        }
      });
      this.rootEl.innerHTML = '';
      this.rootEl.style.display = 'block';
      this.rootEl.appendChild(wrap);
      return;
    }

    const panel = document.createElement('div');
    panel.className = 'cry-ui-panel cry-ui-server-panel';
    const listEl = document.createElement('div');
    listEl.id = 'cry-ui-server-list';
    listEl.className = 'cry-ui-server-list';
    if (this._lastServers.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'cry-ui-empty-hint';
      empty.textContent = this.tr('STR_SERVER_LIST_EMPTY') || 'Nenhum servidor disponível.';
      listEl.appendChild(empty);
    } else {
      for (const srv of this._lastServers) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = `cry-ui-server-card cry-ui-server-row${srv.id === selectedId ? ' selected' : ''}${srv.online ? '' : ' offline'}`;
        card.dataset.serverId = String(srv.id);
        const lastBadge = (lastServerId > 0 && Number(srv.id) === lastServerId) ? 'Último login · ' : '';
        card.textContent = `${lastBadge}${srv.name || this.wasm?.resolveServerDisplayName?.(srv.id) || String(srv.id)} (${srv.charCount ?? 0})`;
        card.addEventListener('click', () => {
          selectedId = srv.id;
          listEl.querySelectorAll('.cry-ui-server-card').forEach((r) => r.classList.remove('selected'));
          card.classList.add('selected');
        });
        card.addEventListener('dblclick', (e) => {
          e.stopPropagation();
          tryEnterServer(srv, enterBtn);
        });
        listEl.appendChild(card);
      }
    }
    const enterBtn = this._makeSkinnedButton('cry-ui-btn-server-enter', this.tr('STR_LOBBY_SERVER__START') || 'OK', 140, 28, () => {
      const curSrv = this._lastServers.find((s) => s.id === selectedId) || null;
      tryEnterServer(curSrv, enterBtn);
    });
    if (selectedId == null) enterBtn.disabled = true;
    panel.appendChild(listEl);
    panel.appendChild(enterBtn);
    wrap.appendChild(panel);
    this.rootEl.innerHTML = '';
    this.rootEl.style.display = 'block';
    this.rootEl.appendChild(wrap);
  }

  async renderCharSelectScreen(characters = []) {
    if (!this.rootEl || typeof document === 'undefined') return;
    this.dismissMessageBox();
    this._currentScreenMode = 'char_select';
    this._lastCharacters = Array.isArray(characters) ? characters : [];
    this._lastScreenArgs = { characters: this._lastCharacters };

    let validSelected = this._lastCharacters.find((c) => c.objectId === this._selectedCharObjectId);
    if (!validSelected && typeof localStorage !== 'undefined') {
      try {
        const savedId = localStorage.getItem(LAST_CHAR_STORAGE_KEY);
        if (savedId) {
          validSelected = this._lastCharacters.find((c) => String(c.objectId) === String(savedId)) || null;
        }
      } catch {}
    }
    if (!validSelected && this._lastCharacters.length > 0) {
      validSelected = [...this._lastCharacters].sort(
        (a, b) => ((Number(b.lastOnline) || 0) - (Number(a.lastOnline) || 0)) || ((Number(b.level) || 0) - (Number(a.level) || 0))
      )[0];
    }
    this._selectedCharObjectId = validSelected ? validSelected.objectId : null;
    const persistSelectedChar = (objId) => {
      if (objId == null || typeof localStorage === 'undefined') return;
      try { localStorage.setItem(LAST_CHAR_STORAGE_KEY, String(objId)); } catch {}
    };
    persistSelectedChar(this._selectedCharObjectId);
    const selChar = this._lastCharacters.find((c) => c.objectId === this._selectedCharObjectId) || null;

    if (typeof this.onEnterCharSelect === 'function') {
      this.onEnterCharSelect(this._lastCharacters, selChar || { _defaultEmpty: true, race: 0, gender: 1, classId: 1 });
    }

    await this.wasm?.ensureClientCatalogsAsync?.();
    const screenTree = await this._ensureDialogTree('charSelect', 'ui/ui_select.xml');
    if (screenTree) await this.prepareUiAssets(screenTree);

    const charLabels = new Map();
    await Promise.all(this._lastCharacters.map(async (ch) => {
      const cls = await this.wasm?.resolveClassDisplayName?.(ch.classId);
      const world = await this.wasm?.resolveWorldDisplayName?.(ch.mapId);
      charLabels.set(ch.objectId, {
        className: cls || String(ch.classId ?? ''),
        worldName: world || String(ch.mapId ?? '')
      });
    }));

    const maxSlots = Number(this.protocol?.maxCharacterSlots) || 8;
    const vw = window.innerWidth || document.documentElement?.clientWidth || 1280;
    const vh = window.innerHeight || document.documentElement?.clientHeight || 720;
    const selDlg = screenTree?.children?.find((d) => d.attrs?.name === 'select_char_dialog_new') || null;
    const returnToServersOrLogin = () => {
      this.onReturnToLogin?.();
      if (this.protocol?.phase !== 'SERVER_LIST' && this.protocol?.credentials?.username && typeof this.protocol?.returnToServerSelect === 'function') {
        Promise.resolve(this.protocol.returnToServerSelect()).catch(() => {});
      } else if (Array.isArray(this._lastServers) && this._lastServers.length > 0) {
        this.renderServerSelectScreen(this._lastServers, this._lastServerMeta);
      } else {
        this.protocol?.disconnect();
        if (this._lastScreenTree) this._mountLoginDom(this._lastScreenTree, true);
      }
    };

    if (selDlg) {
      const wrap = document.createElement('div');
      wrap.id = 'cry-ui-char-select';
      wrap.className = 'cry-ui-dialog-layer';

      const { dialogRect, items } = this.resolveDialogLayout(selDlg, vw, vh, {
        refScreenW: 1920,
        refScreenH: 1080,
        skipNames: new Set(['char_reason'])
      });
      const widgets = this._mountResolvedDialogItems(wrap, items, {
        onButtonClick: (item, btn) => {
          if (item.name === 'start_button') {
            if (this._selectedCharObjectId == null) return;
            persistSelectedChar(this._selectedCharObjectId);
            btn.disabled = true;
            const sent = this.protocol?.enterWorld(this._selectedCharObjectId);
            if (sent === false) btn.disabled = false;
          } else if (item.name === 'select_new') {
            this._openCreateCharacterModal();
          } else if (item.name === 'select_delete') {
            const ch = this._lastCharacters.find((c) => c.objectId === this._selectedCharObjectId);
            if (!ch) return;
            this.showMessageBox({
              title: this.tr('STR_LOBBY_SELECT__DELETE') || 'Delete',
              message: `${ch.name}`,
              okText: this.tr('STR_LOBBY_LOGIN__OK') || 'OK',
              onConfirm: () => this.protocol?.deleteCharacter(ch.objectId)
            });
          } else if (item.name === 'select_restore') {
            const ch = this._lastCharacters.find((c) => c.objectId === this._selectedCharObjectId);
            if (!ch) return;
            this.protocol?.restoreCharacter?.(ch.objectId);
          } else if (item.name === 'lobby_option') {
            this.onOpenOptions?.();
          } else if (item.name === 'lobby_credit') {
            this._showCreditsModal();
          } else if (item.name === 'select_server') {
            btn.disabled = true;
            returnToServersOrLogin();
          } else if (item.name === 'quit_button') {
            this.protocol?.disconnect();
            this.onReturnToLogin?.();
            if (this._lastScreenTree) this._mountLoginDom(this._lastScreenTree, true);
          }
        }
      });

      const listEl = widgets.get('char_list');
      const startBtn = widgets.get('start_button');
      const delBtn = widgets.get('select_delete');
      const restoreBtn = widgets.get('select_restore');
      if (startBtn) startBtn.id = 'cry-ui-btn-enter-world';

      const syncActionButtons = () => {
        const curSel = this._lastCharacters.find((c) => c.objectId === this._selectedCharObjectId) || null;
        const pendingDelete = Boolean(curSel && Number(curSel.deletionTime) > 0);
        if (startBtn) startBtn.disabled = !curSel || pendingDelete;
        if (delBtn) {
          delBtn.disabled = !curSel;
          delBtn.style.display = pendingDelete ? 'none' : '';
        }
        if (restoreBtn) {
          restoreBtn.disabled = !curSel;
          restoreBtn.style.display = pendingDelete ? '' : 'none';
        }
      };

      const slotUpSkin = this._resolvePresetSkin('v5_select_menu_slot', 'up');
      const slotSelSkin = this._resolvePresetSkin('v5_select_menu_selected_slot', 'up') || slotUpSkin;
      const slotInfoSkin = this._resolvePresetSkin('v5_select_Info_slot', 'up');
      const emptySlotText = this._cleanDisplayText(this.tr('STR_LOGINSTAGE_SLOT_CHARACTER_CREATE')) || 'Clique para criar um personagem.';

      if (listEl) {
        listEl.classList.add('cry-ui-xml-char-list');
        const scale = dialogRect.scale || 0.7;
        const cardH = Math.max(44, Math.round(68 * scale));

        const renderCards = () => {
          listEl.innerHTML = '';
          for (let slotIdx = 0; slotIdx < maxSlots; slotIdx++) {
            const ch = this._lastCharacters[slotIdx] || null;
            const card = document.createElement('button');
            card.type = 'button';
            card.style.height = `${cardH}px`;
            card.dataset.slotIndex = String(slotIdx);

            if (!ch) {
              card.className = 'cry-ui-char-slot empty';
              const bgUrl = slotUpSkin ? this.renderSkinDataUrl(slotUpSkin, 376, 70) : null;
              if (bgUrl) {
                card.style.backgroundImage = `url("${bgUrl}")`;
                card.style.backgroundSize = '100% 100%';
              }
              const emptyCol = document.createElement('div');
              emptyCol.className = 'cry-ui-char-slot-main';
              emptyCol.style.alignItems = 'center';
              emptyCol.textContent = emptySlotText;
              card.appendChild(emptyCol);
              card.addEventListener('click', (e) => {
                e.stopPropagation();
                this._openCreateCharacterModal();
              });
              listEl.appendChild(card);
              continue;
            }

            const isSel = ch.objectId === this._selectedCharObjectId;
            const labels = charLabels.get(ch.objectId) || {};
            card.className = `cry-ui-char-slot${isSel ? ' selected' : ''}`;
            card.dataset.objectId = String(ch.objectId);

            const skName = isSel ? slotSelSkin : slotUpSkin;
            const bgUrl = skName ? this.renderSkinDataUrl(skName, 376, 70) : null;
            if (bgUrl) {
              card.style.backgroundImage = `url("${bgUrl}")`;
              card.style.backgroundSize = '100% 100%';
            }

            const infoCol = document.createElement('div');
            infoCol.className = 'cry-ui-char-slot-info';
            if (slotInfoSkin) {
              const iUrl = this.renderSkinDataUrl(slotInfoSkin, 200, 70);
              if (iUrl) infoCol.style.backgroundImage = `url("${iUrl}")`;
            }
            infoCol.textContent = Number(ch.deletionTime) > 0
              ? 'Exclusão pendente'
              : (labels.worldName || '');

            const emblemState = resolveClassSymbolState(ch.classId);
            const emblemSkin = this._resolvePresetSkin('class_symbol', emblemState) || 'lobby_class_warrior_off';
            const emblemUrl = emblemSkin ? this.renderSkinDataUrl(emblemSkin, 42, 57) : null;
            const emblemEl = document.createElement('div');
            emblemEl.className = 'cry-ui-char-emblem';
            emblemEl.dataset.classSymbol = emblemState;
            if (emblemUrl) emblemEl.style.backgroundImage = `url("${emblemUrl}")`;

            const bodyCol = document.createElement('div');
            bodyCol.className = 'cry-ui-char-slot-main';
            const top = document.createElement('div');
            top.className = 'cry-ui-char-stat';
            top.textContent = `Lv.${ch.level || 1} ${labels.className || ''}`.trim();
            const desc = document.createElement('div');
            desc.className = 'cry-ui-char-desc';
            desc.textContent = ch.name || `#${ch.objectId}`;
            bodyCol.appendChild(top);
            bodyCol.appendChild(desc);

            card.appendChild(infoCol);
            card.appendChild(emblemEl);
            card.appendChild(bodyCol);
            card.addEventListener('click', (e) => {
              e.stopPropagation();
              this._selectedCharObjectId = ch.objectId;
              persistSelectedChar(ch.objectId);
              if (typeof this.onEnterCharSelect === 'function') {
                this.onEnterCharSelect(this._lastCharacters, ch);
              }
              renderCards();
            });
            card.addEventListener('dblclick', (e) => {
              e.stopPropagation();
              this._selectedCharObjectId = ch.objectId;
              persistSelectedChar(ch.objectId);
              if (startBtn) startBtn.disabled = true;
              const sent = this.protocol?.enterWorld(ch.objectId);
              if (sent === false && startBtn) startBtn.disabled = false;
            });
            listEl.appendChild(card);
          }
          syncActionButtons();
        };
        renderCards();
      } else {
        syncActionButtons();
      }

      const slotCounter = document.createElement('div');
      slotCounter.id = 'cry-ui-char-slot-counter';
      slotCounter.className = 'cry-ui-slot-counter';
      slotCounter.textContent = `Personagens: ${this._lastCharacters.length} / ${maxSlots}`;
      wrap.appendChild(slotCounter);

      const passkeyTriggerBtn = this._makeSkinnedButton(
        'cry-ui-btn-passkey',
        this._cleanDisplayText(this.tr('STR_SECONDPASSWORD_BUTTON_CHANGE_SECONDPASSWORD')) || 'Pino (2ª Senha)',
        150,
        28,
        () => this.openPasskeyDialog({ mode: 2 })
      );
      passkeyTriggerBtn.style.position = 'absolute';
      passkeyTriggerBtn.style.top = '50px';
      passkeyTriggerBtn.style.right = '24px';
      passkeyTriggerBtn.style.zIndex = '20';
      passkeyTriggerBtn.style.pointerEvents = 'auto';
      wrap.appendChild(passkeyTriggerBtn);

      this.rootEl.innerHTML = '';
      this.rootEl.style.display = 'block';
      this.rootEl.appendChild(wrap);
      return;
    }

    const wrap = document.createElement('div');
    wrap.id = 'cry-ui-char-select';
    wrap.className = 'cry-ui-dialog-layer';
    const panel = document.createElement('div');
    panel.className = 'cry-ui-panel cry-ui-char-panel';
    const listEl = document.createElement('div');
    listEl.id = 'cry-ui-char-list';
    listEl.className = 'cry-ui-xml-char-list';
    for (let slotIdx = 0; slotIdx < maxSlots; slotIdx++) {
      const ch = this._lastCharacters[slotIdx] || null;
      const card = document.createElement('button');
      card.type = 'button';
      card.dataset.slotIndex = String(slotIdx);
      if (!ch) {
        card.className = 'cry-ui-char-slot empty';
        card.textContent = this._cleanDisplayText(this.tr('STR_LOGINSTAGE_SLOT_CHARACTER_CREATE')) || 'Clique para criar personagem';
        card.addEventListener('click', () => this._openCreateCharacterModal());
      } else {
        const labels = charLabels.get(ch.objectId) || {};
        card.className = `cry-ui-char-slot${ch.objectId === this._selectedCharObjectId ? ' selected' : ''}`;
        card.textContent = `${ch.name} - Lv.${ch.level || 1} ${labels.className} | ${labels.worldName}`;
        card.addEventListener('click', () => { this._selectedCharObjectId = ch.objectId; });
      }
      listEl.appendChild(card);
    }
    const enterBtn = this._makeSkinnedButton('cry-ui-btn-enter-world', this.tr('STR_LOBBY_SELECT__START') || 'Start', 220, 32, () => {
      if (this._selectedCharObjectId != null) this.protocol?.enterWorld(this._selectedCharObjectId);
    });
    if (this._selectedCharObjectId == null) enterBtn.disabled = true;
    panel.appendChild(listEl);
    panel.appendChild(enterBtn);
    wrap.appendChild(panel);
    this.rootEl.innerHTML = '';
    this.rootEl.style.display = 'block';
    this.rootEl.appendChild(wrap);
  }

  handlePasskeyPrompt(ev) {
    if (!ev) return;
    if (ev.mode === 2) {
      if (!ev.wrong && Number(ev.wrongCount || 0) === 0) {
        this.dismissPasskeyDialog();
        return;
      }
      const errText = this._cleanDisplayText(this.tr('STR_SECONDPASSWORD_MSGBOX_INCORRECT_SECONDPASSWORD_CONTENT'))
        .replace('%0', String(ev.maxWrong || 5))
        .replace('%1', String(ev.wrongCount || 1))
        || `Pino incorreto (${ev.wrongCount || 1} / ${ev.maxWrong || 5}).`;
      this.openPasskeyDialog({ mode: 1, errorMessage: errText });
      return;
    }
    this.openPasskeyDialog({ mode: Number(ev.mode) || 1 });
  }

  dismissPasskeyDialog() {
    if (this._passkeyModalEl && this._passkeyModalEl.parentNode) {
      this._passkeyModalEl.parentNode.removeChild(this._passkeyModalEl);
    }
    this._passkeyModalEl = null;
  }

  async openPasskeyDialog({ mode = 1, errorMessage = '' } = {}) {
    if (typeof document === 'undefined') return null;
    this.dismissPasskeyDialog();

    const tree = await this._ensureDialogTree('secondPassword', 'ui/game/second_password_dialog.xml');
    if (tree) await this.prepareUiAssets(tree);
    const spDlg = tree?.children?.find((d) => d.attrs?.name === 'second_password_dialog') || null;

    const backdrop = document.createElement('div');
    backdrop.id = 'cry-ui-passkey-backdrop';
    backdrop.className = 'cry-ui-passkey-backdrop';

    const state = {
      mode, // 0 = register new, 1 = verify, 2 = change
      phase: 0, // 0 = first pin, 1 = confirm new / second entry
      pin1: '',
      pin2: ''
    };
    const needTwoPins = mode === 0 || mode === 2;
    const shuffledDigits = shuffleKeypadDigits();

    const submitPin = () => {
      if (state.pin1.length < 6) return;
      if (needTwoPins && state.pin2.length < 6) return;
      if (mode === 0 && state.pin1 !== state.pin2) {
        this.showMessageBox({
          title: this._cleanDisplayText(this.tr('STR_SECONDPASSWORD_REGISTER')) || 'Pino do personagem',
          message: 'Os pinos digitados não coincidem.'
        });
        state.pin1 = '';
        state.pin2 = '';
        state.phase = 0;
        refreshBoxes?.();
        return;
      }
      const txType = mode === 0 ? 0 : mode === 2 ? 2 : 3;
      this.protocol?.submitPasskey?.({
        type: txType,
        passkey: state.pin1,
        newPasskey: txType === 2 ? state.pin2 : ''
      });
    };

    let refreshBoxes = null;
    if (spDlg) {
      const box = document.createElement('div');
      box.id = 'cry-ui-passkey-dialog';
      box.className = 'cry-ui-passkey-dialog';
      const { dialogRect, items } = this.resolveDialogLayout(spDlg, 486, 243, {
        refScreenW: 486,
        refScreenH: 243
      });
      box.style.width = `${Math.round(dialogRect.w || 486)}px`;
      box.style.height = `${Math.round(dialogRect.h || 243)}px`;

      const widgets = this._mountResolvedDialogItems(box, items, {
        onButtonClick: (item) => {
          if (item.name === 'cancel') {
            this.dismissPasskeyDialog();
          } else if (item.name === 'ok') {
            submitPin();
          } else if (item.name === 'change_password') {
            this.openPasskeyDialog({ mode: 2 });
          } else if (item.name === 'num_clear') {
            if (state.phase === 1 && needTwoPins) state.pin2 = '';
            else state.pin1 = '';
            refreshBoxes();
          } else if (item.name === 'num_back') {
            if (state.phase === 1 && needTwoPins) state.pin2 = state.pin2.slice(0, -1);
            else state.pin1 = state.pin1.slice(0, -1);
            refreshBoxes();
          } else if (/^num([0-9])$/.test(item.name)) {
            const idx = Number(item.name.slice(3));
            const digit = shuffledDigits[idx] ?? String(idx);
            if (state.phase === 1 && needTwoPins) {
              if (state.pin2.length < 8) state.pin2 += digit;
            } else {
              if (state.pin1.length < 8) state.pin1 += digit;
            }
            refreshBoxes();
          }
        }
      });

      for (let i = 0; i <= 9; i++) {
        const numBtn = widgets.get(`num${i}`);
        if (numBtn) {
          numBtn.textContent = shuffledDigits[i];
          numBtn.dataset.passkeyDigit = shuffledDigits[i];
        }
      }
      const descEl = widgets.get('description');
      if (descEl) {
        const key = mode === 0 ? 'STR_SECONDPASSWORD_REGISTER_CONTENT' : mode === 2 ? 'STR_SECONDPASSWORD_CHANGE_SECONDPASSWORD_CONTENT' : 'STR_SECONDPASSWORD_CHECK_CONTENT';
        descEl.textContent = errorMessage || this._cleanDisplayText(this.tr(key)) || 'Use o teclado virtual para inserir seu pino (6 a 8 dígitos).';
      }
      const n1 = widgets.get('name1');
      if (n1) n1.textContent = this._cleanDisplayText(this.tr(mode === 2 ? 'STR_SECONDPASSWORD_ENTER_OLD_SECONDPASSWORD_CONFIRM' : 'STR_SECONDPASSWORD_ENTER_SECONDPASSWORD')) || 'Pino';
      const n2 = widgets.get('name2');
      if (n2) {
        n2.textContent = this._cleanDisplayText(this.tr(mode === 2 ? 'STR_SECONDPASSWORD_ENTER_NEW_SECONDPASSWORD' : 'STR_SECONDPASSWORD_ENTER_SECONDPASSWORD_CONFIRM')) || 'Confirmar';
        if (!needTwoPins) n2.style.display = 'none';
      }
      for (let k = 1; k <= 8; k++) {
        const b1 = widgets.get(`password1_${k}`);
        const b2 = widgets.get(`password2_${k}`);
        if (b1) {
          b1.readOnly = true;
          b1.addEventListener('click', () => { state.phase = 0; refreshBoxes(); });
        }
        if (b2) {
          b2.readOnly = true;
          if (!needTwoPins) b2.style.display = 'none';
          b2.addEventListener('click', () => { state.phase = 1; refreshBoxes(); });
        }
      }
      const okBtn = widgets.get('ok');
      refreshBoxes = () => {
        for (let k = 1; k <= 8; k++) {
          const b1 = widgets.get(`password1_${k}`);
          const b2 = widgets.get(`password2_${k}`);
          if (b1) b1.value = k <= state.pin1.length ? '*' : '';
          if (b2) b2.value = k <= state.pin2.length ? '*' : '';
        }
        if (okBtn) {
          okBtn.disabled = state.pin1.length < 6 || (needTwoPins && state.pin2.length < 6);
        }
      };
      refreshBoxes();
      backdrop.appendChild(box);
    } else {
      const box = document.createElement('div');
      box.id = 'cry-ui-passkey-dialog';
      box.className = 'cry-ui-msgbox cry-ui-passkey-dialog';
      box.style.width = '400px';
      box.style.padding = '14px';
      const ttl = document.createElement('div');
      ttl.className = 'cry-ui-msgbox-title';
      ttl.textContent = this._cleanDisplayText(this.tr('STR_SECONDPASSWORD_CHECK')) || 'Pino do personagem (6-8 dígitos)';
      const pinDisp = document.createElement('input');
      pinDisp.id = 'cry-ui-passkey-display';
      pinDisp.type = 'password';
      pinDisp.readOnly = true;
      pinDisp.className = 'cry-ui-editbox cry-ui-passkey-pin-dot';
      pinDisp.style.position = 'static';
      pinDisp.style.width = '100%';
      pinDisp.style.height = '28px';
      const padGrid = document.createElement('div');
      padGrid.style.display = 'grid';
      padGrid.style.gridTemplateColumns = 'repeat(3, 1fr)';
      padGrid.style.gap = '6px';
      padGrid.style.margin = '10px 0';
      const okBtn = this._makeSkinnedButton('cry-ui-ok', 'OK', 96, 26, submitPin);
      refreshBoxes = () => {
        pinDisp.value = state.pin1;
        okBtn.disabled = state.pin1.length < 6;
      };
      for (const d of shuffledDigits) {
        const b = this._makeSkinnedButton(`cry-ui-num-${d}`, d, 80, 28, () => {
          if (state.pin1.length < 8) state.pin1 += d;
          refreshBoxes();
        });
        b.dataset.passkeyDigit = d;
        padGrid.appendChild(b);
      }
      const clrBtn = this._makeSkinnedButton('cry-ui-num_clear', 'Limpar', 80, 28, () => { state.pin1 = ''; refreshBoxes(); });
      const bspBtn = this._makeSkinnedButton('cry-ui-num_back', 'Apagar', 80, 28, () => { state.pin1 = state.pin1.slice(0, -1); refreshBoxes(); });
      padGrid.appendChild(clrBtn);
      padGrid.appendChild(bspBtn);
      const actRow = document.createElement('div');
      actRow.style.display = 'flex';
      actRow.style.gap = '8px';
      actRow.style.justifyContent = 'flex-end';
      const cancelBtn = this._makeSkinnedButton('cry-ui-cancel', 'Cancelar', 96, 26, () => this.dismissPasskeyDialog());
      actRow.appendChild(okBtn);
      actRow.appendChild(cancelBtn);
      box.appendChild(ttl);
      if (errorMessage) {
        const err = document.createElement('div');
        err.className = 'cry-ui-msgbox-body';
        err.textContent = errorMessage;
        box.appendChild(err);
      }
      box.appendChild(pinDisp);
      box.appendChild(padGrid);
      box.appendChild(actRow);
      refreshBoxes();
      backdrop.appendChild(box);
    }

    const parent = this.rootEl || document.body;
    parent.appendChild(backdrop);
    this._passkeyModalEl = backdrop;
    return backdrop;
  }

  handleNicknameCheck(ev) {
    if (!ev) return;
    const ok = Boolean(ev.available || ev.code === 0);
    const candidate = this._lastCheckedNickname || '';
    const msg = ok
      ? `${candidate ? candidate + ': ' : ''}Nome disponível para criação.`
      : (this._cleanDisplayText(this.tr('STR_MSG_CHARACTER_NAME_EXIST')) || 'Nome indisponível ou já utilizado.');
    this.showMessageBox({
      title: this._cleanDisplayText(this.tr('STR_LOBBY_CREATE__CUSTOM_NAME_CHECK')) || 'Verificar Nome',
      message: msg
    });
  }

  _createDefaultAppearanceState() {
    return {
      voice: 0,
      skinRGB: 0xFFDFC4B4,
      hairRGB: 0xFF3A2820,
      eyeRGB: 0xFF446688,
      lipRGB: 0xFFB56969,
      face: 1,
      hair: 1,
      tattoo: 0,
      faceContour: 0,
      expression: 0,
      faceExpression: 0,
      sliders: new Array(49).fill(0),
      height: 1.0,
      heightPercent: 100
    };
  }

  async _openCreateCharacterModal() {
    if (typeof document === 'undefined' || !this.rootEl) return;
    this.dismissMessageBox();
    this._createWizardState = {
      step: 1,
      race: 0,
      classId: 1,
      gender: 1,
      charName: '',
      skillVideoIdx: 0,
      armorMode: 'light',
      appearance: this._createDefaultAppearanceState()
    };
    await this._renderCreateWizardStep(1);
  }

  async _renderCreateWizardStep(step = 1) {
    if (!this.rootEl || typeof document === 'undefined') return;
    this.dismissMessageBox();
    this._currentScreenMode = 'char_create';
    const state = (this._createWizardState ||= {
      step: 1, race: 0, classId: 1, gender: 1, charName: '', skillVideoIdx: 0, armorMode: 'light',
      appearance: this._createDefaultAppearanceState()
    });
    if (!state.appearance) state.appearance = this._createDefaultAppearanceState();
    state.step = step;
    this._lastScreenArgs = { createStep: step };

    await this.wasm?.ensureClientCatalogsAsync?.();
    const createTree = await this._ensureDialogTree('charCreate', 'ui/ui_create.xml');
    if (createTree) await this.prepareUiAssets(createTree);

    const dialogName = step === 1
      ? 'create_race_dialog'
      : step === 2
        ? 'create_class_dialog'
        : 'create_char_dialog';
    const dlgNode = createTree?.children?.find((d) => d.attrs?.name === dialogName) || null;
    if (!dlgNode) {
      return this._renderCreateFallbackModal();
    }

    if (typeof this.onEnterCharSelect === 'function') {
      this.onEnterCharSelect(this._lastCharacters || [], {
        _isCreate: true,
        race: state.race,
        gender: state.gender,
        classId: state.classId,
        name: state.charName || '',
        appearance: state.appearance,
        _armorMode: state.armorMode || 'light'
      });
    }

    const vw = window.innerWidth || document.documentElement?.clientWidth || 1280;
    const vh = window.innerHeight || document.documentElement?.clientHeight || 720;
    const skipNames = step === 2
      ? new Set(['class_skilllist_btn', 'class_stat_graph', 'info_grid'])
      : step === 3
        ? new Set(['__saveload_buttons__', 'npc_custom', 'custom_preset'])
        : null;

    const wrap = document.createElement('div');
    wrap.id = 'cry-ui-char-create';
    wrap.className = 'cry-ui-dialog-layer cry-ui-create-layer';
    wrap.dataset.createStep = String(step);

    const CREATE_CLASS_BTN_MAP = {
      class_1: 1,
      class_2: 2,
      class_3: 4,
      class_4: 5,
      class_5: 7,
      class_6: 8,
      class_7: 10,
      class_8: 11,
      class_9: 13,
      class_10: 16,
      class_11: 19,
      class_12: 22,
      class_13: 25,
      class_14: 20
    };

    const { items } = this.resolveDialogLayout(dlgNode, vw, vh, {
      refScreenW: 1920,
      refScreenH: 1080,
      skipNames
    });

    let previewEls = null;
    const syncWizardHighlights = (widgets) => {
      if (step === 1) {
        const lBtn = widgets.get('create_race_light');
        const dBtn = widgets.get('create_race_dark');
        lBtn?.classList?.toggle?.('selected', state.race === 0);
        dBtn?.classList?.toggle?.('selected', state.race === 1);
      } else if (step === 2) {
        for (const [btnName, cid] of Object.entries(CREATE_CLASS_BTN_MAP)) {
          widgets.get(btnName)?.classList?.toggle?.('selected', state.classId === cid);
        }
        widgets.get('Lobby_men_button')?.classList?.toggle?.('selected', state.gender === 0);
        widgets.get('Lobby_women_button')?.classList?.toggle?.('selected', state.gender === 1);
        const clsTitle = widgets.get('class_name_detail');
        const resolvedName = this.wasm?.resolveClassDisplayNameSync?.(state.classId) || String(state.classId);
        if (clsTitle) {
          const lbl = clsTitle.querySelector?.('.cry-ui-widget-text');
          if (lbl) lbl.textContent = resolvedName;
          else clsTitle.textContent = resolvedName;
        }
        if (previewEls) {
          previewEls.titleEl.textContent = resolvedName;
          const clsInfo = this.wasm?._classInfoMap?.get?.(Number(state.classId));
          const infoByName = clsInfo?.className ? this.wasm?._classInfoByName?.get?.(String(clsInfo.className).toLowerCase()) : null;
          const rawDesc = infoByName?.descRaw ? this._cleanDisplayText(this.tr(infoByName.descRaw)) : '';
          previewEls.descEl.textContent = rawDesc || `Prévia de habilidades da classe ${resolvedName}.`;
          const videos = getClassSkillVideos(state.classId);
          const vIdx = Math.max(0, Math.min(videos.length - 1, Number(state.skillVideoIdx) || 0));
          const activeVid = videos[vIdx];
          if (activeVid && previewEls.videoEl.dataset.activeFile !== activeVid.filename) {
            previewEls.videoEl.dataset.activeFile = activeVid.filename;
            previewEls.videoEl.src = activeVid.url;
            previewEls.videoEl.play?.().catch(() => {});
          }
          previewEls.tabBtns.forEach((tb, idx) => {
            tb.classList.toggle('active', idx === vIdx);
          });
        }
      }
    };

    let widgetsRef = null;
    const submitCreateFromXml = (nextBtn = null) => {
      const nameInput = widgetsRef?.get('char_name');
      const charName = String(nameInput?.value ?? state.charName ?? '').trim();
      state.charName = charName;
      if (charName.length < 2) {
        this.showMessageBox({
          title: this.tr('STR_LOBBY_SELECT__CREATE_CHARACTER') || 'Criar Personagem',
          message: this.tr('STR_MSG_INVALID_CHAR_NAME') || 'Nome do personagem inválido (mínimo 2 caracteres).'
        });
        return;
      }
      if (nextBtn) nextBtn.disabled = true;
      this.protocol?.createCharacter({
        charName,
        race: state.race,
        classId: state.classId,
        gender: state.gender,
        heightPercent: state.appearance?.heightPercent || 100,
        appearance: state.appearance
      });
    };

    const widgets = this._mountResolvedDialogItems(wrap, items, {
      onButtonClick: (item, btn) => {
        if (step === 1) {
          if (item.name === 'create_race_light') {
            state.race = 0;
            syncWizardHighlights(widgets);
            this.onEnterCharSelect?.(this._lastCharacters || [], { _isCreate: true, race: 0, gender: state.gender, classId: state.classId, appearance: state.appearance });
            return;
          }
          if (item.name === 'create_race_dark') {
            state.race = 1;
            syncWizardHighlights(widgets);
            this.onEnterCharSelect?.(this._lastCharacters || [], { _isCreate: true, race: 1, gender: state.gender, classId: state.classId, appearance: state.appearance });
            return;
          }
          if (item.name === 'next_button') {
            this._renderCreateWizardStep(2);
            return;
          }
          if (item.name === 'prev_button' || item.name === 'quit_button') {
            this.renderCharSelectScreen(this.protocol?.characters || []);
            return;
          }
        } else if (step === 2) {
          if (item.name in CREATE_CLASS_BTN_MAP) {
            state.classId = CREATE_CLASS_BTN_MAP[item.name];
            state.skillVideoIdx = 0;
            syncWizardHighlights(widgets);
            this.onEnterCharSelect?.(this._lastCharacters || [], { _isCreate: true, race: state.race, gender: state.gender, classId: state.classId, appearance: state.appearance });
            return;
          }
          if (item.name === 'Lobby_men_button' || item.name === 'Lobby_women_button') {
            state.gender = item.name === 'Lobby_men_button' ? 0 : 1;
            syncWizardHighlights(widgets);
            this.onEnterCharSelect?.(this._lastCharacters || [], { _isCreate: true, race: state.race, gender: state.gender, classId: state.classId, appearance: state.appearance });
            return;
          }
          if (item.name === 'next_button') {
            this._renderCreateWizardStep(3);
            return;
          }
          if (item.name === 'prev_button') {
            this._renderCreateWizardStep(1);
            return;
          }
          if (item.name === 'quit_button') {
            this.renderCharSelectScreen(this.protocol?.characters || []);
            return;
          }
        } else if (step === 3) {
          if (item.name === 'next_button') {
            submitCreateFromXml(btn);
            return;
          }
          if (item.name === 'check_name') {
            const nameInput = widgets.get('char_name');
            const candidate = String(nameInput?.value ?? '').trim();
            const valid = /^[A-Za-zÀ-ÿ]{2,16}$/.test(candidate);
            if (!valid) {
              this.showMessageBox({
                title: this.tr('STR_LOBBY_CREATE__CUSTOM_NAME_CHECK') || 'Verificar Nome',
                message: this.tr('STR_MSG_INVALID_CHAR_NAME') || 'Nome inválido: utilize apenas 2 a 16 letras.'
              });
              return;
            }
            this._lastCheckedNickname = candidate;
            if (!this.protocol?.checkNickname?.(candidate)) {
              this.showMessageBox({
                title: this.tr('STR_LOBBY_CREATE__CUSTOM_NAME_CHECK') || 'Verificar Nome',
                message: `${candidate}: formato válido para o servidor.`
              });
            }
            return;
          }
          if (item.name === 'prev_button') {
            state.charName = widgets.get('char_name')?.value || state.charName;
            this._renderCreateWizardStep(2);
            return;
          }
          if (item.name === 'quit_button') {
            this.renderCharSelectScreen(this.protocol?.characters || []);
            return;
          }
        }
      }
    });
    widgetsRef = widgets;

    if (step === 3) {
      await this._wireCharCreateStep3Controls({ state, widgets });
    }

    if (step === 1) {
      const resolveRaceLabel = (keys, fallback) => {
        for (const k of keys) {
          const val = this._cleanDisplayText(this.tr(k));
          if (val) return val;
        }
        return fallback;
      };
      const elyosTitle = resolveRaceLabel(['STR_RACE_ELYOS', 'STR_LIGHT_RACE', 'STR_COMMON__LIGHT_RACE'], 'Elyos');
      const asmoTitle = resolveRaceLabel(['STR_RACE_ASMODIAN', 'STR_DARK_RACE', 'STR_COMMON__DARK_RACE'], 'Asmodian');
      const mountRaceOverlay = (targetEl, titleText, subText, cls) => {
        if (!targetEl || typeof document === 'undefined') return;
        const card = document.createElement('div');
        card.className = `cry-ui-race-badge ${cls}`;
        const nameEl = document.createElement('div');
        nameEl.className = 'cry-ui-race-name';
        nameEl.textContent = titleText;
        const subEl = document.createElement('div');
        subEl.className = 'cry-ui-race-sub';
        subEl.textContent = subText;
        card.appendChild(nameEl);
        card.appendChild(subEl);
        targetEl.appendChild(card);
      };
      const lBtn = widgets.get('create_race_light');
      const dBtn = widgets.get('create_race_dark');
      mountRaceOverlay(widgets.get('htmlview_race_light') || lBtn, elyosTitle, 'Filhos da Luz · Santuário', 'cry-ui-race-elyos');
      mountRaceOverlay(widgets.get('htmlview_race_dark') || dBtn, asmoTitle, 'Filhos das Trevas · Pandaemônio', 'cry-ui-race-asmo');
      if (lBtn) lBtn.addEventListener('dblclick', (e) => { e.stopPropagation(); state.race = 0; this._renderCreateWizardStep(2); });
      if (dBtn) dBtn.addEventListener('dblclick', (e) => { e.stopPropagation(); state.race = 1; this._renderCreateWizardStep(2); });
    } else if (step === 2) {
      const menBtn = widgets.get('Lobby_men_button');
      const womenBtn = widgets.get('Lobby_women_button');
      if (menBtn) { menBtn.title = 'Masculino'; menBtn.textContent = ''; }
      if (womenBtn) { womenBtn.title = 'Feminino'; womenBtn.textContent = ''; }

      let detailHost = widgets.get('htmlview_class_detail') || widgets.get('class_desc');
      if (!detailHost && typeof document !== 'undefined') {
        detailHost = document.createElement('div');
        detailHost.id = 'cry-ui-htmlview_class_detail';
        detailHost.style.position = 'absolute';
        detailHost.style.right = '24px';
        detailHost.style.top = '160px';
        detailHost.style.width = '400px';
        detailHost.style.zIndex = '5';
        wrap.appendChild(detailHost);
      }
      if (detailHost && typeof document !== 'undefined') {
        const rawW = parseFloat(detailHost.style.width);
        const boxW = Math.min(Math.max(Number.isFinite(rawW) && rawW > 0 ? rawW : 320, 290), Math.max(260, vw - 24));
        const rawLeft = parseFloat(detailHost.style.left);
        if (Number.isFinite(rawLeft)) {
          const clampedLeft = Math.max(12, Math.min(vw - boxW - 12, rawLeft));
          detailHost.style.left = `${Math.round(clampedLeft)}px`;
        }
        detailHost.style.width = `${Math.round(boxW)}px`;
        const rawH = parseFloat(detailHost.style.height);
        const boxH = Math.max(Number.isFinite(rawH) ? rawH : 0, 285);
        const rawTop = parseFloat(detailHost.style.top);
        if (Number.isFinite(rawTop)) {
          const clampedTop = Math.max(12, Math.min(Math.max(12, vh - boxH - 12), rawTop));
          detailHost.style.top = `${Math.round(clampedTop)}px`;
          if (!Number.isFinite(rawH) || rawH < boxH) detailHost.style.height = `${Math.round(boxH)}px`;
        }
        const previewBox = document.createElement('div');
        previewBox.id = 'cry-ui-skill-preview-box';
        previewBox.className = 'cry-ui-skill-preview-box';

        const hdr = document.createElement('div');
        hdr.className = 'cry-ui-skill-preview-header';
        const titleEl = document.createElement('div');
        titleEl.className = 'cry-ui-skill-preview-title';
        hdr.appendChild(titleEl);

        const descEl = document.createElement('div');
        descEl.className = 'cry-ui-skill-preview-desc';

        const videoEl = document.createElement('video');
        videoEl.id = 'cry-ui-class-skill-video';
        videoEl.className = 'cry-ui-skill-video';
        videoEl.autoplay = true;
        videoEl.muted = true;
        videoEl.loop = true;
        videoEl.playsInline = true;
        videoEl.controls = true;
        videoEl.preload = 'metadata';

        const tabRow = document.createElement('div');
        tabRow.className = 'cry-ui-skill-tabs';
        const tabBtns = [0, 1, 2].map((idx) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'cry-ui-skill-tab';
          b.textContent = `Skill ${idx + 1}`;
          b.addEventListener('click', (e) => {
            e.stopPropagation();
            state.skillVideoIdx = idx;
            syncWizardHighlights(widgets);
          });
          tabRow.appendChild(b);
          return b;
        });

        previewBox.appendChild(hdr);
        previewBox.appendChild(descEl);
        previewBox.appendChild(videoEl);
        previewBox.appendChild(tabRow);
        detailHost.innerHTML = '';
        detailHost.style.pointerEvents = 'auto';
        detailHost.appendChild(previewBox);
        previewEls = { titleEl, descEl, videoEl, tabBtns };
      }
    } else if (step === 3) {
      const nameInput = widgets.get('char_name');
      if (nameInput) {
        nameInput.maxLength = 16;
        nameInput.autocomplete = 'off';
        nameInput.value = state.charName || '';
        nameInput.placeholder = this.tr('STR_LOBBY_CREATE__CUSTOM_NAME') || 'Nome';
        nameInput.addEventListener('input', () => { state.charName = nameInput.value; });
        nameInput.addEventListener('keydown', (e) => {
          e.stopPropagation();
          if (e.key === 'Enter') {
            submitCreateFromXml(widgets.get('next_button'));
          }
        });
      }
    }

    syncWizardHighlights(widgets);
    this.rootEl.innerHTML = '';
    this.rootEl.style.display = 'block';
    this.rootEl.appendChild(wrap);
    if (step === 3) {
      widgets.get('char_name')?.focus?.();
    }
  }

  async _wireCharCreateStep3Controls({ state, widgets }) {
    const app = state.appearance;
    const code = `${Number(state.race) === 1 ? 'd' : 'l'}${Number(state.gender) === 0 ? 'm' : 'f'}`;
    const createCatalog = await this.wasm?.loadCreateInfosAsync?.().catch(() => null);
    const info = createCatalog?.[code] || {
      hairCount: 30, faceCount: 25, feature1Count: 7, feature2Count: 14, bumpCount: 5, expressionCount: 7, voiceCount: 4,
      hairColors: [[36, 28, 24], [85, 54, 51], [160, 120, 74], [222, 188, 126], [190, 90, 78], [130, 82, 130], [72, 114, 152], [95, 82, 112], [220, 224, 232], [255, 255, 255]],
      skinColors: [[240, 220, 215], [248, 218, 209], [238, 198, 193], [223, 196, 180], [204, 168, 146], [182, 144, 122], [156, 118, 98], [207, 219, 234], [176, 188, 210], [140, 148, 174]],
      eyeColors: [[76, 62, 52], [116, 92, 68], [68, 102, 136], [88, 138, 116], [148, 118, 64], [142, 78, 142], [178, 72, 82], [166, 130, 192], [110, 146, 198], [200, 192, 170]],
      lipColors: [[181, 105, 105], [209, 132, 132], [232, 148, 156], [184, 72, 84], [146, 56, 66], [218, 142, 120], [236, 182, 170], [158, 152, 184], [138, 112, 142], [196, 98, 126]]
    };

    const pushPreview = () => {
      const previewPayload = {
        _isCreate: true,
        race: state.race,
        gender: state.gender,
        classId: state.classId,
        name: state.charName || '',
        appearance: app,
        _armorMode: state.armorMode || 'light'
      };
      if (typeof this.onUpdateCharPreview === 'function') {
        this.onUpdateCharPreview(previewPayload);
      } else {
        this.onEnterCharSelect?.(this._lastCharacters || [], previewPayload);
      }
    };

    const setStaticLabel = (wName, txt) => {
      const el = widgets.get(wName);
      if (!el) return;
      const inner = el.querySelector?.('.cry-ui-widget-text') || el;
      inner.textContent = String(txt);
    };

    const syncLabelsAndSliders = () => {
      const f1Val = Number(app.expression ?? app.sliders?.[2] ?? 0);
      const f2Val = Number(app.tattoo ?? app.sliders?.[0] ?? 0);
      const bumpVal = Number(app.faceContour ?? app.sliders?.[1] ?? 0);
      setStaticLabel('hair_name', `Cabelo ${Number(app.hair ?? 1)} / ${info.hairCount}`);
      setStaticLabel('face_name', `Rosto ${Number(app.face ?? 1)} / ${info.faceCount}`);
      setStaticLabel('feature1_name', `Decor ${f1Val + 1} / ${info.feature1Count}`);
      setStaticLabel('feature2_name', `Tattoo ${f2Val + 1} / ${info.feature2Count}`);
      setStaticLabel('bump_name', `Contorno ${bumpVal + 1} / ${info.bumpCount}`);
      setStaticLabel('voice_name', `Voz ${Number(app.voice || 0) + 1} / ${info.voiceCount}`);

      const hSlider = widgets.get('height_ruler');
      if (hSlider) hSlider.value = String(Math.round((Number(app.height) || 1.0) * 100));

      const sliderMap = this.wasm?.constructor?.APPEARANCE_SLIDER_BYTE_MAP || {};
      for (const [wName, byteIdx] of Object.entries(sliderMap)) {
        if (!/^create_slide_/i.test(wName)) continue;
        const sl = widgets.get(wName);
        if (!sl) continue;
        const rawByte = Number(app.sliders?.[byteIdx] || 0) & 0xFF;
        const signed = rawByte > 127 ? rawByte - 256 : rawByte;
        sl.value = String(Math.max(-100, Math.min(100, signed)));
      }
    };

    const bindCycle = (prevName, nextName, getter, setter, maxVal, minVal = 1) => {
      const span = Math.max(1, maxVal - minVal + 1);
      const stepBy = (delta) => {
        const cur = Number(getter()) || minVal;
        const next = minVal + ((((cur - minVal + delta) % span) + span) % span);
        setter(next);
        syncLabelsAndSliders();
        pushPreview();
      };
      widgets.get(prevName)?.addEventListener('click', (e) => { e.stopPropagation(); stepBy(-1); });
      widgets.get(nextName)?.addEventListener('click', (e) => { e.stopPropagation(); stepBy(1); });
    };

    bindCycle('hair_prev', 'hair_next', () => app.hair, (v) => { app.hair = v; }, info.hairCount, 1);
    bindCycle('face_prev', 'face_next', () => app.face, (v) => { app.face = v; }, info.faceCount, 1);
    bindCycle('feature1_prev', 'feature1_next', () => app.expression, (v) => {
      app.expression = v;
      app.sliders[2] = v & 0xFF;
    }, Math.max(1, info.feature1Count - 1), 0);
    bindCycle('feature2_prev', 'feature2_next', () => app.tattoo, (v) => {
      app.tattoo = v;
      app.sliders[0] = v & 0xFF;
    }, Math.max(1, info.feature2Count - 1), 0);
    bindCycle('bump_prev', 'bump_next', () => app.faceContour, (v) => {
      app.faceContour = v;
      app.sliders[1] = v & 0xFF;
    }, Math.max(1, info.bumpCount - 1), 0);
    bindCycle('voice_prev', 'voice_next', () => app.voice, (v) => { app.voice = v; }, Math.max(0, info.voiceCount - 1), 0);

    widgets.get('voice_listen')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.wasm?.playVoicePreviewAsync?.({ race: state.race, gender: state.gender, classId: state.classId, voiceIdx: app.voice || 0 }).catch(() => {});
    });

    const wirePalette = (prefix, fieldKey, pickerWidgetName, palette) => {
      const pickerHost = widgets.get(pickerWidgetName);
      let pickerInput = null;
      if (pickerHost) {
        pickerInput = document.createElement('input');
        pickerInput.type = 'color';
        pickerInput.className = 'cry-ui-color-picker';
        pickerInput.value = aionColorToCssHex(app[fieldKey]);
        pickerInput.addEventListener('input', () => {
          const rgbInt = packRgbBytesToAionColor([
            parseInt(pickerInput.value.slice(1, 3), 16),
            parseInt(pickerInput.value.slice(3, 5), 16),
            parseInt(pickerInput.value.slice(5, 7), 16)
          ]);
          app[fieldKey] = rgbInt;
          pushPreview();
        });
        pickerHost.innerHTML = '';
        pickerHost.style.pointerEvents = 'auto';
        pickerHost.appendChild(pickerInput);
      }

      const swatchBtns = [];
      for (let i = 1; i <= 10; i++) {
        const w = widgets.get(`${prefix}_${String(i).padStart(2, '0')}`);
        const rgb = palette[(i - 1) % palette.length] || [223, 196, 180];
        if (!w) continue;
        w.classList.add('cry-ui-color-swatch');
        w.style.backgroundImage = 'none';
        w.style.backgroundColor = `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
        const colInt = packRgbBytesToAionColor(rgb);
        w.addEventListener('click', (e) => {
          e.stopPropagation();
          app[fieldKey] = colInt;
          if (pickerInput) pickerInput.value = aionColorToCssHex(colInt);
          swatchBtns.forEach((b) => b.classList.remove('selected'));
          w.classList.add('selected');
          pushPreview();
        });
        swatchBtns.push(w);
      }
    };

    wirePalette('hair_color', 'hairRGB', 'color_select_hair', info.hairColors);
    wirePalette('eye_color', 'eyeRGB', 'color_select_eye', info.eyeColors);
    wirePalette('lip_color', 'lipRGB', 'color_select_lip', info.lipColors);
    wirePalette('skin_color', 'skinRGB', 'color_select_skin', info.skinColors);

    const hSlider = widgets.get('height_ruler');
    if (hSlider) {
      hSlider.addEventListener('input', () => {
        const pct = Math.max(85, Math.min(115, Number(hSlider.value) || 100));
        app.heightPercent = pct;
        app.height = pct * 0.01;
        pushPreview();
      });
    }

    const sliderMap = this.wasm?.constructor?.APPEARANCE_SLIDER_BYTE_MAP || {};
    for (const [wName, byteIdx] of Object.entries(sliderMap)) {
      if (!/^create_slide_/i.test(wName)) continue;
      const sl = widgets.get(wName);
      if (!sl) continue;
      sl.addEventListener('input', () => {
        const val = Math.max(-100, Math.min(100, Number(sl.value) || 0));
        app.sliders[byteIdx] = (val < 0 ? (256 + val) : val) & 0xFF;
      });
    }

    widgets.get('create_head_basic_random')?.addEventListener('click', (e) => {
      e.stopPropagation();
      app.hair = 1 + Math.floor(Math.random() * info.hairCount);
      app.face = 1 + Math.floor(Math.random() * info.faceCount);
      app.hairRGB = packRgbBytesToAionColor(info.hairColors[Math.floor(Math.random() * info.hairColors.length)]);
      app.skinRGB = packRgbBytesToAionColor(info.skinColors[Math.floor(Math.random() * info.skinColors.length)]);
      app.eyeRGB = packRgbBytesToAionColor(info.eyeColors[Math.floor(Math.random() * info.eyeColors.length)]);
      app.lipRGB = packRgbBytesToAionColor(info.lipColors[Math.floor(Math.random() * info.lipColors.length)]);
      syncLabelsAndSliders();
      pushPreview();
    });

    const randomizeSliders = (prefixRegex) => {
      for (const [wName, byteIdx] of Object.entries(sliderMap)) {
        if (!prefixRegex.test(wName)) continue;
        const val = Math.floor(Math.random() * 121) - 60;
        app.sliders[byteIdx] = (val < 0 ? (256 + val) : val) & 0xFF;
      }
      if (/body/.test(prefixRegex.source)) {
        const pct = 90 + Math.floor(Math.random() * 22);
        app.heightPercent = pct;
        app.height = pct * 0.01;
      }
      syncLabelsAndSliders();
      pushPreview();
    };
    const resetSliders = (prefixRegex, resetHeight = false) => {
      for (const [wName, byteIdx] of Object.entries(sliderMap)) {
        if (prefixRegex.test(wName)) app.sliders[byteIdx] = 0;
      }
      if (resetHeight) {
        app.heightPercent = 100;
        app.height = 1.0;
      }
      syncLabelsAndSliders();
      pushPreview();
    };

    widgets.get('create_head_detail_random')?.addEventListener('click', (e) => { e.stopPropagation(); randomizeSliders(/^create_slide_head_|^create_slide_body_13$/); });
    widgets.get('create_head_detail_reset')?.addEventListener('click', (e) => { e.stopPropagation(); resetSliders(/^create_slide_head_|^create_slide_body_13$/, false); });
    widgets.get('create_body_detail_random')?.addEventListener('click', (e) => { e.stopPropagation(); randomizeSliders(/^create_slide_body_/); });
    widgets.get('create_body_detail_reset')?.addEventListener('click', (e) => { e.stopPropagation(); resetSliders(/^create_slide_body_/, true); });

    for (const armorKind of ['armor_light', 'armor_normal', 'armor_heavy']) {
      widgets.get(armorKind)?.addEventListener('click', (e) => {
        e.stopPropagation();
        state.armorMode = armorKind.replace('armor_', '');
        pushPreview();
      });
    }

    const featured = await this.wasm?.listFeaturedPresetsAsync?.(code).catch(() => []) || [];
    const presetButtons = [];
    for (let i = 1; i <= 12; i++) {
      const btn = widgets.get(`preset_btn_${String(i).padStart(3, '0')}`);
      if (!btn) continue;
      btn.classList.add('cry-ui-preset-thumb');
      const fp = featured[i - 1];
      if (!fp) {
        btn.style.display = 'none';
        continue;
      }
      const pSkin = this._resolvePresetSkin(fp.widgetPreset, 'up') || fp.widgetPreset;
      const pUrl = pSkin ? this.renderSkinDataUrl(pSkin, 105, 211) : null;
      if (pUrl) {
        btn.style.backgroundImage = `url("${pUrl}")`;
        btn.style.backgroundSize = '100% 100%';
      } else {
        btn.textContent = fp.preset;
      }
      btn.title = fp.preset;
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        presetButtons.forEach((b) => b.classList.remove('selected'));
        btn.classList.add('selected');
        const loaded = await this.wasm?.loadCustomPresetAsync?.(fp.preset).catch(() => null);
        if (loaded) {
          Object.assign(app, {
            face: loaded.face || 1,
            hair: loaded.hair || 1,
            skinRGB: loaded.skinRGB || app.skinRGB,
            hairRGB: loaded.hairRGB || app.hairRGB,
            eyeRGB: loaded.eyeRGB || app.eyeRGB,
            lipRGB: loaded.lipRGB || app.lipRGB,
            sliders: Array.isArray(loaded.sliders) ? loaded.sliders : app.sliders,
            height: loaded.height || 1.0,
            heightPercent: Math.round((loaded.height || 1.0) * 100)
          });
          syncLabelsAndSliders();
          pushPreview();
        }
      });
      presetButtons.push(btn);
    }

    syncLabelsAndSliders();
  }

  _renderCreateFallbackModal() {
    if (typeof document === 'undefined') return;
    const candidateIds = [1, 2, 4, 5, 7, 8, 10, 11, 13, 16, 19, 20, 22, 25];
    const classOptionsHtml = candidateIds
      .map((cid) => {
        const label = this.wasm?.resolveClassDisplayNameSync?.(cid);
        if (!label || label === String(cid) || /^STR_/i.test(label)) return null;
        return `<option value="${cid}">${label}</option>`;
      })
      .filter(Boolean)
      .join('');

    const parent = this.rootEl || document.body;
    const backdrop = document.createElement('div');
    backdrop.id = 'cry-ui-msgbox-backdrop';
    backdrop.className = 'cry-ui-msgbox-backdrop';

    const box = document.createElement('div');
    box.className = 'cry-ui-msgbox cry-ui-create-modal';
    box.style.width = '406px';
    box.style.fontFamily = `"${this.fontFamilyName}", "Cinzel", "Inter", sans-serif`;

    const title = document.createElement('div');
    title.className = 'cry-ui-msgbox-title';
    title.textContent = this.tr('STR_LOBBY_SELECT__CREATE_CHARACTER') || 'Create Character';

    const form = document.createElement('div');
    form.className = 'cry-ui-create-form';
    form.innerHTML = `
      <label class="cry-ui-field"><span>${this.tr('STR_LOBBY_CREATE__CHAR_NAME') || 'Name'}</span><input id="cry-create-name" type="text" maxlength="16" autocomplete="off" /></label>
      <label class="cry-ui-field"><span>${this.tr('STR_LOBBY_CREATE__RACE') || 'Race'}</span><select id="cry-create-race"><option value="0">${this.tr('STR_COMMON__LIGHT_RACE') || 'Elyos'}</option><option value="1">${this.tr('STR_COMMON__DARK_RACE') || 'Asmodian'}</option></select></label>
      <label class="cry-ui-field"><span>${this.tr('STR_LOBBY_CREATE__CLASS') || 'Class'}</span><select id="cry-create-class">${classOptionsHtml}</select></label>
      <label class="cry-ui-field"><span>${this.tr('STR_LOBBY_CREATE__GENDER') || 'Gender'}</span><select id="cry-create-gender"><option value="1">${this.tr('STR_COMMON__FEMALE') || 'F'}</option><option value="0">${this.tr('STR_COMMON__MALE') || 'M'}</option></select></label>
    `;
    form.addEventListener('keydown', (e) => e.stopPropagation());

    const btnRow = document.createElement('div');
    btnRow.className = 'cry-ui-panel-actions';
    const cancelBtn = this._makeSkinnedButton('cry-create-cancel', this.tr('STR_COMMON__CANCEL') || 'Cancel', 110, 28, () => this.dismissMessageBox());
    const confirmBtn = this._makeSkinnedButton('cry-create-confirm', this.tr('STR_LOBBY_CREATE__CUSTOM_CREATE') || 'OK', 120, 28, () => {
      const charName = form.querySelector('#cry-create-name')?.value?.trim() || '';
      const race = Number(form.querySelector('#cry-create-race')?.value || 0);
      const classId = Number(form.querySelector('#cry-create-class')?.value || 1);
      const gender = Number(form.querySelector('#cry-create-gender')?.value ?? 1);
      if (charName.length < 2) return;
      confirmBtn.disabled = true;
      this.protocol?.createCharacter({ charName, race, classId, gender });
    });
    btnRow.appendChild(cancelBtn);
    btnRow.appendChild(confirmBtn);

    box.appendChild(title);
    box.appendChild(form);
    box.appendChild(btnRow);
    backdrop.appendChild(box);
    parent.appendChild(backdrop);
    this._activeModalEl = backdrop;
    form.querySelector('#cry-create-name')?.focus();
  }

  handleCreateCharacterResult(ev) {
    if (!ev) return;
    if (ev.code === 0) {
      if (ev.character?.objectId) {
        this._selectedCharObjectId = ev.character.objectId;
      }
      this.dismissMessageBox();
      this.renderCharSelectScreen(this.protocol?.characters || []);
      return;
    }
    if (typeof document !== 'undefined') {
      for (const id of ['cry-ui-next_button', 'cry-create-confirm']) {
        const el = document.getElementById(id);
        if (el) el.disabled = false;
      }
    }
    const errKeyByCode = {
      4: 'STR_CREATE_CHAR_ONLY_MSG',
      5: 'STR_MSG_INVALID_CHAR_NAME',
      9: 'STR_MSG_BANNED_CHAR_NAME',
      10: 'STR_MSG_CHARACTER_NAME_EXIST',
      11: 'STR_MSG_CHARACTER_NAME_EXIST',
      20: 'STR_CANT_GOTO_CREATE_CHAR'
    };
    const key = errKeyByCode[Number(ev.code)] || 'STR_CANT_GOTO_CREATE_CHAR';
    const localized = this.tr(key);
    const msg = (localized && localized !== key) ? localized : `Error #${ev.code ?? '?'}`;
    this.showMessageBox({
      title: this.tr('STR_LOBBY_SELECT__CREATE_CHARACTER') || 'Create',
      message: msg
    });
  }

  handleDeleteCharacterResult(ev) {
    if (!ev) return;
    this.renderCharSelectScreen(this.protocol?.characters || []);
  }

  async renderInWorldHud(spawnEv = null, stats = null) {
    if (!this.rootEl || typeof document === 'undefined') return;
    this.dismissMessageBox();
    this._currentScreenMode = 'in_world';
    this._lastScreenArgs = { spawnEv, stats };

    await this.wasm?.ensureClientCatalogsAsync?.();
    const ch = this.protocol?.selectedChar || {};
    const worldId = spawnEv?.worldId || ch.mapId || 0;
    const zoneName = (await this.wasm?.resolveWorldDisplayName?.(worldId)) || (worldId ? String(worldId) : '');

    // Prefer Classic 5.0 game_hud_s2 dialogs, falling back to game_hud_s1
    const pickDlg = async (key, name) => {
      const s2 = await this._ensureDialogTree(key, `ui/game_hud_s2/${name}.xml`);
      if (s2) return s2;
      return this._ensureDialogTree(key, `ui/game_hud_s1/${name}.xml`);
    };

    const [basicTree, expTree, radarTree, quickbarTree, startTree, chatTree, targetTree] = await Promise.all([
      pickDlg('basicStatus', 'basic_status_dialog'),
      pickDlg('expBar', 'exp_bar_dialog'),
      pickDlg('radarDialog', 'radar_dialog'),
      pickDlg('quickbarDialog', 'quickbar_dialog'),
      pickDlg('startDialog', 'start_dialog'),
      this._ensureDialogTree('chatDialog', 'ui/game/chat_dialog.xml'),
      this._ensureDialogTree('targetDialog', 'ui/game/target_dialog.xml')
    ]);
    for (const t of [basicTree, expTree, radarTree, quickbarTree, startTree, chatTree, targetTree]) {
      if (t) await this.prepareUiAssets(t);
    }

    const hud = document.createElement('div');
    hud.id = 'cry-ui-inworld-hud';
    hud.className = 'cry-ui-hud';

    const vw = window.innerWidth || document.documentElement?.clientWidth || 1280;
    const vh = window.innerHeight || document.documentElement?.clientHeight || 720;

    const mountTree = (tree, { skipNames = null, onButtonClick = null, forceHAlign = null, forceVAlign = null, leftOffset = 0, topOffset = 0, bottomOffset = 0, rightOffset = 0 } = {}) => {
      const dlg = tree?.tag === 'Dialog' ? tree : tree?.children?.find((c) => c.tag === 'Dialog');
      if (!dlg) return { wrap: null, widgets: new Map(), dialogRect: { x: 0, y: 0, w: 0, h: 0, scale: 1 } };
      const layer = document.createElement('div');
      layer.className = 'cry-ui-hud-dialog';
      layer.dataset.xmlDialog = dlg.attrs?.name || '';
      const { dialogRect, items } = this.resolveDialogLayout(dlg, vw, vh, {
        refScreenW: 1920,
        refScreenH: 1080,
        skipNames,
        hudDock: true,
        forceHAlign,
        forceVAlign,
        leftOffset,
        topOffset,
        bottomOffset,
        rightOffset
      });
      const widgets = this._mountResolvedDialogItems(layer, items, { onButtonClick });
      hud.appendChild(layer);
      return { wrap: layer, widgets, dialogRect };
    };

    // 1. Basic Status Dialog (Character Unit Frame: Level, HP, MP, DP gauges from XML)
    const basicRes = mountTree(basicTree, {
      skipNames: new Set(['sp_gauge_bg', 'sp_gauge', 'ep_gauge_bg', 'ep_gauge', 'dp_level'])
    });
    const basicW = basicRes.widgets;
    for (const dpKey of ['dp_gauge_1', 'dp_gauge_2', 'dp_gauge_3']) {
      const dpEl = basicW.get(dpKey);
      if (dpEl) this.setGaugeValue(dpEl, 0, null);
    }
    const lvlEl = basicW.get('level');
    if (lvlEl) {
      const txtNode = lvlEl.querySelector?.('.cry-ui-widget-text');
      const lvStr = String(stats?.level || ch.level || 1);
      if (txtNode) {
        txtNode.textContent = lvStr;
        txtNode.style.justifyContent = 'center';
        txtNode.style.color = '#f6e7b8';
        txtNode.style.fontWeight = '700';
      } else {
        lvlEl.textContent = lvStr;
        lvlEl.style.display = 'flex';
        lvlEl.style.alignItems = 'center';
        lvlEl.style.justifyContent = 'center';
        lvlEl.style.color = '#f6e7b8';
        lvlEl.style.fontWeight = '700';
      }
    }

    // 2. Exp Bar Dialog (bottom full-width XML gauge)
    const expRes = mountTree(expTree, { skipNames: new Set(['reward_prototype']) });
    const tempExpGaugeEl = expRes.widgets.get('temp_exp_gauge') || null;
    if (tempExpGaugeEl) this.setGaugeValue(tempExpGaugeEl, 0, null);
    const expGaugeEl = expRes.widgets.get('exp_gauge') || null;
    if (expGaugeEl) this.setGaugeValue(expGaugeEl, 0, null);

    // 3. Quickbar Dialog (12 XML itemview slots docked above exp_bar_dialog + Quickbars 1-4 radial CDs)
    mountTree(quickbarTree, { bottomOffset: 10 });
    this._mountEtapa6CombatHud(hud);
    this._mountEtapa7DockAndTracker(hud, { worldId, zoneName });

    // 4. Radar Dialog (Top-right compass + subzone_text + fly_gauge + time_text)
    const radarRes = mountTree(radarTree);
    let radarHostEl = radarRes.widgets.get('radar') || radarRes.wrap || null;
    if (!radarHostEl && typeof document !== 'undefined') {
      const fallbackRadar = document.createElement('div');
      fallbackRadar.className = 'cry-ui-radar-host';
      fallbackRadar.style.position = 'fixed';
      fallbackRadar.style.top = '14px';
      fallbackRadar.style.right = '14px';
      fallbackRadar.style.width = '132px';
      fallbackRadar.style.height = '132px';
      hud.appendChild(fallbackRadar);
      radarHostEl = fallbackRadar;
    }
    if (radarHostEl && typeof document !== 'undefined') {
      const radar = this._getMapRadar();
      radar.currentWorldId = Number(worldId) || 0;
      radar.currentZoneName = zoneName || '';
      radar.attachToRadarContainer(radarRes.wrap || radarHostEl, radarRes.widgets.get('radar') || radarHostEl);
      if (worldId > 0) {
        Promise.resolve(this.wasm?.resolveWorldLevelName?.(worldId))
          .then((lvl) => radar.ensureZoneMapLoadedAsync(worldId, lvl || ''))
          .catch(() => {});
      }
    }
    const flyGauge2El = radarRes.widgets.get('fly_gauge02') || null;
    if (flyGauge2El) this.setGaugeValue(flyGauge2El, 0, null);
    const subzoneEl = radarRes.widgets.get('subzone_text') || null;
    if (subzoneEl) {
      const tEl = subzoneEl.querySelector?.('.cry-ui-widget-text');
      if (tEl) {
        tEl.textContent = zoneName;
        tEl.style.justifyContent = 'flex-start';
        tEl.style.whiteSpace = 'nowrap';
      } else {
        subzoneEl.textContent = zoneName;
        subzoneEl.style.display = 'flex';
        subzoneEl.style.alignItems = 'center';
        subzoneEl.style.justifyContent = 'flex-start';
        subzoneEl.style.whiteSpace = 'nowrap';
        subzoneEl.style.overflow = 'hidden';
        subzoneEl.style.color = '#f3eedc';
        subzoneEl.style.fontSize = '12px';
        subzoneEl.style.fontFamily = `"${this.fontFamilyName}", "Cinzel", "Inter", sans-serif`;
      }
    }
    const timeTextEl = radarRes.widgets.get('time_text') || null;
    if (timeTextEl) {
      timeTextEl.style.display = 'flex';
      timeTextEl.style.alignItems = 'center';
      timeTextEl.style.justifyContent = 'center';
      timeTextEl.style.whiteSpace = 'nowrap';
    }

    // 5. Start Dialog (Bottom-right XML menu dock, filtering duplicate overlay state buttons)
    mountTree(startTree, {
      skipNames: new Set(['etc_full_mail', 'etc_shugo_mail', 'etc_express_mail', 'etc_indun_reg', 'etc_indun_wait', 'etc_gatha', 'etc_dailyquest']),
      onButtonClick: (item) => {
        if (item.name === 'default_game_menu' || item.name === 'start_button') {
          this.showMessageBox({
            title: this.tr('STR_LOBBY_SELECT__TITLE') || 'Personagens',
            message: this.tr('STR_LOBBY_LOGIN__QUIT') || 'Encerrar sessão atual e retornar?',
            okText: this.tr('STR_LOBBY_LOGIN__OK') || 'OK',
            onConfirm: () => {
              this.protocol?.disconnect();
              this.onReturnToLogin?.();
              if (this._lastScreenTree) this._mountLoginDom(this._lastScreenTree, true);
            }
          });
        }
      }
    });

    // 6. Target Dialog (mounted hidden initially; activates ONLY the matching container e.g. container1)
    const targetRes = mountTree(targetTree, {
      skipNames: new Set(['container2', 'container3', 'container4', 'container5', 'container6'])
    });
    if (targetRes.wrap) {
      targetRes.wrap.id = 'cry-ui-target-dialog';
      targetRes.wrap.style.display = 'none';
    }

    // 7. Chat Dialog (XML tabsheet + tabbuttons + server chat stream + chat input)
    let activeChannel = 0;
    const chatRes = mountTree(chatTree, {
      skipNames: new Set(['ch_tab_2', 'ch_tab_3', 'ch_tab_4', 'ch_tab_5', 'ch_tab_6', 'ch_tabpage_2', 'ch_tabpage_3', 'ch_tabpage_4', 'ch_tabpage_5', 'ch_tabpage_6']),
      forceHAlign: 'left',
      forceVAlign: 'bottom',
      bottomOffset: 58,
      leftOffset: 8,
      onButtonClick: (item) => {
        const m = /^ch_tab_(\d+)$/.exec(item.name || '');
        if (m) {
          activeChannel = Number(m[1]) || 0;
          this._activeChatTab = activeChannel;
          if (chatRes.wrap) {
            this.activateTabPage(chatRes.wrap, 'chat_tabframe', activeChannel);
          }
        }
      }
    });
    const chatTab0 = chatRes.widgets.get('ch_tab_0');
    const chatTab1 = chatRes.widgets.get('ch_tab_1');
    if (chatTab0) {
      chatTab0.textContent = this._cleanDisplayText(this.tr('STR_CHAT_DIALOG__CHAT_TABFRAME_CH_TAB_0')) || 'Todos';
      chatTab0.style.width = '52px';
    }
    if (chatTab1) {
      const combatLbl = this._cleanDisplayText(this.tr('STR_CHAT_GROUP_COMBAT')) || 'Combate';
      chatTab1.textContent = combatLbl;
      const tab0Left = parseFloat(chatTab0?.style?.left || '42') || 42;
      chatTab1.style.left = `${Math.round(tab0Left + 56)}px`;
      chatTab1.style.width = '68px';
    }
    let chatLog = null;
    if (chatRes.wrap) {
      const tabPageEl = chatRes.widgets.get('ch_tabpage_0') || chatRes.wrap;
      const chatHost = document.createElement('div');
      chatHost.className = 'cry-ui-chat-host';
      chatHost.style.position = 'absolute';
      chatHost.style.left = tabPageEl.style.left || '0px';
      chatHost.style.top = tabPageEl.style.top || '26px';
      chatHost.style.width = tabPageEl.style.width || '390px';
      chatHost.style.height = tabPageEl.style.height || '126px';
      chatHost.style.pointerEvents = 'auto';

      const logHost = document.createElement('div');
      logHost.id = 'cry-ui-chat-log';
      logHost.className = 'cry-ui-chat-log cry-ui-xml-chat-log';
      chatHost.appendChild(logHost);
      chatLog = logHost;

      const chatInput = document.createElement('input');
      chatInput.id = 'cry-ui-chat-input';
      chatInput.type = 'text';
      chatInput.className = 'cry-ui-chat-input';
      chatInput.placeholder = this.tr('STR_CHAT_DIALOG__CHAT_TABFRAME_CH_TAB_0') || 'Chat';
      chatInput.style.fontFamily = `"${this.fontFamilyName}", "Cinzel", "Inter", sans-serif`;
      chatInput.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          const msg = chatInput.value.trim();
          if (msg) {
            if (/^\/(invite|convidar)\s+(.+)$/i.test(msg)) {
              const nm = msg.replace(/^\/(invite|convidar)\s+/i, '').trim();
              this.protocol?.sendInviteToGroup?.(nm, 0);
            } else if (/^\/(alliance|alianca)\s+(.+)$/i.test(msg)) {
              const nm = msg.replace(/^\/(alliance|alianca)\s+/i, '').trim();
              this.protocol?.sendInviteToGroup?.(nm, 12);
            } else if (/^\/(friend|amigo)\s+(.+)$/i.test(msg)) {
              const nm = msg.replace(/^\/(friend|amigo)\s+/i, '').trim();
              this.protocol?.sendFriendAdd?.(nm, '');
            } else if (/^\/(channel|trade|lfg)\s+(.+)$/i.test(msg) && this.protocol?.chatChannels?.size > 0) {
              const body = msg.replace(/^\/(channel|trade|lfg)\s+/i, '').trim();
              const firstChan = this.protocol.chatChannels.keys().next().value;
              this.protocol.sendChannelChatMessage?.(firstChan, body);
            } else {
              this.protocol?.sendChat(msg, activeChannel);
            }
            chatInput.value = '';
          }
          this.scene?.canvas?.focus?.();
        }
      });
      chatHost.appendChild(chatInput);
      chatRes.wrap.appendChild(chatHost);
    }

    this.rootEl.innerHTML = '';
    this.rootEl.style.display = 'block';
    this.rootEl.appendChild(hud);

    this._hudWidgets = {
      hud,
      zoneName,
      lvlEl,
      hpGaugeEl: basicW.get('hp_gauge') || null,
      mpGaugeEl: basicW.get('mp_gauge') || null,
      dpGauge1El: basicW.get('dp_gauge_1') || null,
      dpGauge2El: basicW.get('dp_gauge_2') || null,
      dpGauge3El: basicW.get('dp_gauge_3') || null,
      dpTextEl: basicW.get('dp_gauge_text') || null,
      expGaugeEl,
      subzoneEl,
      timeTextEl,
      flyGaugeEl: radarRes.widgets.get('fly_gauge01') || null,
      targetWrap: targetRes.wrap,
      targetNameEl: targetRes.widgets.get('name') || null,
      targetLvlEl: targetRes.widgets.get('level') || null,
      targetHpGaugeEl: targetRes.widgets.get('hp_gauge') || null,
      targetDistEl: targetRes.widgets.get('target_dist') || null,
      chatLog
    };

    if (spawnEv) this.updateWorldCoords(spawnEv.x || 0, spawnEv.y || 0, spawnEv.z || 0);
    if (stats) this.updatePlayerStats(stats);
    this._refreshQuickbarSlots();
  }

  _initQuickbarsState() {
    if (this._quickbars) return;
    const makeRow = () => new Array(12).fill(null);
    this._quickbars = [makeRow(), makeRow(), makeRow(), makeRow()];
    this._quickbars[0][0] = { type: 'attack', label: 'Atq', skillId: 0, range: 4 };
    this._skillCooldowns = new Map();
    this._activeChainProcs = [];
    this._chainProcExpiresAt = 0;
    this._activeCastState = null;
    this._playerBuffs = [];
    this._targetBuffs = [];
  }

  _mountEtapa6CombatHud(hud = this.rootEl) {
    if (!hud) return;
    this._initQuickbarsState();
    const qbDock = document.createElement('div');
    qbDock.id = 'cry-ui-quickbars';
    qbDock.className = 'cry-ui-quickbars-dock';
    const keyLabels = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '='];
    const barDefs = [
      { idx: 2, prefix: 'C-', cls: 'cry-ui-qb-row secondary' },
      { idx: 1, prefix: 'A-', cls: 'cry-ui-qb-row secondary' },
      { idx: 0, prefix: '', cls: 'cry-ui-qb-row' }
    ];
    const slotEls = [[], [], [], []];
    for (const bd of barDefs) {
      const row = document.createElement('div');
      row.className = bd.cls;
      for (let si = 0; si < 12; si++) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cry-ui-qb-slot';
        if (btn.dataset) {
          btn.dataset.bar = String(bd.idx);
          btn.dataset.slot = String(si);
        }

        const hk = document.createElement('span');
        hk.className = 'cry-ui-qb-hotkey';
        hk.textContent = `${bd.prefix}${keyLabels[si]}`;
        const lbl = document.createElement('span');
        lbl.className = 'cry-ui-qb-label';
        const cd = document.createElement('span');
        cd.className = 'cry-ui-qb-cd-sweep';

        btn.appendChild(hk);
        btn.appendChild(lbl);
        btn.appendChild(cd);
        btn.addEventListener('click', () => this.triggerQuickbarSlot(bd.idx, si));
        row.appendChild(btn);
        slotEls[bd.idx][si] = { btn, lbl, cd };
      }
      qbDock.appendChild(row);
    }
    hud.appendChild(qbDock);

    const castWrap = document.createElement('div');
    castWrap.id = 'cry-ui-castbar';
    castWrap.className = 'cry-ui-castbar-wrap';
    const castText = document.createElement('div');
    castText.className = 'cry-ui-castbar-text';
    const castNameEl = document.createElement('span');
    castNameEl.id = 'cry-ui-cast-name';
    castNameEl.textContent = 'Conjuração';
    const castTimeEl = document.createElement('span');
    castTimeEl.id = 'cry-ui-cast-time';
    castTimeEl.textContent = '0.0s';
    castText.appendChild(castNameEl);
    castText.appendChild(castTimeEl);
    const castTrack = document.createElement('div');
    castTrack.className = 'cry-ui-castbar-track';
    const castFillEl = document.createElement('div');
    castFillEl.id = 'cry-ui-cast-fill';
    castFillEl.className = 'cry-ui-castbar-fill';
    castTrack.appendChild(castFillEl);
    castWrap.appendChild(castText);
    castWrap.appendChild(castTrack);
    hud.appendChild(castWrap);

    const chainPopup = document.createElement('div');
    chainPopup.id = 'cry-ui-chain-popup';
    chainPopup.className = 'cry-ui-chain-popup';
    hud.appendChild(chainPopup);

    const buffStrip = document.createElement('div');
    buffStrip.id = 'cry-ui-buff-strip';
    buffStrip.className = 'cry-ui-buff-strip';
    hud.appendChild(buffStrip);

    const targetBuffStrip = document.createElement('div');
    targetBuffStrip.id = 'cry-ui-target-buff-strip';
    targetBuffStrip.className = 'cry-ui-target-buff-strip';
    hud.appendChild(targetBuffStrip);

    this._combatHud = {
      slotEls,
      castWrap,
      castNameEl: castWrap.querySelector?.('#cry-ui-cast-name') || null,
      castTimeEl: castWrap.querySelector?.('#cry-ui-cast-time') || null,
      castFillEl: castWrap.querySelector?.('#cry-ui-cast-fill') || null,
      chainPopup,
      buffStrip,
      targetBuffStrip
    };

    if (!this._combatHotkeysBound && typeof window !== 'undefined') {
      this._combatHotkeysBound = true;
      const codeToSlot = new Map([
        ['Digit1', 0], ['Digit2', 1], ['Digit3', 2], ['Digit4', 3],
        ['Digit5', 4], ['Digit6', 5], ['Digit7', 6], ['Digit8', 7],
        ['Digit9', 8], ['Digit0', 9], ['Minus', 10], ['Equal', 11]
      ]);
      window.addEventListener('keydown', (e) => {
        if (this._currentScreenMode !== 'in_world') return;
        const tag = String(e.target?.tagName || '').toUpperCase();
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        if (e.code === 'Tab') {
          e.preventDefault();
          this.onNextTargetRequested?.();
          return;
        }
        if (e.code === 'KeyI' || e.code === 'KeyB') {
          e.preventDefault();
          this.toggleInventoryWindow();
          return;
        }
        if (e.code === 'KeyP') {
          e.preventDefault();
          this.toggleProfileWindow();
          return;
        }
        if (e.code === 'KeyK') {
          e.preventDefault();
          this.toggleSkillbookWindow();
          return;
        }
        if (e.code === 'KeyJ') {
          e.preventDefault();
          this.toggleQuestWindow();
          return;
        }
        if (e.code === 'KeyM') {
          e.preventDefault();
          this.toggleWorldMapWindow();
          return;
        }
        if (e.code === 'KeyG') {
          e.preventDefault();
          this.toggleLegionWindow();
          return;
        }
        if (e.code === 'KeyV') {
          e.preventDefault();
          this.toggleFriendsWindow();
          return;
        }
        if (e.code === 'KeyN') {
          e.preventDefault();
          this.toggleBrokerWindow();
          return;
        }
        if (e.code === 'KeyF') {
          const tgtId = Number(this.protocol?.selectedTarget?.objectId || this.scene?.selectedTargetObjectId || 0);
          if (tgtId > 0) {
            e.preventDefault();
            this._interactWithTarget(this.protocol?.selectedTarget || { objectId: tgtId });
          }
          return;
        }
        if (e.code === 'Escape') {
          if (this.scene?.activeCutscene?.canSkip) {
            e.preventDefault();
            this.scene.stopCryMovieCutscene(true);
            return;
          }
          this.closeAllGameplayWindows();
          return;
        }
        if ((e.code === 'KeyQ' || e.code === 'BracketRight') && this._activeChainProcs?.length > 0) {
          e.preventDefault();
          this.triggerChainProc(0);
          return;
        }
        const slotIdx = codeToSlot.get(e.code);
        if (slotIdx !== undefined) {
          const barIdx = e.ctrlKey ? 2 : (e.altKey ? 1 : 0);
          if (barIdx > 0) e.preventDefault();
          this.triggerQuickbarSlot(barIdx, slotIdx);
        }
      });
    }

    if (this._combatTickTimer) clearInterval(this._combatTickTimer);
    this._combatTickTimer = setInterval(() => this._tickCombatHud(), 100);
    if (this._combatTickTimer.unref) this._combatTickTimer.unref();
  }

  _refreshQuickbarSlots() {
    this._initQuickbarsState();
    if (!this._combatHud?.slotEls) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const tgt = this.protocol?.selectedTarget;
    let targetDist = NaN;
    if (tgt && this.scene?.charPos) {
      targetDist = Math.hypot((Number(tgt.x) || 0) - this.scene.charPos[0], -(Number(tgt.y) || 0) - this.scene.charPos[2]);
    }
    const chainSkillIds = new Set((this._activeChainProcs || []).map((c) => Number(c.skillId)));

    for (let bi = 0; bi < 3; bi++) {
      for (let si = 0; si < 12; si++) {
        const ui = this._combatHud.slotEls[bi]?.[si];
        if (!ui) continue;
        const entry = this._quickbars[bi][si];
        if (!entry) {
          ui.lbl.textContent = '';
          ui.cd.style.display = 'none';
          ui.btn.classList?.remove?.('active-proc', 'out-of-range');
          continue;
        }
        ui.lbl.textContent = entry.shortLabel || entry.label || `#${entry.skillId}`;
        ui.btn.title = entry.label || '';
        const outRange = Number.isFinite(targetDist) && Number(entry.range) > 0 && targetDist > Number(entry.range);
        ui.btn.classList?.toggle?.('out-of-range', outRange);
        ui.btn.classList?.toggle?.('active-proc', entry.skillId > 0 && chainSkillIds.has(Number(entry.skillId)));

        const cdInfo = entry.skillId ? this._skillCooldowns?.get(Number(entry.skillId)) : null;
        if (cdInfo && cdInfo.endMs > now) {
          const remMs = cdInfo.endMs - now;
          const totalMs = Math.max(1000, cdInfo.totalMs || 5000);
          const pct = Math.min(100, Math.max(0, (remMs / totalMs) * 100));
          const deg = Math.round((pct / 100) * 360);
          ui.cd.style.display = 'flex';
          ui.cd.style.background = `conic-gradient(rgba(4, 8, 16, 0.78) ${deg}deg, rgba(4, 8, 16, 0.08) ${deg}deg)`;
          ui.cd.textContent = remMs >= 1000 ? String(Math.ceil(remMs / 1000)) : (remMs / 1000).toFixed(1);
        } else {
          ui.cd.style.display = 'none';
        }
      }
    }
  }

  _tickCombatHud() {
    if (this._currentScreenMode !== 'in_world') return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this._refreshQuickbarSlots();
    if (this._mapRadar && (this._mapRadar.radarCanvas || this._mapRadar.isFullMapOpen)) {
      const worldId = Number(this._lastScreenArgs?.spawnEv?.worldId || this.protocol?.selectedChar?.mapId || this._mapRadar.currentWorldId || 0);
      const ents = this.scene?._lastRemoteEntities || this.wasm?.getWorldEntities?.()?.entities || [];
      this._mapRadar.renderRadarFrame({
        worldId,
        playerPos: this.scene?.charPos || [0, 0, 0],
        playerYawDeg: this.scene?.charYawDeg ?? this.scene?.azimuth ?? 0,
        entities: ents,
        nearbyQuests: this.protocol?.nearbyQuests,
        activeQuests: this.protocol?.activeQuests
      });
    }

    if (this._activeChainProcs?.length > 0 && this._chainProcExpiresAt > 0 && now >= this._chainProcExpiresAt) {
      this.clearChainSkillProc();
    }

    if (this._activeCastState && this._combatHud?.castWrap) {
      const elapsed = Math.max(0, now - this._activeCastState.startMs);
      const dur = Math.max(1, this._activeCastState.durationMs);
      const frac = Math.min(1, elapsed / dur);
      if (this._combatHud.castFillEl) this._combatHud.castFillEl.style.width = `${Math.round(frac * 100)}%`;
      if (this._combatHud.castTimeEl) this._combatHud.castTimeEl.textContent = `${Math.max(0, (dur - elapsed) / 1000).toFixed(1)}s`;
      if (frac >= 1) {
        this._combatHud.castWrap.style.display = 'none';
        this._activeCastState = null;
      }
    }
  }

  setSkillList(evOrSkills) {
    this._initQuickbarsState();
    const list = Array.isArray(evOrSkills) ? evOrSkills : (evOrSkills?.skills || []);
    const assigned = new Set();
    for (const row of this._quickbars) {
      for (const s of row) {
        if (s?.skillId) assigned.add(Number(s.skillId));
      }
    }

    let nextIdx = 1;
    for (const sk of list) {
      const sid = Number(sk.skillId || 0);
      if (!sid || assigned.has(sid)) continue;
      const tpl = this.wasm?.lookupSkillById?.(sid) || null;
      const isPassive = tpl && /passive/i.test(String(tpl.activationAttribute || ''));
      if (isPassive) continue;

      const labelRaw = (tpl?.desc && this.wasm?.lookupString?.(tpl.desc)) || tpl?.name || `Skill ${sid}`;
      const cleanLabel = this._cleanDisplayText(labelRaw) || `Skill ${sid}`;
      const entry = {
        type: 'skill',
        skillId: sid,
        level: Number(sk.level || 1),
        label: cleanLabel,
        shortLabel: cleanLabel.slice(0, 6),
        range: Number(tpl?.firstTargetValidDistance || 25) || 25,
        targetType: /point/i.test(String(tpl?.firstTarget || '')) ? 1 : 0,
        chainCategory: tpl?.chainCategory || ''
      };
      while (nextIdx < 36) {
        const b = Math.floor(nextIdx / 12);
        const s = nextIdx % 12;
        if (!this._quickbars[b][s]) {
          this._quickbars[b][s] = entry;
          assigned.add(sid);
          break;
        }
        nextIdx++;
      }
    }
    this._refreshQuickbarSlots();
  }

  handleSkillCooldowns(evOrList) {
    this._initQuickbarsState();
    const list = Array.isArray(evOrList) ? evOrList : (evOrList?.cooldowns || []);
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    for (const cd of list) {
      const sid = Number(cd.skillId || 0);
      if (!sid) continue;
      const remMs = (Number(cd.remainingSec || 0) * 1000) || Number(cd.cooldownMs || 0);
      if (remMs > 0) {
        this._skillCooldowns.set(sid, { endMs: now + remMs, totalMs: remMs });
      } else {
        this._skillCooldowns.delete(sid);
      }
    }
    this._refreshQuickbarSlots();
  }

  handleCastSpell(ev) {
    if (!ev) return;
    const dur = Math.max(0, Number(ev.castDurationMs || 0));
    const myId = this.protocol?.selectedChar?.objectId;
    if (myId && ev.effectorId && ev.effectorId !== myId) return;
    if (dur <= 0) return;

    const tpl = this.wasm?.lookupSkillById?.(ev.spellId) || null;
    const rawName = (tpl?.desc && this.wasm?.lookupString?.(tpl.desc)) || tpl?.name || `Skill #${ev.spellId}`;
    this._activeCastState = {
      spellId: ev.spellId,
      startMs: typeof performance !== 'undefined' ? performance.now() : Date.now(),
      durationMs: dur
    };
    if (this._combatHud?.castWrap) {
      this._combatHud.castWrap.style.display = 'block';
      if (this._combatHud.castNameEl) this._combatHud.castNameEl.textContent = this._cleanDisplayText(rawName) || `Skill #${ev.spellId}`;
      if (this._combatHud.castFillEl) this._combatHud.castFillEl.style.width = '0%';
      if (this._combatHud.castTimeEl) this._combatHud.castTimeEl.textContent = `${(dur / 1000).toFixed(1)}s`;
    }
  }

  handleCastSpellResult(ev) {
    if (!ev) return;
    this._activeCastState = null;
    if (this._combatHud?.castWrap) this._combatHud.castWrap.style.display = 'none';
    const myId = this.protocol?.selectedChar?.objectId;
    if (!myId || ev.effectorId === myId) {
      if (ev.cooldownMs > 0) {
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        this._skillCooldowns.set(Number(ev.spellId), { endMs: now + ev.cooldownMs, totalMs: ev.cooldownMs });
      }
      const tpl = this.wasm?.lookupSkillById?.(ev.spellId);
      const triggerCat = tpl?.chainCategory || tpl?.name || '';
      if (triggerCat && this.wasm?.chainQueryNext) {
        const chains = this.wasm.chainQueryNext(triggerCat, this.protocol?.selectedChar?.classId || 0, 0);
        if (chains && chains.length > 0) {
          this.showChainSkillProc(chains, chains[0].timeWindowMs || 5000);
        }
      }
    }
    this._refreshQuickbarSlots();
  }

  handleSkillCancel(ev) {
    this._activeCastState = null;
    if (this._combatHud?.castWrap) this._combatHud.castWrap.style.display = 'none';
  }

  updateAbnormalEffects(ev) {
    if (!ev) return;
    const isSelf = ev.type === 'SM_ABNORMAL_STATE' ||
      (this.protocol?.selectedChar?.objectId && ev.objectId === this.protocol.selectedChar.objectId);
    const list = Array.isArray(ev.effects) ? ev.effects : [];
    if (isSelf) this._playerBuffs = list;
    else this._targetBuffs = list;

    const host = isSelf ? this._combatHud?.buffStrip : this._combatHud?.targetBuffStrip;
    if (!host) return;
    host.innerHTML = '';
    for (let i = 0; i < Math.min(12, list.length); i++) {
      const ef = list[i];
      const badge = document.createElement('div');
      badge.className = 'cry-ui-buff-badge';
      const sec = Math.max(0, Math.ceil((Number(ef.remainingMs) || 0) / 1000));
      badge.textContent = sec > 0 ? `#${ef.skillId}\n${sec}s` : `#${ef.skillId}`;
      host.appendChild(badge);
    }
  }

  showChainSkillProc(chains = [], timeWindowMs = 5000) {
    this._initQuickbarsState();
    this._activeChainProcs = Array.isArray(chains) ? chains : [];
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this._chainProcExpiresAt = now + Math.max(1000, Number(timeWindowMs) || 5000);
    const box = this._combatHud?.chainPopup;
    if (box) {
      box.innerHTML = '';
      if (this._activeChainProcs.length > 0) {
        box.style.display = 'flex';
        this._activeChainProcs.slice(0, 3).forEach((ch, idx) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'cry-ui-chain-btn';
          const lbl = ch.name || `Chain #${ch.skillId}`;
          btn.textContent = idx === 0 ? `[Q] ${lbl}` : lbl;
          btn.addEventListener('click', () => this.triggerChainProc(idx));
          box.appendChild(btn);
        });
      } else {
        box.style.display = 'none';
      }
    }
    this._refreshQuickbarSlots();
  }

  clearChainSkillProc() {
    this._activeChainProcs = [];
    this._chainProcExpiresAt = 0;
    if (this._combatHud?.chainPopup) {
      this._combatHud.chainPopup.style.display = 'none';
      this._combatHud.chainPopup.innerHTML = '';
    }
    this._refreshQuickbarSlots();
  }

  triggerChainProc(index = 0) {
    const ch = this._activeChainProcs?.[index];
    if (!ch) return false;
    const tgtId = Number(this.protocol?.selectedTarget?.objectId || this.scene?.selectedTargetObjectId || 0);
    const ok = this.protocol?.sendCastSpell?.({
      spellId: ch.skillId,
      level: ch.reqLevel || 1,
      targetType: 0,
      targetObjectId: tgtId
    }) ?? false;
    this.clearChainSkillProc();
    return ok;
  }

  selectNextTarget() {
    if (!this.protocol || !this.scene) return 0;
    const localId = Number(this.scene.localPlayerObjectId || this.protocol.selectedChar?.objectId || 0);
    const px = this.scene.charPos?.[0] || 0;
    const py = this.scene.charPos?.[1] || 0;
    const pz = this.scene.charPos?.[2] || 0;
    const candidates = [];

    if (this.scene._remoteSnapshotState && this.scene._remoteSnapshotState.size > 0) {
      for (const [objId, st] of this.scene._remoteSnapshotState.entries()) {
        if (!objId || objId === localId) continue;
        const dSq = (st.wx - px) ** 2 + (st.wy - py) ** 2 + (st.wz - pz) ** 2;
        candidates.push({ objectId: objId, dSq });
      }
    } else if (this.wasm?.getWorldEntities) {
      for (const ent of this.wasm.getWorldEntities()) {
        const objId = Number(ent?.objectId || ent?.entityId || 0);
        if (!objId || objId === localId) continue;
        const wx = Number(ent.x) || 0;
        const wz = -(Number(ent.y) || 0);
        const wy = Number(ent.z) || py;
        const dSq = (wx - px) ** 2 + (wy - py) ** 2 + (wz - pz) ** 2;
        candidates.push({ objectId: objId, dSq });
      }
    }
    if (candidates.length === 0) return 0;
    candidates.sort((a, b) => a.dSq - b.dSq || a.objectId - b.objectId);
    const curId = Number(this.protocol.selectedTarget?.objectId || this.scene.selectedTargetObjectId || 0);
    const curIdx = candidates.findIndex((c) => c.objectId === curId);
    const nextId = candidates[(curIdx + 1) % candidates.length].objectId;
    this.protocol.sendTargetSelect?.(nextId, false);
    return nextId;
  }

  triggerQuickbarSlot(barIdx = 0, slotIdx = 0) {
    this._initQuickbarsState();
    const entry = this._quickbars[barIdx]?.[slotIdx];
    if (!entry) return false;
    const tgtId = Number(this.protocol?.selectedTarget?.objectId || this.scene?.selectedTargetObjectId || 0);
    if (entry.type === 'attack') {
      if (!tgtId) return false;
      this.protocol?.sendAttack?.(tgtId);
      return true;
    }
    const cd = this._skillCooldowns?.get(Number(entry.skillId));
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (cd && cd.endMs > now) return false;

    if (entry.targetType === 1 && this.scene?.charPos) {
      this.protocol?.sendCastSpell?.({
        spellId: entry.skillId,
        level: entry.level || 1,
        targetType: 1,
        x: this.scene.charPos[0],
        y: -this.scene.charPos[2],
        z: this.scene.charPos[1]
      });
    } else {
      this.protocol?.sendCastSpell?.({
        spellId: entry.skillId,
        level: entry.level || 1,
        targetType: 0,
        targetObjectId: tgtId
      });
    }
    return true;
  }

  handleDieEvent(ev = {}) {
    if (typeof document === 'undefined' || !this.rootEl) return;
    this.dismissReviveDialog();
    const bd = document.createElement('div');
    bd.id = 'cry-ui-revive-backdrop';
    bd.className = 'cry-ui-passkey-backdrop';
    const dlg = document.createElement('div');
    dlg.className = 'cry-ui-revive-dialog';
    const title = document.createElement('div');
    title.style.fontWeight = '700';
    title.style.color = '#f6d887';
    title.textContent = this.tr('STR_RESURRECT_DIALOG__TITLE') || 'Ressuscitação';
    const msg = document.createElement('div');
    msg.style.fontSize = '12px';
    msg.textContent = 'Seu personagem foi derrotado. Escolha onde ressuscitar:';
    const actions = document.createElement('div');
    actions.className = 'cry-ui-revive-actions';

    const addOption = (label, reviveType) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cry-ui-chain-btn';
      btn.textContent = label;
      btn.addEventListener('click', () => {
        this.protocol?.sendRevive?.(reviveType);
        this.dismissReviveDialog();
      });
      actions.appendChild(btn);
    };

    addOption('Ressuscitar no Obelisco', 1);
    if (ev.allowReviveByItem) addOption('Pedra de Ressurreição', 3);
    if (ev.allowReviveBySkill) addOption('Habilidade de Ressurreição', 4);
    if (ev.remainingKiskSeconds > 0) addOption('Ressuscitar no Kisk', 5);
    if (ev.allowInstanceRevive) addOption('Entrada da Instância', 7);

    dlg.appendChild(title);
    dlg.appendChild(msg);
    dlg.appendChild(actions);
    bd.appendChild(dlg);
    document.body.appendChild(bd);
  }

  dismissReviveDialog() {
    if (typeof document === 'undefined') return;
    document.getElementById('cry-ui-revive-backdrop')?.remove?.();
  }

  updatePlayerStats(stats) {
    if (!stats || !this._hudWidgets) return;
    this._lastStats = stats;
    const { lvlEl, hpGaugeEl, mpGaugeEl, dpGauge1El, dpGauge2El, dpGauge3El, dpTextEl, expGaugeEl, flyGaugeEl } = this._hudWidgets;
    if (lvlEl && stats.level) {
      const txt = lvlEl.querySelector?.('.cry-ui-widget-text');
      if (txt) txt.textContent = String(stats.level);
      else lvlEl.textContent = String(stats.level);
    }
    const maxHp = Math.max(1, Number(stats.maxHp || 1));
    const curHp = Math.max(0, Number(stats.hp ?? maxHp));
    if (hpGaugeEl) this.setGaugeValue(hpGaugeEl, curHp / maxHp, `${curHp} / ${maxHp}`);

    const maxMp = Math.max(1, Number(stats.maxMp || 1));
    const curMp = Math.max(0, Number(stats.mp ?? maxMp));
    if (mpGaugeEl) this.setGaugeValue(mpGaugeEl, curMp / maxMp, `${curMp} / ${maxMp}`);

    const maxDp = Math.max(1, Number(stats.maxDp || 4000));
    const curDp = Math.max(0, Number(stats.dp ?? 0));
    if (dpGauge1El) this.setGaugeValue(dpGauge1El, Math.max(0, Math.min(1, curDp / 2000)), null);
    if (dpGauge2El) this.setGaugeValue(dpGauge2El, Math.max(0, Math.min(1, (curDp - 2000) / 2000)), null);
    if (dpGauge3El) this.setGaugeValue(dpGauge3El, Math.max(0, Math.min(1, (curDp - 4000) / 2000)), null);
    if (dpTextEl) {
      const dpTxt = dpTextEl.querySelector?.('.cry-ui-widget-text');
      if (dpTxt) {
        dpTxt.textContent = `${curDp} / ${maxDp}`;
        dpTxt.style.justifyContent = 'center';
        dpTxt.style.color = '#ffe9a6';
        dpTxt.style.fontWeight = '700';
        dpTxt.style.textShadow = '0 1px 2px #000, 0 0 4px #000';
      } else {
        dpTextEl.textContent = `${curDp} / ${maxDp}`;
        dpTextEl.style.color = '#ffe9a6';
        dpTextEl.style.fontSize = '10px';
        dpTextEl.style.fontWeight = '700';
        dpTextEl.style.textShadow = '0 1px 2px #000, 0 0 4px #000';
      }
    }

    if (expGaugeEl && Number.isFinite(Number(stats.exp)) && Number(stats.maxExp) > 0) {
      this.setGaugeValue(expGaugeEl, Number(stats.exp) / Number(stats.maxExp), null);
    }
    if (flyGaugeEl && Number(stats.maxFp) > 0) {
      this.setGaugeValue(flyGaugeEl, Math.max(0, Math.min(1, Number(stats.fp ?? stats.maxFp) / Number(stats.maxFp))), null);
    }
  }

  updateTargetFrame(target = null, ev = null) {
    if (!this._hudWidgets?.targetWrap) return;
    const { targetWrap, targetNameEl, targetLvlEl, targetHpGaugeEl, targetDistEl } = this._hudWidgets;
    const objectId = Number(target?.objectId || ev?.targetObjectId || 0);
    if (!target && !objectId) {
      targetWrap.style.display = 'none';
      return;
    }
    targetWrap.style.display = 'block';
    const nameStr = target?.name || (target?.templateId ? this.wasm?.resolveNpcDisplayName?.(target) : '') || (objectId ? `#${objectId}` : '');
    if (targetNameEl) {
      const lbl = targetNameEl.querySelector?.('.cry-ui-widget-text');
      if (lbl) lbl.textContent = nameStr;
      else {
        targetNameEl.textContent = nameStr;
        targetNameEl.style.color = '#f4f0e0';
        targetNameEl.style.fontSize = '12px';
        targetNameEl.style.display = 'flex';
        targetNameEl.style.alignItems = 'center';
      }
    }
    if (targetLvlEl) {
      const lvStr = target?.level ? String(target.level) : '';
      const lbl = targetLvlEl.querySelector?.('.cry-ui-widget-text');
      if (lbl) lbl.textContent = lvStr;
      else {
        targetLvlEl.textContent = lvStr;
        targetLvlEl.style.color = '#f2cf72';
        targetLvlEl.style.fontSize = '11px';
        targetLvlEl.style.display = 'flex';
        targetLvlEl.style.alignItems = 'center';
        targetLvlEl.style.justifyContent = 'center';
      }
    }
    if (targetHpGaugeEl) {
      const hpPct = Number.isFinite(Number(ev?.hpPercent))
        ? Math.max(0, Math.min(1, Number(ev.hpPercent) / 100))
        : (Number.isFinite(Number(target?.hpPercent)) ? Math.max(0, Math.min(1, Number(target.hpPercent) / 100)) : 1.0);
      this.setGaugeValue(targetHpGaugeEl, hpPct, null);
    }
    if (targetDistEl && target && this.scene?.charPos) {
      const tx = Number(target.x) || 0;
      const ty = Number(target.y) || 0;
      const px = Number(this.scene.charPos[0]) || 0;
      const py = -(Number(this.scene.charPos[2]) || 0);
      const dist = Math.hypot(tx - px, ty - py);
      targetDistEl.textContent = `${dist.toFixed(1)}m`;
      targetDistEl.style.color = '#d9e7ef';
      targetDistEl.style.fontSize = '10px';
    }
  }

  updateWorldCoords(x, y, z) {
    if (!this._hudWidgets) return;
    if (this._hudWidgets.timeTextEl && Number.isFinite(Number(x))) {
      this._hudWidgets.timeTextEl.textContent = `${Math.round(x)},${Math.round(y)}`;
      this._hudWidgets.timeTextEl.style.color = '#dde9f0';
      this._hudWidgets.timeTextEl.style.fontSize = '10px';
    }
  }

  appendChatMessage(ev) {
    const log = this._hudWidgets?.chatLog;
    if (!log || !ev?.message) return;
    const cleanBody = String(ev.message).replace(/[\x00-\x1f\x7f\uE000-\uF8FF]/g, '').trim();
    if (!cleanBody) return;
    const row = document.createElement('div');
    row.className = 'cry-ui-chat-row';
    const prefix = ev.senderName ? `[${ev.senderName}]: ` : '';
    row.textContent = `${prefix}${cleanBody}`;
    log.appendChild(row);
    while (log.children.length > 60) {
      log.removeChild(log.firstChild);
    }
    log.scrollTop = log.scrollHeight;
  }

  async reloadActiveUiXml(virtualPath) {
    if (!this.wasm?.reloadXmlFromClient || !virtualPath) {
      return { ok: false, mode: this._currentScreenMode, path: virtualPath, nodeCount: 0 };
    }
    const dec = await this.wasm.reloadXmlFromClient(virtualPath);
    if (!dec?.ok) {
      return { ok: false, mode: this._currentScreenMode, path: virtualPath, nodeCount: 0 };
    }
    this.spriteDataUrls.clear();
    const low = String(virtualPath).toLowerCase();
    if (low.includes('preload/') || low.includes('colortable') || low.includes('ui_preload')) {
      this.skins.clear();
      this.presets.clear();
      this.colorTable.clear();
      await this.loadSkinCatalog();
    }
    if (low.includes('ui_login.xml') && dec.tree) {
      this._lastScreenTree = dec.tree;
    }

    if (typeof document !== 'undefined' && this.rootEl) {
      if (this._currentScreenMode === 'login' && (this._lastScreenTree || dec.tree)) {
        await this.renderLoginScreen(this._lastScreenTree || dec.tree);
      } else if (this._currentScreenMode === 'server_select') {
        await this.renderServerSelectScreen(this._lastServers || []);
      } else if (this._currentScreenMode === 'char_select') {
        await this.renderCharSelectScreen(this._lastCharacters || []);
      } else if (this._currentScreenMode === 'char_create') {
        await this._renderCreateWizardStep(this._createWizardState?.step || 1);
      } else if (this._currentScreenMode === 'in_world') {
        await this.renderInWorldHud(this._lastScreenArgs?.spawnEv || null, this._lastStats || this._lastScreenArgs?.stats || null);
      }
    }
    return { ok: true, mode: this._currentScreenMode, path: virtualPath, nodeCount: dec.nodeCount || 0 };
  }

  showMessageBox({ title = 'AION', message = '', okText = null, onConfirm = null } = {}) {
    if (typeof document === 'undefined') return null;
    this.dismissMessageBox();

    const parent = this.rootEl || document.body;
    const backdrop = document.createElement('div');
    backdrop.id = 'cry-ui-msgbox-backdrop';
    backdrop.className = 'cry-ui-msgbox-backdrop';

    const boxW = 360;
    const boxH = 190;
    const box = document.createElement('div');
    box.className = 'cry-ui-msgbox';
    box.style.width = `${boxW}px`;
    box.style.minHeight = `${boxH}px`;
    box.style.fontFamily = `"${this.fontFamilyName}", "Cinzel", "Inter", sans-serif`;

    const bgUrl = this.renderSkinDataUrl('lobby_dialog_frame', boxW, boxH);
    if (bgUrl) {
      box.style.backgroundImage = `url("${bgUrl}")`;
      box.style.backgroundSize = '100% 100%';
    }

    const titleEl = document.createElement('div');
    titleEl.className = 'cry-ui-msgbox-title';
    titleEl.textContent = title;

    const msgEl = document.createElement('div');
    msgEl.className = 'cry-ui-msgbox-body';
    msgEl.textContent = message;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cry-ui-msgbox-ok cry-ui-button';
    btn.textContent = okText || this.tr('STR_LOBBY_LOGIN__OK') || 'OK';
    const btnBg = this.renderSkinDataUrl('lobby_button_default_up', 100, 26);
    if (btnBg) {
      btn.style.backgroundImage = `url("${btnBg}")`;
      btn.style.backgroundSize = '100% 100%';
    }
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.dismissMessageBox();
      if (typeof onConfirm === 'function') onConfirm();
    });

    box.appendChild(titleEl);
    box.appendChild(msgEl);
    box.appendChild(btn);
    backdrop.appendChild(box);
    parent.appendChild(backdrop);
    this._activeModalEl = backdrop;
    btn.focus();
    return backdrop;
  }

  dismissMessageBox() {
    if (this._activeModalEl && this._activeModalEl.parentNode) {
      this._activeModalEl.parentNode.removeChild(this._activeModalEl);
    }
    this._activeModalEl = null;
  }

  _getDialogEngine() {
    if (!this._dialogEngine) {
      this._dialogEngine = new DialogHtmlEngine(this.wasm, { tr: (k) => this.tr(k) });
    }
    return this._dialogEngine;
  }

  _getMapRadar() {
    if (!this._mapRadar) {
      this._mapRadar = new MapRadarWidget(this.wasm, { mapWorldSize: 3072 });
    }
    return this._mapRadar;
  }

  _resolveItemDisplayName(itemId, fallbackName = '') {
    const tpl = itemId > 0 ? this.wasm?.lookupItemById?.(itemId) : null;
    if (tpl?.desc) {
      const s = this.wasm?.lookupString?.(tpl.desc) || this.tr(tpl.desc);
      if (s && s !== tpl.desc) return s;
    }
    return tpl?.name || fallbackName || (itemId ? `Item #${itemId}` : 'Item');
  }

  _interactWithTarget(target) {
    const objId = Number(target?.objectId || target?.serverObjId || 0);
    if (!objId || !this.protocol) return false;
    const hpPct = target?.hpPercent;
    if (hpPct !== undefined && Number(hpPct) <= 0) {
      return this.protocol.sendStartLoot?.(objId, 2) ?? false;
    }
    return this.protocol.sendShowDialog?.(objId) ?? false;
  }

  _createGameplayWindow(id, titleText, tabs = [], activeTab = '', onTabChange = null, onClose = null) {
    if (typeof document === 'undefined') return null;
    if (!this._gameplayWindows) this._gameplayWindows = new Map();
    const existing = this._gameplayWindows.get(id);
    if (existing?.el?.parentNode) existing.el.parentNode.removeChild(existing.el);

    const win = document.createElement('div');
    win.id = id;
    win.className = 'cry-ui-window';

    const header = document.createElement('div');
    header.className = 'cry-ui-window-header';
    const titleSpan = document.createElement('span');
    titleSpan.textContent = titleText;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'cry-ui-window-close';
    closeBtn.textContent = 'X';
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.closeGameplayWindow(id);
      if (typeof onClose === 'function') onClose();
    });
    header.appendChild(titleSpan);
    header.appendChild(closeBtn);
    win.appendChild(header);

    // Drag support
    if (typeof window !== 'undefined' && typeof header.addEventListener === 'function') {
      header.addEventListener('mousedown', (downEv) => {
        if (downEv.target === closeBtn) return;
        const rect = win.getBoundingClientRect?.();
        const startX = downEv.clientX;
        const startY = downEv.clientY;
        const baseLeft = rect ? rect.left : 300;
        const baseTop = rect ? rect.top : 100;
        win.style.transform = 'none';
        win.style.left = `${Math.round(baseLeft)}px`;
        win.style.top = `${Math.round(baseTop)}px`;
        const onMove = (mv) => {
          win.style.left = `${Math.max(0, Math.round(baseLeft + (mv.clientX - startX)))}px`;
          win.style.top = `${Math.max(0, Math.round(baseTop + (mv.clientY - startY)))}px`;
        };
        const onUp = () => {
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', onUp);
        };
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
      });
    }

    if (Array.isArray(tabs) && tabs.length > 0) {
      const tabBar = document.createElement('div');
      tabBar.className = 'cry-ui-window-tabs';
      for (const tab of tabs) {
        const tb = document.createElement('button');
        tb.type = 'button';
        tb.className = `cry-ui-window-tab${tab.key === activeTab ? ' active' : ''}`;
        tb.textContent = tab.label;
        tb.addEventListener('click', () => {
          if (typeof onTabChange === 'function') onTabChange(tab.key);
        });
        tabBar.appendChild(tb);
      }
      win.appendChild(tabBar);
    }

    const body = document.createElement('div');
    body.className = 'cry-ui-window-body';
    const footer = document.createElement('div');
    footer.className = 'cry-ui-window-footer';
    win.appendChild(body);
    win.appendChild(footer);

    document.body.appendChild(win);
    const record = { id, el: win, body, footer, titleSpan };
    this._gameplayWindows.set(id, record);
    return record;
  }

  closeGameplayWindow(id) {
    const rec = this._gameplayWindows?.get(id);
    if (rec?.el?.parentNode) {
      rec.el.parentNode.removeChild(rec.el);
    }
    this._gameplayWindows?.delete(id);
  }

  closeAllGameplayWindows() {
    if (this._gameplayWindows) {
      for (const id of [...this._gameplayWindows.keys()]) {
        this.closeGameplayWindow(id);
      }
    }
    this._mapRadar?.toggleFullMap?.(false);
    this.dismissQuestionModal();
    this.dismissCutsceneOverlay();
    this.dismissReviveDialog();
    this.dismissMessageBox();
  }

  refreshOpenGameplayWindows(kind = null) {
    if (!this._gameplayWindows) return;
    if ((!kind || kind === 'inventory') && this._gameplayWindows.has('cry-ui-inventory-window')) {
      this.renderInventoryWindow(this._inventoryTab || 'all');
    }
    if ((!kind || kind === 'profile') && this._gameplayWindows.has('cry-ui-profile-window')) {
      this.renderProfileWindow();
    }
    if ((!kind || kind === 'skills') && this._gameplayWindows.has('cry-ui-skillbook-window')) {
      this.renderSkillbookWindow(this._skillTab || 'active');
    }
    if ((!kind || kind === 'quests') && this._gameplayWindows.has('cry-ui-quest-window')) {
      this.renderQuestWindow(this._questTab || 'active');
    }
    if ((!kind || kind === 'legion') && this._gameplayWindows.has('cry-ui-legion-window')) {
      this.renderLegionWindow();
    }
    if ((!kind || kind === 'friends') && this._gameplayWindows.has('cry-ui-friends-window')) {
      this.renderFriendsWindow();
    }
    if ((!kind || kind === 'mail') && this._gameplayWindows.has('cry-ui-mail-window')) {
      this.renderMailWindow();
    }
    if ((!kind || kind === 'broker') && this._gameplayWindows.has('cry-ui-broker-window')) {
      this.renderBrokerWindow(this._brokerTab || 'search');
    }
    if ((!kind || kind === 'siege') && this._gameplayWindows.has('cry-ui-siege-window')) {
      this.renderSiegeWindow();
    }
  }

  _mountEtapa7DockAndTracker(hud, { worldId = 0, zoneName = '' } = {}) {
    if (!hud || typeof document === 'undefined') return;
    const dock = document.createElement('div');
    dock.className = 'cry-ui-dock-bar';
    const btns = [
      { key: 'inv', label: 'Cubo [I]', fn: () => this.toggleInventoryWindow() },
      { key: 'prof', label: 'Perfil [P]', fn: () => this.toggleProfileWindow() },
      { key: 'skill', label: 'Skills [K]', fn: () => this.toggleSkillbookWindow() },
      { key: 'quest', label: 'Quests [J]', fn: () => this.toggleQuestWindow() },
      { key: 'legion', label: 'Legião [G]', fn: () => this.toggleLegionWindow() },
      { key: 'friends', label: 'Amigos [V]', fn: () => this.toggleFriendsWindow() },
      { key: 'mail', label: 'Correio', fn: () => this.toggleMailWindow() },
      { key: 'broker', label: 'Broker [N]', fn: () => this.toggleBrokerWindow() },
      { key: 'siege', label: 'Siege', fn: () => this.toggleSiegeWindow() },
      { key: 'map', label: 'Mapa [M]', fn: () => this.toggleWorldMapWindow() }
    ];
    for (const b of btns) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cry-ui-mini-btn';
      btn.dataset.dockAction = b.key;
      btn.textContent = b.label;
      btn.addEventListener('click', (e) => { e.stopPropagation(); b.fn(); });
      dock.appendChild(btn);
    }
    hud.appendChild(dock);

    const tracker = document.createElement('div');
    tracker.id = 'cry-ui-quest-tracker';
    tracker.className = 'cry-ui-quest-tracker';
    hud.appendChild(tracker);
    this._questTrackerEl = tracker;
    this._currentZoneInfo = { worldId, zoneName };
    this.refreshQuestTracker();
  }

  toggleInventoryWindow() {
    if (this._gameplayWindows?.has('cry-ui-inventory-window')) {
      this.closeGameplayWindow('cry-ui-inventory-window');
      return false;
    }
    return Boolean(this.renderInventoryWindow(this._inventoryTab || 'all'));
  }

  renderInventoryWindow(tab = 'all') {
    this._inventoryTab = tab;
    const rec = this._createGameplayWindow(
      'cry-ui-inventory-window',
      'Cubo / Inventário',
      [
        { key: 'all', label: 'Todos' },
        { key: 'equip', label: 'Equipamentos' },
        { key: 'consume', label: 'Consumíveis / Missão' }
      ],
      tab,
      (nextTab) => this.renderInventoryWindow(nextTab)
    );
    if (!rec) return null;

    const allItems = [...(this.protocol?.inventoryItems?.values?.() || [])]
      .filter((it) => Number(it.templateId) !== 182400001);
    const filtered = allItems.filter((it) => {
      const tpl = this.wasm?.lookupItemById?.(it.templateId) || null;
      if (tab === 'equip') {
        return Number(it.allowedSlot1 || 0) > 0 || Boolean(tpl?.armorType) || Number(tpl?.maxDamage || 0) > 0 || Number(tpl?.physicalDefend || 0) > 0;
      }
      if (tab === 'consume') {
        return Number(it.allowedSlot1 || 0) === 0 && !tpl?.armorType && !Number(tpl?.maxDamage || 0);
      }
      return true;
    });

    const grid = document.createElement('div');
    grid.className = 'cry-ui-cube-grid';
    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.style.color = '#9db3ca';
      empty.textContent = 'Nenhum item nesta aba do Cubo.';
      rec.body.appendChild(empty);
    } else {
      for (const it of filtered) {
        const tpl = this.wasm?.lookupItemById?.(it.templateId) || null;
        const card = document.createElement('div');
        card.className = 'cry-ui-item-card';
        const nm = document.createElement('div');
        nm.className = 'item-name';
        const ench = it.enchantLevel > 0 ? `+${it.enchantLevel} ` : '';
        nm.textContent = `${ench}${this._resolveItemDisplayName(it.templateId)}`;
        const meta = document.createElement('div');
        meta.className = 'item-meta';
        meta.textContent = `Qtd: ${it.count || 1} | Slot: ${it.slot ?? 0}${tpl?.level ? ` | Nv ${tpl.level}` : ''}`;
        const acts = document.createElement('div');
        acts.className = 'cry-ui-item-actions';

        const isEquipable = Number(it.allowedSlot1 || 0) > 0 || Boolean(tpl?.armorType) || Number(tpl?.maxDamage || 0) > 0 || Number(tpl?.physicalDefend || 0) > 0;
        if (isEquipable) {
          const eqBtn = document.createElement('button');
          eqBtn.type = 'button';
          eqBtn.className = 'cry-ui-mini-btn';
          eqBtn.textContent = 'Equipar';
          eqBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.protocol?.sendEquipItem?.(0, it.allowedSlot1 || 1, it.objectId, 0);
          });
          acts.appendChild(eqBtn);
        } else {
          const useBtn = document.createElement('button');
          useBtn.type = 'button';
          useBtn.className = 'cry-ui-mini-btn';
          useBtn.textContent = 'Usar';
          useBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.protocol?.sendUseItem?.(it.objectId, 0, 0, 0);
          });
          acts.appendChild(useBtn);
        }

        if (Number(it.count || 0) > 1) {
          const splBtn = document.createElement('button');
          splBtn.type = 'button';
          splBtn.className = 'cry-ui-mini-btn';
          splBtn.textContent = 'Dividir';
          splBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const half = Math.max(1, Math.floor(Number(it.count) / 2));
            this.protocol?.sendSplitItem?.(it.objectId, half, 0, 0, 0, -1);
          });
          acts.appendChild(splBtn);
        }

        card.appendChild(nm);
        card.appendChild(meta);
        card.appendChild(acts);
        grid.appendChild(card);
      }
      rec.body.appendChild(grid);
    }

    const cubeCap = Number(this.protocol?.cubeSize || 27);
    const kinahFmt = Number(this.protocol?.kinah || 0).toLocaleString('pt-BR');
    rec.footer.textContent = `Espaço: ${allItems.length} / ${cubeCap}   |   Kinah: ${kinahFmt}`;
    return rec.el;
  }

  toggleProfileWindow() {
    if (this._gameplayWindows?.has('cry-ui-profile-window')) {
      this.closeGameplayWindow('cry-ui-profile-window');
      return false;
    }
    return Boolean(this.renderProfileWindow());
  }

  renderProfileWindow() {
    const ch = this.protocol?.selectedChar || {};
    const stats = this.protocol?.playerStats || this._lastStats || {};
    const rec = this._createGameplayWindow(
      'cry-ui-profile-window',
      `Perfil - ${ch.name || 'Personagem'} (Nv ${stats.level || ch.level || 1})`
    );
    if (!rec) return null;

    const slotDefs = [
      { mask: 1, label: 'Mão Principal' },
      { mask: 2, label: 'Mão Secundária' },
      { mask: 4, label: 'Elmo' },
      { mask: 8, label: 'Armadura / Peito' },
      { mask: 4096, label: 'Calças' },
      { mask: 2048, label: 'Ombros' },
      { mask: 16, label: 'Luvas' },
      { mask: 32, label: 'Botas' },
      { mask: 64, label: 'Brinco Esq.' },
      { mask: 128, label: 'Brinco Dir.' },
      { mask: 1024, label: 'Colar' },
      { mask: 256, label: 'Anel Esq.' },
      { mask: 512, label: 'Anel Dir.' },
      { mask: 65536, label: 'Cinto' },
      { mask: 32768, label: 'Asas' },
      { mask: 16384, label: 'Power Shard E.' },
      { mask: 8192, label: 'Power Shard D.' }
    ];

    const equippedList = [...(this.protocol?.equippedItems?.values?.() || [])];
    const grid = document.createElement('div');
    grid.className = 'cry-ui-cube-grid';

    for (const def of slotDefs) {
      const eq = equippedList.find((it) => (Number(it.equippedSlotMask || it.slot || 0) & def.mask) !== 0) || null;
      const card = document.createElement('div');
      card.className = 'cry-ui-item-card';
      const lbl = document.createElement('div');
      lbl.className = 'item-meta';
      lbl.textContent = def.label;
      const nm = document.createElement('div');
      nm.className = 'item-name';
      nm.textContent = eq ? this._resolveItemDisplayName(eq.templateId) : '(Vazio)';
      card.appendChild(lbl);
      card.appendChild(nm);
      if (eq) {
        const unBtn = document.createElement('button');
        unBtn.type = 'button';
        unBtn.className = 'cry-ui-mini-btn';
        unBtn.textContent = 'Desequipar';
        unBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.protocol?.sendEquipItem?.(1, def.mask, eq.objectId, 0);
        });
        card.appendChild(unBtn);
      }
      grid.appendChild(card);
    }
    rec.body.appendChild(grid);

    const summary = document.createElement('div');
    summary.className = 'cry-ui-dialog-prose';
    summary.textContent = `HP: ${stats.hp ?? 0}/${stats.maxHp ?? 0}   |   MP: ${stats.mp ?? 0}/${stats.maxMp ?? 0}   |   DP: ${stats.dp ?? 0}\nAtaque: ${stats.mainHandPhysAttack ?? '-'}   |   Defesa Fís.: ${stats.physDef ?? '-'}   |   Crítico: ${stats.mainHandPhysCrit ?? '-'}`;
    rec.body.appendChild(summary);
    rec.footer.textContent = `Equipados: ${equippedList.length} / ${slotDefs.length} slots`;
    return rec.el;
  }

  toggleSkillbookWindow() {
    if (this._gameplayWindows?.has('cry-ui-skillbook-window')) {
      this.closeGameplayWindow('cry-ui-skillbook-window');
      return false;
    }
    return Boolean(this.renderSkillbookWindow(this._skillTab || 'active'));
  }

  renderSkillbookWindow(tab = 'active') {
    this._skillTab = tab;
    const rec = this._createGameplayWindow(
      'cry-ui-skillbook-window',
      'Livro de Habilidades (K)',
      [
        { key: 'active', label: 'Ativas' },
        { key: 'passive', label: 'Passivas' },
        { key: 'chains', label: 'Cadeias' }
      ],
      tab,
      (nextTab) => this.renderSkillbookWindow(nextTab)
    );
    if (!rec) return null;

    const skills = [...(this.protocol?.learnedSkills?.values?.() || [])];
    const filtered = skills.filter((sk) => {
      const tpl = this.wasm?.lookupSkillById?.(sk.skillId) || null;
      const isPassive = String(tpl?.activationAttribute || '').toLowerCase() === 'passive';
      if (tab === 'passive') return isPassive;
      if (tab === 'chains') return Boolean(tpl?.preChainCategory || tpl?.chainCategory);
      return !isPassive;
    });

    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.textContent = 'Nenhuma habilidade aprendida nesta categoria.';
      rec.body.appendChild(empty);
    } else {
      for (const sk of filtered) {
        const tpl = this.wasm?.lookupSkillById?.(sk.skillId) || null;
        const nameStr = (tpl?.desc && this.wasm?.lookupString?.(tpl.desc)) || tpl?.name || `Skill #${sk.skillId}`;
        const row = document.createElement('div');
        row.className = 'cry-ui-item-card';
        const nm = document.createElement('div');
        nm.className = 'item-name';
        nm.textContent = `${nameStr} (Nv ${sk.level || 1})`;
        const meta = document.createElement('div');
        meta.className = 'item-meta';
        meta.textContent = `Custo MP: ${tpl?.costMp ?? 0} | Alcance: ${tpl?.range ?? 0}m | Recarga: ${((tpl?.cooldownMs || 0) / 1000).toFixed(1)}s`;
        const acts = document.createElement('div');
        acts.className = 'cry-ui-item-actions';

        if (tab !== 'passive') {
          const castBtn = document.createElement('button');
          castBtn.type = 'button';
          castBtn.className = 'cry-ui-mini-btn';
          castBtn.textContent = 'Usar';
          castBtn.addEventListener('click', () => {
            this.protocol?.sendCastSpell?.({
              spellId: sk.skillId,
              level: sk.level || 1,
              targetType: 0,
              targetObjectId: Number(this.protocol?.selectedTarget?.objectId || this.scene?.selectedTargetObjectId || 0)
            });
          });
          acts.appendChild(castBtn);

          const addBarBtn = document.createElement('button');
          addBarBtn.type = 'button';
          addBarBtn.className = 'cry-ui-mini-btn';
          addBarBtn.textContent = '+ Barra';
          addBarBtn.addEventListener('click', () => {
            this._initQuickbarsState();
            const idx = this._quickbars[0].findIndex((s, i) => i > 0 && !s);
            if (idx >= 0) {
              this._quickbars[0][idx] = {
                type: 'skill',
                skillId: sk.skillId,
                level: sk.level || 1,
                label: nameStr,
                shortLabel: nameStr.slice(0, 5),
                range: Number(tpl?.range || 25),
                cooldownMs: Number(tpl?.cooldownMs || 0)
              };
              this._refreshQuickbarSlots();
            }
          });
          acts.appendChild(addBarBtn);
        }

        row.appendChild(nm);
        row.appendChild(meta);
        row.appendChild(acts);
        rec.body.appendChild(row);
      }
    }
    rec.footer.textContent = `Total aprendidas: ${skills.length}`;
    return rec.el;
  }

  toggleQuestWindow() {
    if (this._gameplayWindows?.has('cry-ui-quest-window')) {
      this.closeGameplayWindow('cry-ui-quest-window');
      return false;
    }
    return Boolean(this.renderQuestWindow(this._questTab || 'active'));
  }

  renderQuestWindow(tab = 'active') {
    this._questTab = tab;
    const rec = this._createGameplayWindow(
      'cry-ui-quest-window',
      'Diário de Missões (J)',
      [
        { key: 'active', label: 'Ativas' },
        { key: 'completed', label: 'Completas' },
        { key: 'nearby', label: 'Próximas' }
      ],
      tab,
      (nextTab) => this.renderQuestWindow(nextTab)
    );
    if (!rec) return null;

    const list = tab === 'completed'
      ? [...(this.protocol?.completedQuests?.values?.() || [])]
      : (tab === 'nearby'
        ? [...(this.protocol?.nearbyQuests?.values?.() || [])]
        : [...(this.protocol?.activeQuests?.values?.() || [])]);

    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.textContent = 'Nenhuma missão nesta lista.';
      rec.body.appendChild(empty);
    } else {
      for (const q of list) {
        const meta = this.wasm?.lookupQuestById?.(q.questId) || null;
        const titleStr = (meta?.desc && this.wasm?.lookupString?.(meta.desc)) || meta?.name || `Missão #${q.questId}`;
        const row = document.createElement('div');
        row.className = 'cry-ui-item-card';
        const nm = document.createElement('div');
        nm.className = 'item-name';
        nm.textContent = `${meta?.fMission ? '[Campanha] ' : ''}${titleStr}`;
        const info = document.createElement('div');
        info.className = 'item-meta';
        if (tab === 'active') {
          const stLabel = Number(q.status) === 4 ? 'Pronta para entrega (?)' : `Em andamento (Passo ${q.vars || 0})`;
          info.textContent = `ID ${q.questId} | ${stLabel}`;
        } else if (tab === 'completed') {
          info.textContent = `ID ${q.questId} | Concluída (${q.completeCount || 1}x)`;
        } else {
          info.textContent = `ID ${q.questId} | ${(q.upcoming || q.lockedSoon) ? 'Requisito pendente' : 'Disponível (!)'}`;
        }
        row.appendChild(nm);
        row.appendChild(info);

        if (tab === 'active') {
          const abBtn = document.createElement('button');
          abBtn.type = 'button';
          abBtn.className = 'cry-ui-mini-btn';
          abBtn.textContent = 'Abandonar';
          abBtn.addEventListener('click', () => {
            this.protocol?.sendDeleteQuest?.(q.questId);
          });
          row.appendChild(abBtn);
        }
        rec.body.appendChild(row);
      }
    }
    rec.footer.textContent = `Ativas: ${this.protocol?.activeQuests?.size || 0} | Completas: ${this.protocol?.completedQuests?.size || 0}`;
    return rec.el;
  }

  refreshQuestTracker() {
    const tracker = this._questTrackerEl;
    if (!tracker) return;
    const active = [...(this.protocol?.activeQuests?.values?.() || [])].slice(0, 5);
    tracker.innerHTML = '';
    const hdr = document.createElement('div');
    hdr.style.fontWeight = '700';
    hdr.style.color = '#f4d987';
    hdr.style.marginBottom = '4px';
    hdr.textContent = `Missões (${active.length})`;
    tracker.appendChild(hdr);
    if (active.length === 0) {
      const empty = document.createElement('div');
      empty.style.color = '#9cb2c8';
      empty.textContent = 'Nenhuma missão ativa.';
      tracker.appendChild(empty);
      return;
    }
    for (const q of active) {
      const meta = this.wasm?.lookupQuestById?.(q.questId) || null;
      const titleStr = (meta?.desc && this.wasm?.lookupString?.(meta.desc)) || meta?.name || `Quest #${q.questId}`;
      const line = document.createElement('div');
      line.style.marginBottom = '3px';
      line.textContent = `${Number(q.status) === 4 ? '[?] ' : '- '}${titleStr}`;
      tracker.appendChild(line);
    }
  }

  async handleDialogWindow(dialogEv) {
    if (!dialogEv || Number(dialogEv.dialogPageId) === 0) {
      this.dismissHtmlDialog();
      return null;
    }
    const targetObjId = Number(dialogEv.targetObjectId || 0);
    const ents = this.scene?._lastRemoteEntities || this.wasm?.getWorldEntities?.()?.entities || [];
    const entity = ents.find((e) => Number(e?.objectId) === targetObjId) || null;
    const vm = await this._getDialogEngine().buildDialogViewModel(dialogEv, {
      entity,
      playerName: this.protocol?.selectedChar?.name || 'Daeva',
      nearbyQuests: this.protocol?.nearbyQuests
    });
    if (!vm || typeof document === 'undefined') return vm;

    const rec = this._createGameplayWindow(
      'cry-ui-dialog-window',
      vm.questTitle ? `${vm.npcTitle} - ${vm.questTitle}` : vm.npcTitle,
      [],
      '',
      null,
      () => this.protocol?.sendCloseDialog?.(vm.targetObjectId)
    );
    if (!rec) return vm;

    const prose = document.createElement('div');
    prose.className = 'cry-ui-dialog-prose';
    prose.textContent = vm.bodyText;
    rec.body.appendChild(prose);

    const actsDiv = document.createElement('div');
    actsDiv.className = 'cry-ui-dialog-actions';
    for (const act of vm.actions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cry-ui-chain-btn';
      btn.textContent = act.label;
      btn.addEventListener('click', () => {
        this.protocol?.sendDialogSelect?.(
          vm.targetObjectId,
          act.actionId,
          act.rewardIndex || 0,
          vm.dialogPageId,
          vm.questId || 0,
          0
        );
      });
      actsDiv.appendChild(btn);
    }
    rec.body.appendChild(actsDiv);
    rec.footer.textContent = `Página #${vm.dialogPageId}${vm.htmlPath ? ` | ${vm.htmlPath}` : ''}`;
    return vm;
  }

  dismissHtmlDialog() {
    this.closeGameplayWindow('cry-ui-dialog-window');
  }

  handleLootUpdate(lootEv) {
    if (!lootEv || !Array.isArray(lootEv.items) || lootEv.items.length === 0) {
      this.dismissLootWindow();
      return null;
    }
    const rec = this._createGameplayWindow(
      'cry-ui-loot-window',
      `Saque - Alvo #${lootEv.targetObjectId}`
    );
    if (!rec) return null;

    for (const it of lootEv.items) {
      const row = document.createElement('div');
      row.className = 'cry-ui-item-card';
      const nm = document.createElement('div');
      nm.className = 'item-name';
      nm.textContent = `${this._resolveItemDisplayName(it.itemId)} x${it.count || 1}`;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cry-ui-mini-btn';
      btn.textContent = 'Pegar';
      btn.addEventListener('click', () => {
        this.protocol?.sendLootItem?.(lootEv.targetObjectId, it.index);
      });
      row.appendChild(nm);
      row.appendChild(btn);
      rec.body.appendChild(row);
    }

    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = 'cry-ui-chain-btn';
    allBtn.textContent = 'Pegar Tudo';
    allBtn.addEventListener('click', () => {
      for (const it of lootEv.items) {
        this.protocol?.sendLootItem?.(lootEv.targetObjectId, it.index);
      }
    });
    rec.footer.innerHTML = '';
    rec.footer.appendChild(allBtn);
    return rec.el;
  }

  dismissLootWindow() {
    this.closeGameplayWindow('cry-ui-loot-window');
  }

  handleTradeList(shopEv, mode = 'buy') {
    if (!shopEv) {
      this.dismissShopWindow();
      return null;
    }
    this._lastShopEv = shopEv;
    const rec = this._createGameplayWindow(
      'cry-ui-shop-window',
      'Comerciante NPC',
      [
        { key: 'buy', label: 'Comprar' },
        ...(shopEv.showSellTab !== false ? [{ key: 'sell', label: 'Vender' }] : [])
      ],
      mode,
      (nextMode) => this.handleTradeList(shopEv, nextMode)
    );
    if (!rec) return null;

    if (mode === 'buy') {
      const tabs = Array.isArray(shopEv.tabs) ? shopEv.tabs : [];
      const goods = [];
      for (const tabId of tabs) {
        const gList = this.wasm?.lookupGoodsListById?.(tabId);
        if (gList?.items) {
          for (const itemKey of gList.items) {
            const tpl = this.wasm?.lookupItemByName?.(itemKey);
            goods.push({ tabId, itemKey, tpl });
          }
        }
      }
      if (goods.length === 0) {
        const empty = document.createElement('div');
        empty.textContent = 'Catálogo do vendedor carregando ou sem itens disponíveis.';
        rec.body.appendChild(empty);
      } else {
        for (const entry of goods) {
          const itemId = Number(entry.tpl?.id || 0);
          const row = document.createElement('div');
          row.className = 'cry-ui-item-card';
          const nm = document.createElement('div');
          nm.className = 'item-name';
          nm.textContent = this._resolveItemDisplayName(itemId, entry.itemKey);
          const price = Number(entry.tpl?.price || 0);
          const meta = document.createElement('div');
          meta.className = 'item-meta';
          meta.textContent = `Preço base: ${price.toLocaleString('pt-BR')} Kinah | Tab #${entry.tabId}`;
          const buyBtn = document.createElement('button');
          buyBtn.type = 'button';
          buyBtn.className = 'cry-ui-mini-btn';
          buyBtn.textContent = 'Comprar';
          buyBtn.addEventListener('click', () => {
            if (itemId > 0) {
              this.protocol?.sendBuyItemList?.(shopEv.targetObjectId, 0, [{ itemId, count: 1, tabId: entry.tabId }]);
            }
          });
          row.appendChild(nm);
          row.appendChild(meta);
          row.appendChild(buyBtn);
          rec.body.appendChild(row);
        }
      }
    } else {
      const invItems = [...(this.protocol?.inventoryItems?.values?.() || [])]
        .filter((it) => Number(it.templateId) !== 182400001 && !it.soulBound);
      for (const it of invItems) {
        const row = document.createElement('div');
        row.className = 'cry-ui-item-card';
        const nm = document.createElement('div');
        nm.className = 'item-name';
        nm.textContent = `${this._resolveItemDisplayName(it.templateId)} x${it.count || 1}`;
        const sellBtn = document.createElement('button');
        sellBtn.type = 'button';
        sellBtn.className = 'cry-ui-mini-btn';
        sellBtn.textContent = 'Vender';
        sellBtn.addEventListener('click', () => {
          this.protocol?.sendBuyItemList?.(shopEv.targetObjectId, 1, [{ objectId: it.objectId, count: it.count || 1, tabId: 0 }]);
        });
        row.appendChild(nm);
        row.appendChild(sellBtn);
        rec.body.appendChild(row);
      }
    }
    rec.footer.textContent = `Kinah: ${Number(this.protocol?.kinah || 0).toLocaleString('pt-BR')} | Taxa: ${shopEv.buyPriceModifier || 100}%`;
    return rec.el;
  }

  dismissShopWindow() {
    this.closeGameplayWindow('cry-ui-shop-window');
  }

  handleWarehouseUpdate(whEv) {
    if (!whEv) return null;
    const whType = Number(whEv.warehouseType || 0);
    const rec = this._createGameplayWindow('cry-ui-warehouse-window', `Armazém (#${whType})`);
    if (!rec) return null;
    const whItems = [...(this.protocol?.warehouseItems?.get?.(whType)?.values?.() || whEv.items || [])];
    if (whItems.length === 0) {
      const empty = document.createElement('div');
      empty.textContent = 'Armazém vazio.';
      rec.body.appendChild(empty);
    } else {
      for (const it of whItems) {
        const row = document.createElement('div');
        row.className = 'cry-ui-item-card';
        const nm = document.createElement('div');
        nm.className = 'item-name';
        nm.textContent = `${this._resolveItemDisplayName(it.templateId)} x${it.count || 1}`;
        const wdBtn = document.createElement('button');
        wdBtn.type = 'button';
        wdBtn.className = 'cry-ui-mini-btn';
        wdBtn.textContent = 'Retirar';
        wdBtn.addEventListener('click', () => {
          this.protocol?.sendMoveItem?.(it.objectId, whType, 0, -1);
        });
        row.appendChild(nm);
        row.appendChild(wdBtn);
        rec.body.appendChild(row);
      }
    }
    rec.footer.textContent = `Itens armazenados: ${whItems.length}`;
    return rec.el;
  }

  toggleWorldMapWindow(open = null) {
    const radar = this._getMapRadar();
    const worldId = Number(this._lastScreenArgs?.spawnEv?.worldId || this.protocol?.selectedChar?.mapId || this._currentZoneInfo?.worldId || 0);
    const zoneName = this._hudWidgets?.zoneName || this._currentZoneInfo?.zoneName || '';
    const isOpen = radar.toggleFullMap(open, {
      worldId,
      levelName: this.scene?.currentLevelName || '',
      zoneName,
      protocol: this.protocol
    });
    if (isOpen) {
      const ents = this.scene?._lastRemoteEntities || this.wasm?.getWorldEntities?.()?.entities || [];
      radar.renderRadarFrame({
        worldId,
        playerPos: this.scene?.charPos || [0, 0, 0],
        playerYawDeg: this.scene?.charYawDeg ?? this.scene?.azimuth ?? 0,
        entities: ents,
        nearbyQuests: this.protocol?.nearbyQuests,
        activeQuests: this.protocol?.activeQuests
      });
    }
    return isOpen;
  }

  // ---------- Etapa 8: Cutscenes CryMovie + Domain G-H Social & Endgame Panels ----------
  handleCutsceneFrame(csState = null, scene = null) {
    if (typeof document === 'undefined') return null;
    if (!csState || (!csState.playing && csState.finished)) {
      this.dismissCutsceneOverlay();
      return null;
    }
    if (!this._cutsceneOverlay) {
      const ov = document.createElement('div');
      ov.id = 'webport-cutscene-overlay';
      ov.className = 'webport-cutscene-overlay';
      const topBar = document.createElement('div');
      topBar.className = 'webport-cutscene-bar';
      const skipBtn = document.createElement('button');
      skipBtn.type = 'button';
      skipBtn.className = 'cry-ui-mini-btn';
      skipBtn.textContent = 'Pular Cutscene [ESC]';
      skipBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        (scene || this.scene)?.stopCryMovieCutscene?.(true);
      });
      topBar.appendChild(skipBtn);
      const midVeil = document.createElement('div');
      midVeil.style.cssText = 'position:fixed;inset:0;background:#000;pointer-events:none;opacity:0;z-index:-1;';
      const subEl = document.createElement('div');
      subEl.className = 'webport-cutscene-subtitle';
      const botBar = document.createElement('div');
      botBar.className = 'webport-cutscene-bar';
      ov.appendChild(topBar);
      ov.appendChild(midVeil);
      ov.appendChild(subEl);
      ov.appendChild(botBar);
      document.body.appendChild(ov);
      this._cutsceneOverlay = { ov, topBar, botBar, subEl, midVeil, skipBtn, videoEl: null };
    }
    const { topBar, botBar, subEl, midVeil, skipBtn } = this._cutsceneOverlay;
    topBar.style.display = csState.letterbox !== false ? 'flex' : 'none';
    botBar.style.display = csState.letterbox !== false ? 'flex' : 'none';
    skipBtn.style.display = csState.canSkip === false ? 'none' : 'inline-block';
    midVeil.style.opacity = String(Math.max(0, Math.min(1, Number(csState.fadeAlpha || 0))));
    subEl.textContent = csState.subtitleText || '';

    if (csState.isMovie && csState.movieFile && !this._cutsceneOverlay.videoEl) {
      const vid = document.createElement('video');
      vid.className = 'webport-cutscene-video';
      vid.src = `/api/byoc/video?path=${encodeURIComponent(csState.movieFile)}`;
      vid.autoplay = true;
      vid.playsInline = true;
      vid.onended = () => (scene || this.scene)?.stopCryMovieCutscene?.(true);
      vid.onerror = () => (scene || this.scene)?.stopCryMovieCutscene?.(true);
      document.body.appendChild(vid);
      this._cutsceneOverlay.videoEl = vid;
    }
    return this._cutsceneOverlay.ov;
  }

  dismissCutsceneOverlay() {
    if (this._cutsceneOverlay) {
      try {
        if (this._cutsceneOverlay.videoEl) {
          this._cutsceneOverlay.videoEl.pause?.();
          this._cutsceneOverlay.videoEl.parentNode?.removeChild(this._cutsceneOverlay.videoEl);
        }
        this._cutsceneOverlay.ov?.parentNode?.removeChild(this._cutsceneOverlay.ov);
      } catch {}
      this._cutsceneOverlay = null;
    }
  }

  showQuestionModal(q = {}) {
    if (typeof document === 'undefined') return null;
    this.dismissQuestionModal();
    const box = document.createElement('div');
    box.id = 'cry-ui-question-modal';
    box.className = 'cry-ui-question-modal';
    const title = document.createElement('div');
    title.style.fontWeight = '700';
    title.style.color = '#f0d890';
    title.style.marginBottom = '8px';
    title.textContent = 'Solicitação do Servidor';
    const msg = document.createElement('div');
    msg.textContent = (q.params || []).filter(Boolean).join(' ') || `Confirmar ação (#${q.code || 0})?`;
    const acts = document.createElement('div');
    acts.className = 'cry-ui-question-actions';
    const yesBtn = document.createElement('button');
    yesBtn.type = 'button';
    yesBtn.className = 'cry-ui-mini-btn';
    yesBtn.textContent = 'Aceitar';
    yesBtn.addEventListener('click', () => {
      this.protocol?.sendQuestionResponse?.(q.code || 0, true, q.senderId || 0);
      this.dismissQuestionModal();
    });
    const noBtn = document.createElement('button');
    noBtn.type = 'button';
    noBtn.className = 'cry-ui-mini-btn';
    noBtn.textContent = 'Recusar';
    noBtn.addEventListener('click', () => {
      this.protocol?.sendQuestionResponse?.(q.code || 0, false, q.senderId || 0);
      this.dismissQuestionModal();
    });
    acts.appendChild(yesBtn);
    acts.appendChild(noBtn);
    box.appendChild(title);
    box.appendChild(msg);
    box.appendChild(acts);
    document.body.appendChild(box);
    this._questionModalEl = box;
    return box;
  }

  dismissQuestionModal() {
    if (this._questionModalEl?.parentNode) {
      this._questionModalEl.parentNode.removeChild(this._questionModalEl);
    }
    this._questionModalEl = null;
  }

  updateGroupPartyPanel({ info = null, members = null } = {}) {
    if (typeof document === 'undefined') return null;
    const list = members ? [...members.values()] : [];
    if (!info && list.length === 0) {
      if (this._partyPanelEl?.parentNode) this._partyPanelEl.parentNode.removeChild(this._partyPanelEl);
      this._partyPanelEl = null;
      return null;
    }
    if (!this._partyPanelEl) {
      const panel = document.createElement('div');
      panel.id = 'cry-ui-party-panel';
      panel.className = 'cry-ui-party-panel';
      (this._hudWidgets?.hud || document.body).appendChild(panel);
      this._partyPanelEl = panel;
    }
    this._partyPanelEl.innerHTML = '';
    const hdr = document.createElement('div');
    hdr.style.fontWeight = '700';
    hdr.style.color = '#f0d890';
    hdr.textContent = info?.name ? `Grupo: ${info.name}` : `Grupo (${list.length})`;
    this._partyPanelEl.appendChild(hdr);
    for (const m of list.slice(0, 6)) {
      const row = document.createElement('div');
      row.style.marginTop = '4px';
      const lbl = document.createElement('div');
      lbl.textContent = `${m.name || `#${m.objectId}`} (Nv.${m.level || 1})`;
      const bar = document.createElement('div');
      bar.className = 'cry-ui-party-bar';
      const fill = document.createElement('div');
      fill.className = 'cry-ui-party-bar-fill';
      const pct = Math.max(0, Math.min(100, Math.round(((m.hp || 0) / Math.max(1, m.maxHp || 1)) * 100)));
      fill.style.width = `${pct}%`;
      bar.appendChild(fill);
      row.appendChild(lbl);
      row.appendChild(bar);
      this._partyPanelEl.appendChild(row);
    }
    return this._partyPanelEl;
  }

  updateAlliancePanel(aln = {}) {
    const members = aln?.members instanceof Map ? aln.members : new Map();
    if (members.size > 0 || aln?.info) {
      return this.updateGroupPartyPanel({ info: { name: `Aliança (${members.size})` }, members });
    }
    return null;
  }

  toggleLegionWindow() {
    if (this._gameplayWindows?.has('cry-ui-legion-window')) {
      this.closeGameplayWindow('cry-ui-legion-window');
      return false;
    }
    this.protocol?.sendLegionAction?.(0x08, 0, '', '');
    return Boolean(this.renderLegionWindow());
  }

  renderLegionWindow() {
    const rec = this._createGameplayWindow('cry-ui-legion-window', 'Legião [G]');
    if (!rec) return null;
    const leg = this.protocol?.legionInfo;
    if (!leg) {
      const empty = document.createElement('div');
      empty.textContent = 'Sem dados da Legião no momento.';
      rec.body.appendChild(empty);
    } else {
      const top = document.createElement('div');
      top.className = 'cry-ui-item-card';
      top.textContent = `${leg.name} — Nível ${leg.level} | Contribuição: ${leg.contributionPoints || 0} | Essência: ${leg.essence || 0}`;
      rec.body.appendChild(top);
      for (const m of (this.protocol?.legionMembers?.values?.() || [])) {
        const row = document.createElement('div');
        row.className = 'cry-ui-item-card';
        row.textContent = `${m.name} (Nv.${m.level}) — ${m.online ? 'Online' : 'Offline'} | Cargo #${m.rank}`;
        rec.body.appendChild(row);
      }
    }
    rec.footer.textContent = `Membros: ${this.protocol?.legionMembers?.size || 0}`;
    return rec.el;
  }

  toggleFriendsWindow() {
    if (this._gameplayWindows?.has('cry-ui-friends-window')) {
      this.closeGameplayWindow('cry-ui-friends-window');
      return false;
    }
    return Boolean(this.renderFriendsWindow());
  }

  renderFriendsWindow() {
    const rec = this._createGameplayWindow('cry-ui-friends-window', 'Lista de Amigos [V]');
    if (!rec) return null;
    const addBar = document.createElement('div');
    addBar.style.cssText = 'display:flex;gap:6px;margin-bottom:8px;';
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.placeholder = 'Nome do jogador...';
    inp.style.flex = '1';
    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'cry-ui-mini-btn';
    addBtn.textContent = 'Adicionar';
    addBtn.addEventListener('click', () => {
      const nm = inp.value.trim();
      if (nm) this.protocol?.sendFriendAdd?.(nm, '');
    });
    addBar.appendChild(inp);
    addBar.appendChild(addBtn);
    rec.body.appendChild(addBar);

    for (const f of (this.protocol?.friends?.values?.() || [])) {
      const row = document.createElement('div');
      row.className = 'cry-ui-item-card';
      row.textContent = `${f.name} (Nv.${f.level}) — ${f.online ? 'Online' : 'Offline'}${f.note ? ` [${f.note}]` : ''}`;
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'cry-ui-mini-btn';
      delBtn.textContent = 'Remover';
      delBtn.addEventListener('click', () => this.protocol?.sendFriendDel?.(f.name));
      row.appendChild(delBtn);
      rec.body.appendChild(row);
    }
    rec.footer.textContent = `Amigos: ${this.protocol?.friends?.size || 0}`;
    return rec.el;
  }

  toggleMailWindow() {
    if (this._gameplayWindows?.has('cry-ui-mail-window')) {
      this.closeGameplayWindow('cry-ui-mail-window');
      return false;
    }
    this.protocol?.sendCheckMailList?.(false);
    return Boolean(this.renderMailWindow());
  }

  renderMailWindow() {
    const rec = this._createGameplayWindow('cry-ui-mail-window', 'Correio (Shugo Post)');
    if (!rec) return null;
    const letters = [...(this.protocol?.mailboxLetters?.values?.() || [])];
    if (letters.length === 0) {
      const empty = document.createElement('div');
      empty.textContent = 'Caixa de entrada vazia.';
      rec.body.appendChild(empty);
    } else {
      for (const l of letters) {
        const row = document.createElement('div');
        row.className = 'cry-ui-item-card';
        row.textContent = `${l.read ? '' : '[NOVA] '}${l.title || '(Sem título)'} — de ${l.sender || '?'}${l.attachedKinah ? ` (+${l.attachedKinah} Kinah)` : ''}`;
        const readBtn = document.createElement('button');
        readBtn.type = 'button';
        readBtn.className = 'cry-ui-mini-btn';
        readBtn.textContent = 'Abrir';
        readBtn.addEventListener('click', () => this.protocol?.sendReadMail?.(l.objectId));
        row.appendChild(readBtn);
        rec.body.appendChild(row);
      }
    }
    if (this.protocol?.activeLetter) {
      const al = this.protocol.activeLetter;
      const preview = document.createElement('div');
      preview.className = 'cry-ui-dialog-prose';
      preview.style.marginTop = '8px';
      preview.textContent = `${al.sender}: ${al.title}\n${al.message || ''}`;
      if (al.attachedItemId) {
        const claimItem = document.createElement('button');
        claimItem.type = 'button';
        claimItem.className = 'cry-ui-mini-btn';
        claimItem.textContent = 'Pegar Item';
        claimItem.addEventListener('click', () => this.protocol?.sendGetMailAttachment?.(al.objectId, 0));
        preview.appendChild(claimItem);
      }
      if (al.attachedKinah > 0) {
        const claimKinah = document.createElement('button');
        claimKinah.type = 'button';
        claimKinah.className = 'cry-ui-mini-btn';
        claimKinah.textContent = `Pegar ${al.attachedKinah} Kinah`;
        claimKinah.addEventListener('click', () => this.protocol?.sendGetMailAttachment?.(al.objectId, 1));
        preview.appendChild(claimKinah);
      }
      rec.body.appendChild(preview);
    }
    const st = this.protocol?.mailboxState || {};
    rec.footer.textContent = `Cartas: ${st.totalCount || letters.length} | Não lidas: ${st.unreadCount || 0}`;
    return rec.el;
  }

  toggleBrokerWindow() {
    if (this._gameplayWindows?.has('cry-ui-broker-window')) {
      this.closeGameplayWindow('cry-ui-broker-window');
      return false;
    }
    const tgtId = Number(this.protocol?.selectedTarget?.objectId || 0);
    if (tgtId) this.protocol?.sendBrokerList?.(tgtId, 1, 0, 0);
    return Boolean(this.renderBrokerWindow(this._brokerTab || 'search'));
  }

  renderBrokerWindow(tab = 'search') {
    this._brokerTab = tab;
    const rec = this._createGameplayWindow(
      'cry-ui-broker-window',
      'Trade Broker [N]',
      [
        { key: 'search', label: 'Mercado' },
        { key: 'registered', label: 'Meus Anúncios' }
      ],
      tab,
      (nextTab) => this.renderBrokerWindow(nextTab)
    );
    if (!rec) return null;
    const brokerObjId = Number(this.protocol?.selectedTarget?.objectId || 0);
    const list = tab === 'registered'
      ? (this.protocol?.brokerRegisteredItems || [])
      : (this.protocol?.brokerSearchItems || []);
    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.textContent = 'Nenhum item listado.';
      rec.body.appendChild(empty);
    } else {
      for (const it of list) {
        const row = document.createElement('div');
        row.className = 'cry-ui-item-card';
        row.textContent = `${this._resolveItemDisplayName(it.itemId)} x${it.count || 1} — ${Number(it.price || 0).toLocaleString('pt-BR')} Kinah`;
        const act = document.createElement('button');
        act.type = 'button';
        act.className = 'cry-ui-mini-btn';
        act.textContent = tab === 'registered' ? 'Cancelar' : 'Comprar';
        act.addEventListener('click', () => {
          if (tab === 'registered') this.protocol?.sendBrokerCancel?.(brokerObjId, it.objectId);
          else this.protocol?.sendBrokerBuyItem?.(brokerObjId, it.objectId, it.count || 1);
        });
        row.appendChild(act);
        rec.body.appendChild(row);
      }
    }
    rec.footer.textContent = `Kinah: ${Number(this.protocol?.kinah || 0).toLocaleString('pt-BR')}`;
    return rec.el;
  }

  toggleSiegeWindow() {
    if (this._gameplayWindows?.has('cry-ui-siege-window')) {
      this.closeGameplayWindow('cry-ui-siege-window');
      return false;
    }
    return Boolean(this.renderSiegeWindow());
  }

  renderSiegeWindow() {
    const rec = this._createGameplayWindow('cry-ui-siege-window', 'Fortalezas / Abyss Siege');
    if (!rec) return null;
    const raceName = (r) => (Number(r) === 0 ? 'Elyos' : (Number(r) === 1 ? 'Asmodians' : 'Balaur'));
    const locs = [...(this.protocol?.siegeLocations?.values?.() || [])];
    if (locs.length === 0) {
      const empty = document.createElement('div');
      empty.textContent = 'Aguardando status de fortalezas do servidor...';
      rec.body.appendChild(empty);
    } else {
      for (const l of locs.slice(0, 60)) {
        const row = document.createElement('div');
        row.className = 'cry-ui-item-card';
        const stTxt = Number(l.state) === 3 ? 'VULNERÁVEL' : 'Protegida';
        row.textContent = `Loc #${l.locationId ?? l.id ?? 0} — ${raceName(l.race)} (${stTxt})${l.legionId ? ` | Legião #${l.legionId}` : ''}`;
        rec.body.appendChild(row);
      }
    }
    rec.footer.textContent = `Locais monitorados: ${locs.length}`;
    return rec.el;
  }

  dispose() {
    if (this._lastResizeHandler && typeof window !== 'undefined') {
      window.removeEventListener('resize', this._lastResizeHandler);
    }
    if (this._combatTickTimer) {
      clearInterval(this._combatTickTimer);
      this._combatTickTimer = null;
    }
    this.closeAllGameplayWindows();
    this._mapRadar?.dispose?.();
    if (this.rootEl) this.rootEl.innerHTML = '';
  }
}
