// public/js/ui/CryUiRenderer.js
// AION WEB ENGINE — Authentic CryEngine Binary XML Interpreter & Skin/Preset Renderer
// Single Source of Truth: UI_Preload.xml, ui_colortable.xml, UI_Login.xml, ui_serverselect.xml,
// UI_Select.xml, UI_Create.xml, and game_hud_s2 / game_hud_s1 HUD Dialog XMLs.

import { resolveEngineProfile } from '../profiles/EngineProfileRegistry.js';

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
    this.protocol.onServers = (servers) => {
      this._isSubmittingLogin = false;
      if (okBtn) okBtn.disabled = false;
      this.renderServerSelectOverlay(servers);
      baseOnServers?.(servers);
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

  renderServerSelectOverlay(servers = []) {
    return this.renderServerSelectScreen(servers);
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
      if (item.kind === 'container' && !item.skin && !item.preset && item.name !== 'htmlview_class_detail' && item.name !== 'class_desc') continue;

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

  async renderServerSelectScreen(servers = []) {
    if (!this.rootEl || typeof document === 'undefined') return;
    this.dismissMessageBox();
    this._currentScreenMode = 'server_select';
    this._lastServers = Array.isArray(servers) ? servers : [];
    this._lastScreenArgs = { servers: this._lastServers };

    await this.wasm?.ensureClientCatalogsAsync?.();
    const screenTree = await this._ensureDialogTree('serverSelect', 'ui/ui_serverselect.xml');
    if (screenTree) await this.prepareUiAssets(screenTree);

    const vw = window.innerWidth || document.documentElement?.clientWidth || 1280;
    const vh = window.innerHeight || document.documentElement?.clientHeight || 720;
    const srvDlg = screenTree?.children?.find((d) => d.attrs?.name === 'server_select_dialog') || null;

    const wrap = document.createElement('div');
    wrap.id = 'cry-ui-server-select';
    wrap.className = 'cry-ui-dialog-layer';

    let selectedId = (this._lastServers.find((s) => s.online) || this._lastServers[0])?.id ?? null;

    if (srvDlg) {
      const { items } = this.resolveDialogLayout(srvDlg, vw, vh, {
        refScreenW: 1920,
        refScreenH: 1080,
        skipNames: new Set(['serverList_origin', 'security_button'])
      });
      const widgets = this._mountResolvedDialogItems(wrap, items, {
        onButtonClick: (item, btn) => {
          if (item.name === 'quit_button' || item.name === 'prev_button') {
            this.protocol?.disconnect();
            this.onReturnToLogin?.();
            if (this._lastScreenTree) this._mountLoginDom(this._lastScreenTree, true);
          } else if (item.name === 'start_button' || item.action === 'next_step') {
            if (selectedId == null) return;
            btn.disabled = true;
            this.protocol?.selectServer(selectedId);
          }
        }
      });

      const gridEl = widgets.get('main_grid') || widgets.get('server_grid');
      const startBtn = widgets.get('start_button');
      if (startBtn) {
        startBtn.id = 'cry-ui-btn-server-enter';
        if (selectedId == null) startBtn.disabled = true;
      }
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
            const row = document.createElement('button');
            row.type = 'button';
            row.className = `cry-ui-server-row${srv.id === selectedId ? ' selected' : ''}${srv.online ? '' : ' offline'}`;
            row.dataset.serverId = String(srv.id);

            const nameCol = document.createElement('span');
            nameCol.className = 'cry-ui-server-name';
            nameCol.textContent = srv.name || this.wasm?.resolveServerDisplayName?.(srv.id) || String(srv.id);

            const charCol = document.createElement('span');
            charCol.className = 'cry-ui-server-chars';
            charCol.textContent = String(srv.charCount ?? 0);

            const statusCol = document.createElement('span');
            statusCol.className = `cry-ui-server-status ${srv.online ? 'online' : 'offline'}`;
            statusCol.textContent = srv.online
              ? (this.tr('STR_SERVER_FREE') || 'Normal')
              : (this.tr('STR_SERVER_DOWN') || 'Desligado');

            row.appendChild(nameCol);
            row.appendChild(charCol);
            row.appendChild(statusCol);
            row.addEventListener('click', (e) => {
              e.stopPropagation();
              selectedId = srv.id;
              if (startBtn) startBtn.disabled = !srv.online;
              renderRows();
            });
            row.addEventListener('dblclick', (e) => {
              e.stopPropagation();
              if (srv.online) {
                selectedId = srv.id;
                if (startBtn) startBtn.disabled = true;
                this.protocol?.selectServer(srv.id);
              }
            });
            gridEl.appendChild(row);
          }
        };
        renderRows();
      }
      wrap.tabIndex = -1;
      wrap.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && selectedId != null) {
          const curSrv = this._lastServers.find((s) => s.id === selectedId);
          if (curSrv?.online) {
            e.preventDefault();
            if (startBtn) startBtn.disabled = true;
            this.protocol?.selectServer(selectedId);
          }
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
        const row = document.createElement('button');
        row.type = 'button';
        row.className = `cry-ui-server-row${srv.id === selectedId ? ' selected' : ''}`;
        row.textContent = srv.name || this.wasm?.resolveServerDisplayName?.(srv.id) || String(srv.id);
        row.addEventListener('click', () => {
          selectedId = srv.id;
          enterBtn.disabled = !srv.online;
          listEl.querySelectorAll('.cry-ui-server-row').forEach((r) => r.classList.remove('selected'));
          row.classList.add('selected');
        });
        row.addEventListener('dblclick', (e) => {
          e.stopPropagation();
          if (srv.online) {
            enterBtn.disabled = true;
            this.protocol?.selectServer(srv.id);
          }
        });
        listEl.appendChild(row);
      }
    }
    const enterBtn = this._makeSkinnedButton('cry-ui-btn-server-enter', this.tr('STR_LOBBY_SERVER__START') || 'OK', 140, 28, () => {
      if (selectedId != null) this.protocol?.selectServer(selectedId);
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
      this.onEnterCharSelect(this._lastCharacters, selChar);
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

    const vw = window.innerWidth || document.documentElement?.clientWidth || 1280;
    const vh = window.innerHeight || document.documentElement?.clientHeight || 720;
    const selDlg = screenTree?.children?.find((d) => d.attrs?.name === 'select_char_dialog_new') || null;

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
            if (this.protocol?.phase !== 'SERVER_LIST' && this.protocol?.credentials?.username && typeof this.protocol?.returnToServerSelect === 'function') {
              btn.disabled = true;
              Promise.resolve(this.protocol.returnToServerSelect())
                .then((ok) => { if (ok === false) btn.disabled = false; })
                .catch(() => { btn.disabled = false; });
            } else if (Array.isArray(this._lastServers) && this._lastServers.length > 0) {
              this.renderServerSelectScreen(this._lastServers);
            } else {
              this.protocol?.disconnect();
              this.onReturnToLogin?.();
              if (this._lastScreenTree) this._mountLoginDom(this._lastScreenTree, true);
            }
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

      if (listEl) {
        listEl.classList.add('cry-ui-xml-char-list');
        const scale = dialogRect.scale || 0.7;
        const cardH = Math.round(68 * scale);

        const renderCards = () => {
          listEl.innerHTML = '';
          if (this._lastCharacters.length === 0) {
            const empty = document.createElement('div');
            empty.id = 'cry-ui-char-empty';
            empty.className = 'cry-ui-empty-hint';
            empty.textContent = this.tr('STR_LOGINSTAGE_CHOICE_CHARACTER_CREATE') || 'Nenhum personagem nesta conta.';
            listEl.appendChild(empty);
          } else {
            for (const ch of this._lastCharacters) {
              const isSel = ch.objectId === this._selectedCharObjectId;
              const labels = charLabels.get(ch.objectId) || {};
              const card = document.createElement('button');
              card.type = 'button';
              card.className = `cry-ui-char-slot${isSel ? ' selected' : ''}`;
              card.dataset.objectId = String(ch.objectId);
              card.style.height = `${cardH}px`;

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
              infoCol.textContent = labels.worldName || '';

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
          }
          syncActionButtons();
        };
        renderCards();
      } else {
        syncActionButtons();
      }

      const maxSlots = Number(this.protocol?.maxCharacterSlots) || 8;
      const slotCounter = document.createElement('div');
      slotCounter.id = 'cry-ui-char-slot-counter';
      slotCounter.className = 'cry-ui-slot-counter';
      slotCounter.textContent = `Personagens: ${this._lastCharacters.length} / ${maxSlots}`;
      wrap.appendChild(slotCounter);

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
    if (this._lastCharacters.length === 0) {
      const empty = document.createElement('div');
      empty.id = 'cry-ui-char-empty';
      empty.className = 'cry-ui-empty-hint';
      empty.textContent = this.tr('STR_LOGINSTAGE_CHOICE_CHARACTER_CREATE') || 'Nenhum personagem nesta conta.';
      listEl.appendChild(empty);
    } else {
      for (const ch of this._lastCharacters) {
        const labels = charLabels.get(ch.objectId) || {};
        const card = document.createElement('button');
        card.type = 'button';
        card.className = `cry-ui-char-slot${ch.objectId === this._selectedCharObjectId ? ' selected' : ''}`;
        card.textContent = `${ch.name} - Lv.${ch.level || 1} ${labels.className} | ${labels.worldName}`;
        card.addEventListener('click', () => { this._selectedCharObjectId = ch.objectId; });
        listEl.appendChild(card);
      }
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

  async _openCreateCharacterModal() {
    if (typeof document === 'undefined' || !this.rootEl) return;
    this.dismissMessageBox();
    this._createWizardState = {
      step: 1,
      race: 0,
      classId: 1,
      gender: 1,
      charName: '',
      skillVideoIdx: 0
    };
    await this._renderCreateWizardStep(1);
  }

  async _renderCreateWizardStep(step = 1) {
    if (!this.rootEl || typeof document === 'undefined') return;
    this.dismissMessageBox();
    this._currentScreenMode = 'char_create';
    const state = (this._createWizardState ||= { step: 1, race: 0, classId: 1, gender: 1, charName: '', skillVideoIdx: 0 });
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
        name: state.charName || ''
      });
    }

    const vw = window.innerWidth || document.documentElement?.clientWidth || 1280;
    const vh = window.innerHeight || document.documentElement?.clientHeight || 720;
    const skipNames = step === 2
      ? new Set(['class_skilllist_btn', 'class_stat_graph', 'info_grid'])
      : step === 3
        ? new Set(['__saveload_buttons__', 'npc_custom', 'custom_preset', 'custom_body'])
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
        gender: state.gender
      });
    };

    const widgets = this._mountResolvedDialogItems(wrap, items, {
      onButtonClick: (item, btn) => {
        if (step === 1) {
          if (item.name === 'create_race_light') {
            state.race = 0;
            syncWizardHighlights(widgets);
            this.onEnterCharSelect?.(this._lastCharacters || [], { _isCreate: true, race: 0, gender: state.gender, classId: state.classId });
            return;
          }
          if (item.name === 'create_race_dark') {
            state.race = 1;
            syncWizardHighlights(widgets);
            this.onEnterCharSelect?.(this._lastCharacters || [], { _isCreate: true, race: 1, gender: state.gender, classId: state.classId });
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
            this.onEnterCharSelect?.(this._lastCharacters || [], { _isCreate: true, race: state.race, gender: state.gender, classId: state.classId });
            return;
          }
          if (item.name === 'Lobby_men_button' || item.name === 'Lobby_women_button') {
            state.gender = item.name === 'Lobby_men_button' ? 0 : 1;
            syncWizardHighlights(widgets);
            this.onEnterCharSelect?.(this._lastCharacters || [], { _isCreate: true, race: state.race, gender: state.gender, classId: state.classId });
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
            this.showMessageBox({
              title: this.tr('STR_LOBBY_CREATE__CUSTOM_NAME_CHECK') || 'Verificar Nome',
              message: valid
                ? `${candidate}: formato válido para o servidor.`
                : (this.tr('STR_MSG_INVALID_CHAR_NAME') || 'Nome inválido: utilize apenas 2 a 16 letras.')
            });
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

    // 3. Quickbar Dialog (12 XML itemview slots docked above exp_bar_dialog)
    mountTree(quickbarTree, { bottomOffset: 10 });

    // 4. Radar Dialog (Top-right compass + subzone_text + fly_gauge + time_text)
    const radarRes = mountTree(radarTree);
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
            this.protocol?.sendChat(msg, activeChannel);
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

  dispose() {
    if (this._lastResizeHandler && typeof window !== 'undefined') {
      window.removeEventListener('resize', this._lastResizeHandler);
    }
    this.dismissMessageBox();
    if (this.rootEl) this.rootEl.innerHTML = '';
  }
}
