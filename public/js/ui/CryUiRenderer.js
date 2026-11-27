// public/js/ui/CryUiRenderer.js
// AION WEB ENGINE — Authentic CryEngine Binary XML (UI_Login.xml / ui_serverselect.xml)
// Skin Atlas Decoder (preloaded <Skin>/<Preset> 1-slice & 9-slice tiled DDS sprites),
// AIONAtreia.ttf FontFace loader, L10N String Resolver, and Interactive Auth/Dialog Controller.

import { resolveEngineProfile } from '../profiles/EngineProfileRegistry.js';

function parseRect(str, fallback = [0, 0, 0, 0]) {
  if (!str) return fallback;
  const parts = String(str).split(',').map((n) => Number(n.trim()));
  if (parts.length < 4 || parts.some((n) => !Number.isFinite(n))) return fallback;
  return [parts[0], parts[1], parts[2], parts[3]];
}

function parseColorRgba(str, fallback = 'rgba(235, 242, 232, 0.96)') {
  if (!str) return fallback;
  const parts = String(str).split(',').map((n) => Number(n.trim()));
  if (parts.length < 3 || parts.some((n) => !Number.isFinite(n))) return fallback;
  const r = Math.round(Math.max(0, Math.min(1, parts[0])) * 255);
  const g = Math.round(Math.max(0, Math.min(1, parts[1])) * 255);
  const b = Math.round(Math.max(0, Math.min(1, parts[2])) * 255);
  const a = parts.length >= 4 && Number.isFinite(parts[3]) ? Math.max(0, Math.min(1, parts[3])) : 1;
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
    this._lastResizeHandler = null;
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
          return (crowded && crowded !== 'STR_SERVER_CROWDED') ? crowded : 'Lotado';
        }
        if (tier === 'NORMAL') {
          const freeStr = this.wasm.lookupString('STR_SERVER_FREE');
          return (freeStr && freeStr !== 'STR_SERVER_FREE') ? freeStr : 'Normal';
        }
        return '';
      }
      const key = raw === 'STR_LOBBY_CHARACTER__TITLE' ? 'STR_LOBBY_SELECT__TITLE' : raw;
      const resolved = this.wasm.lookupString(key);
      if (resolved && resolved !== key) return resolved;
    }
    return raw;
  }

  async loadSkinCatalog() {
    if (!this.wasm?.initialized) return { skinCount: 0, presetCount: 0 };
    const xmlEntries = this.wasm.listEntries('.xml');
    const skinFiles = xmlEntries.filter((e) =>
      /(?:^|\/)preload\/[^/]+\.xml$/i.test(e) ||
      /(?:^|\/)(?:v3_lobby|v4_lobby|hud_s1|hud_s2|login|ver4|ver5|version3|version4|version5)\.xml$/i.test(e)
    );
    const weight = (p) => {
      const l = p.toLowerCase();
      if (l.includes('version3') || l.includes('v3_lobby')) return 10;
      if (l.includes('ver4') || l.includes('version4') || l.includes('v4_lobby')) return 20;
      if (l.includes('hud_s')) return 30;
      if (l.includes('ver5') || l.includes('version5') || l.includes('login.xml')) return 40;
      return 15;
    };
    const ordered = skinFiles.sort((a, b) => (weight(a) - weight(b)) || a.localeCompare(b));
    for (const file of ordered) {
      const dec = await this.wasm.decodeXmlFromPakAsync(file);
      if (!dec?.ok || !dec.tree) continue;
      this._indexSkinTree(dec.tree);
    }
    return { skinCount: this.skins.size, presetCount: this.presets.size };
  }

  _indexSkinTree(node) {
    if (!node || typeof node !== 'object') return;
    if (node.tag === 'Skin' && node.attrs?.name) {
      this.skins.set(node.attrs.name, { attrs: node.attrs, children: node.children || [] });
    } else if (node.tag === 'Preset' && node.attrs?.name) {
      const states = {};
      for (const ch of (node.children || [])) {
        if (ch.tag === 'SkinRef' && ch.attrs?.name) {
          const stKey = ch.attrs.sub_state || ch.attrs.state || 'default';
          states[stKey] = ch.attrs.name;
        }
      }
      this.presets.set(node.attrs.name, { attrs: node.attrs, states });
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
      // 3-slice or 9-slice CryEngine UI patch composition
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
    await this.loadSkinCatalog();
    await this.ensureAtreiaFontLoaded();
    const requiredTex = this._collectRequiredTexturesFromTree(screenTree);
    // Also preload dialog frame for native message modal
    const dlgSkin = this.skins.get('lobby_dialog_frame');
    if (dlgSkin?.attrs?.texture) requiredTex.add(dlgSkin.attrs.texture);
    const okBtnSkin = this.skins.get('lobby_button_default_up');
    if (okBtnSkin?.attrs?.texture) requiredTex.add(okBtnSkin.attrs.texture);

    await Promise.all([...requiredTex].map((t) => this._ensureDdsTextureCanvas(t)));
    return { texturesLoaded: requiredTex.size };
  }

  resolveScreenLayout(screenTree, viewportW = 1280, viewportH = 720) {
    if (!screenTree?.children) return [];
    const results = [];

    const deco = screenTree.children.find((d) => d.attrs?.name === 'decoration_dialog');
    if (deco) {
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

    const loginDlg = screenTree.children.find((d) => d.attrs?.name === 'login_dialog');
    if (loginDlg) {
      const [, , refW, refH] = parseRect(loginDlg.attrs?.frame, [0, 0, 1280, 960]);
      const scale = Math.min(viewportW / refW, viewportH / refH, 1.15);
      const originX = (viewportW - refW * scale) * 0.5;
      const originY = (viewportH - refH * scale) * 0.5;

      const REMOVED_LOGIN_WIDGETS = new Set([
        'login_new',
        'login_password',
        'lobby_option',
        'lobby_credit',
        'login_exit'
      ]);
      const walkWidgets = (node, px = 0, py = 0) => {
        for (const ch of (node.children || [])) {
          if (ch.tag !== 'Widget') continue;
          const flags = String(ch.attrs?.flag || '').toLowerCase();
          if (flags.includes('not_visible')) continue;
          if (REMOVED_LOGIN_WIDGETS.has(ch.attrs?.name || '')) continue;

          const [fx, fy, fw, fh] = parseRect(ch.attrs?.frame);
          const absX = px + fx;
          let absY = py + fy;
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
            textColor: parseColorRgba(ch.attrs?.text_color),
            textOverColor: parseColorRgba(ch.attrs?.text_over_color || ch.attrs?.text_color),
            halign: ch.attrs?.halign || 'center',
            fontSize: Math.max(10, Math.round((Number(ch.attrs?.font_size) || 13) * scale)),
            tabstop: Number(ch.attrs?.tabstop) || 0,
            x: screenX,
            y: screenY,
            w: fw * scale,
            h: fh * scale,
            refW: fw,
            refH: fh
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
    this._currentScreenMode = 'login';
    if (targetContainer) this.rootEl = targetContainer;
    if (!screenTree) return { ok: false, widgetCount: 0 };

    await this.prepareUiAssets(screenTree);

    if (typeof document === 'undefined' || !this.rootEl) {
      const layout = this.resolveScreenLayout(screenTree, 1280, 720);
      return { ok: true, widgetCount: layout.length, headless: true };
    }

    const renderNow = () => this._mountLoginDom(screenTree);
    renderNow();

    if (!this._resizeBound && typeof window !== 'undefined') {
      this._resizeBound = true;
      this._lastResizeHandler = () => {
        if (this._currentScreenMode === 'login' && this._lastScreenTree && this.rootEl && this.rootEl.style.display !== 'none') {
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

      if (item.kind === 'editbox') {
        const input = document.createElement('input');
        input.type = item.flags.includes('password') ? 'password' : 'text';
        input.name = item.name || 'edit';
        input.id = item.name ? `cry-ui-${item.name}` : '';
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
        btn.textContent = item.text;
        btn.style.left = `${Math.round(item.x)}px`;
        btn.style.top = `${Math.round(item.y)}px`;
        btn.style.width = `${Math.round(item.w)}px`;
        btn.style.height = `${Math.round(item.h)}px`;
        btn.style.color = item.textColor;
        btn.style.fontSize = `${item.fontSize}px`;
        btn.style.fontFamily = fontStack;

        const preset = item.preset ? this.presets.get(item.preset) : null;
        const upUrl = preset?.states?.up ? this.renderSkinDataUrl(preset.states.up, item.refW, item.refH) : null;
        const overUrl = preset?.states?.over ? this.renderSkinDataUrl(preset.states.over, item.refW, item.refH) : null;
        const downUrl = preset?.states?.down ? this.renderSkinDataUrl(preset.states.down, item.refW, item.refH) : null;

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
          if (overUrl) btn.style.backgroundImage = `url("${overUrl}")`;
          else if (upUrl) btn.style.backgroundImage = `url("${upUrl}")`;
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
    if (action === 'new_account') {
      const label = name === 'login_password'
        ? this.tr('STR_LOBBY_LOGIN__CREATE_PASSWORD')
        : this.tr('STR_LOBBY_LOGIN__CREATE_ACCOUNT');
      this.showMessageBox({
        title: label,
        message: 'Utilize a conta cadastrada no LoginServer configurado para autenticar no AION WEB PORT.'
      });
      return;
    }
    if (action === 'Quit-Yes' || name === 'login_exit') {
      if (this.protocol) this.protocol.disconnect();
      this.showMessageBox({
        title: this.tr('STR_LOBBY_LOGIN__QUIT'),
        message: 'Sessão encerrada com segurança no navegador.'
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

  _resolvePresetSkin(presetName, state = 'up') {
    const pr = presetName ? this.presets.get(presetName) : null;
    if (!pr?.states) return null;
    return pr.states[state] || pr.states.default || pr.states.normal || pr.states.up || Object.values(pr.states)[0] || null;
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
      const skUp = this._resolvePresetSkin(item.preset, 'up');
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
        if (item.kind === 'button') {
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

  resolveDialogLayout(dialogNode, viewportW = 1280, viewportH = 720, { refScreenW = 1920, refScreenH = 1080, skipNames = null } = {}) {
    if (!dialogNode) return { dialogRect: { x: 0, y: 0, w: viewportW, h: viewportH, scale: 1 }, items: [] };
    const [dfx, dfy, dfw, dfh] = parseRect(dialogNode.attrs?.frame, [0, 0, refScreenW, refScreenH]);
    const flagsDlg = String(dialogNode.attrs?.flag || '').toLowerCase();
    const isFullScreen = flagsDlg.includes('alwaysfittoscreen') || (dfw >= refScreenW * 0.9 && dfh >= refScreenH * 0.9);
    let scale = 1.0;
    let dlgX = 0, dlgY = 0, dlgW = viewportW, dlgH = viewportH;

    if (isFullScreen) {
      scale = Math.min(viewportW / Math.max(1, dfw), viewportH / Math.max(1, dfh));
      dlgW = dfw * scale;
      dlgH = dfh * scale;
      dlgX = (viewportW - dlgW) * 0.5;
      dlgY = (viewportH - dlgH) * 0.5;
    } else {
      scale = Math.max(0.65, Math.min(viewportW / Math.max(1, refScreenW), viewportH / Math.max(1, refScreenH), 1.15));
      dlgW = Math.max(1, dfw * scale);
      dlgH = Math.max(1, dfh * scale);
      const ha = dialogNode.attrs?.h_pos_align || 'left';
      const va = dialogNode.attrs?.v_pos_align || 'top';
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

    const walk = (node, px = 0, py = 0) => {
      for (const ch of (node.children || [])) {
        if (ch.tag !== 'Widget') continue;
        const name = ch.attrs?.name || '';
        if (skipNames && skipNames.has(name)) continue;
        const flags = String(ch.attrs?.flag || '').toLowerCase();
        if (flags.includes('not_visible') || name === 'prototype') continue;

        const [fx, fy, fw, fh] = parseRect(ch.attrs?.frame);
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
          : parseColorRgba(rawColor);
        const skinChild = (ch.children || []).find((gc) => gc.tag === 'Skin');
        items.push({
          kind: ch.attrs?.type || 'static',
          name,
          action: ch.attrs?.action || '',
          flags,
          preset: ch.attrs?.preset || null,
          skin: skinChild?.attrs?.name || null,
          text: this.tr(ch.attrs?.text || ''),
          textKey: ch.attrs?.text || '',
          textColor: parsedColor,
          textOverColor: parseColorRgba(ch.attrs?.text_over_color || ch.attrs?.text_color),
          halign: ch.attrs?.halign || 'center',
          valign: ch.attrs?.valign || 'middle',
          fontSize: Math.max(10, Math.round((Math.abs(Number(ch.attrs?.font_size) || 13)) * scale)),
          x: sx,
          y: sy,
          w: Math.max(0, fw * scale),
          h: Math.max(0, fh * scale),
          refW: fw,
          refH: fh,
          rawNode: ch
        });
        if ((ch.children || []).some((gc) => gc.tag === 'Widget')) {
          walk(ch, absX, absY);
        }
      }
    };
    walk(dialogNode, 0, 0);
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

  _mountResolvedDialogItems(container, items, { onButtonClick = null, onWidgetCreated = null } = {}) {
    const fontStack = `"${this.fontFamilyName}", "Cinzel", "Inter", sans-serif`;
    const createdByName = new Map();
    for (const item of items) {
      if (item.w <= 0 || item.h <= 0) continue;
      if (item.kind === 'container') continue;

      if (item.kind === 'button' || item.kind === 'tabbutton') {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cry-ui-button cry-ui-xml-btn';
        if (item.name) btn.id = `cry-ui-${item.name}`;
        btn.textContent = item.text || '';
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
          if (typeof onButtonClick === 'function') onButtonClick(item, btn, e);
        });
        container.appendChild(btn);
        if (item.name) createdByName.set(item.name, btn);
        if (typeof onWidgetCreated === 'function') onWidgetCreated(item, btn);
        continue;
      }

      const div = document.createElement('div');
      div.className = item.kind === 'dialog_bg' ? 'cry-ui-skin cry-ui-dialog-bg' : 'cry-ui-skin';
      if (item.name) div.id = `cry-ui-${item.name}`;
      div.style.left = `${Math.round(item.x)}px`;
      div.style.top = `${Math.round(item.y)}px`;
      div.style.width = `${Math.round(item.w)}px`;
      div.style.height = `${Math.round(item.h)}px`;
      if (item.kind === 'grid' || item.kind === 'staticex' || item.flags.includes('active')) {
        div.style.pointerEvents = 'auto';
      }
      this._applyWidgetBackground(div, item);
      if (item.text && item.kind !== 'grid') {
        const lbl = document.createElement('div');
        lbl.className = 'cry-ui-widget-text';
        lbl.textContent = item.text;
        lbl.style.color = item.textColor;
        lbl.style.fontSize = `${item.fontSize}px`;
        lbl.style.fontFamily = fontStack;
        lbl.style.justifyContent = item.halign === 'right' ? 'flex-end' : item.halign === 'left' ? 'flex-start' : 'center';
        div.appendChild(lbl);
      }
      container.appendChild(div);
      if (item.name) createdByName.set(item.name, div);
      if (typeof onWidgetCreated === 'function') onWidgetCreated(item, div);
    }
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

    const screenTree = await this._ensureDialogTree('serverSelect', 'data/ui/ui_serverselect.xml');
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
        skipNames: new Set([
          'security_button', 'serverList_origin', 'server_grid',
          'server_text_01', 'server_text_02', 'server_text_03', 'server_text_04', 'server_text_05',
          'server_stat_Green', 'server_stat_Yellow', 'server_stat_Orange', 'server_stat_Red', 'server_stat_Gray'
        ])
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

      const statusItem = items.find((it) => it.name === 'server_status_container');
      if (statusItem) {
        const legend = document.createElement('div');
        legend.className = 'cry-ui-server-legend';
        legend.style.left = `${Math.round(statusItem.x)}px`;
        legend.style.top = `${Math.round(statusItem.y)}px`;
        legend.style.width = `${Math.round(statusItem.w)}px`;
        legend.style.height = `${Math.round(statusItem.h)}px`;
        const legendEntries = [
          { dot: '#66df88', label: this.tr('STR_SERVER_FREE') || 'Normal' },
          { dot: '#e5cd55', label: 'Normal' },
          { dot: '#e69342', label: this.tr('STR_SERVER_CROWDED') || 'Cheio' },
          { dot: '#df5252', label: 'Lotado' },
          { dot: '#8c969c', label: this.tr('STR_SERVER_DOWN') || 'Desligado' }
        ];
        for (const le of legendEntries) {
          const span = document.createElement('span');
          span.className = 'cry-ui-legend-item';
          span.innerHTML = `<i class="cry-ui-legend-dot" style="background:${le.dot}"></i>${le.label}`;
          legend.appendChild(span);
        }
        wrap.appendChild(legend);
      }

      const gridEl = widgets.get('main_grid');
      const startBtn = widgets.get('start_button');
      if (gridEl) {
        gridEl.classList.add('cry-ui-xml-server-grid');
        const renderRows = () => {
          gridEl.innerHTML = '';
          for (const srv of this._lastServers) {
            const row = document.createElement('button');
            row.type = 'button';
            row.className = `cry-ui-server-row${srv.id === selectedId ? ' selected' : ''}${srv.online ? '' : ' offline'}`;
            row.dataset.serverId = String(srv.id);

            const nameCol = document.createElement('span');
            nameCol.className = 'cry-ui-server-name';
            nameCol.textContent = srv.name || `World #${srv.id}`;

            const charCol = document.createElement('span');
            charCol.className = 'cry-ui-server-chars';
            charCol.textContent = String(srv.charCount ?? 0);

            const statusCol = document.createElement('span');
            statusCol.className = `cry-ui-server-status ${srv.online ? 'online' : 'offline'}`;
            statusCol.textContent = srv.online
              ? (this.tr('STR_SERVER_FREE') || 'Disponível')
              : (this.tr('STR_SERVER_DOWN') || 'Desligado');

            row.appendChild(nameCol);
            row.appendChild(charCol);
            row.appendChild(statusCol);
            row.addEventListener('click', (e) => {
              e.stopPropagation();
              selectedId = srv.id;
              renderRows();
            });
            row.addEventListener('dblclick', (e) => {
              e.stopPropagation();
              if (srv.online) {
                if (startBtn) startBtn.disabled = true;
                this.protocol?.selectServer(srv.id);
              }
            });
            gridEl.appendChild(row);
          }
        };
        renderRows();
      }
      if (startBtn) startBtn.id = 'cry-ui-btn-server-enter';
      this.rootEl.innerHTML = '';
      this.rootEl.style.display = 'block';
      this.rootEl.appendChild(wrap);
      return;
    }

    // Minimal host fallback when ui_serverselect.xml isn't mounted (e.g. headless DOM tests)
    const backdrop = document.createElement('div');
    backdrop.id = 'cry-ui-server-select';
    backdrop.className = 'cry-ui-stage-backdrop';
    const panel = document.createElement('div');
    panel.className = 'cry-ui-panel cry-ui-server-panel';
    const listEl = document.createElement('div');
    listEl.id = 'cry-ui-server-list';
    listEl.className = 'cry-ui-server-list';
    for (const srv of this._lastServers) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = `cry-ui-server-row${srv.id === selectedId ? ' selected' : ''}`;
      row.textContent = srv.name || String(srv.id);
      row.addEventListener('click', () => { selectedId = srv.id; });
      listEl.appendChild(row);
    }
    const enterBtn = this._makeSkinnedButton('cry-ui-btn-server-enter', this.tr('STR_LOBBY_SERVER__START') || 'OK', 140, 28, () => {
      if (selectedId != null) this.protocol?.selectServer(selectedId);
    });
    panel.appendChild(listEl);
    panel.appendChild(enterBtn);
    backdrop.appendChild(panel);
    this.rootEl.innerHTML = '';
    this.rootEl.style.display = 'block';
    this.rootEl.appendChild(backdrop);
  }

  async renderCharSelectScreen(characters = []) {
    if (!this.rootEl || typeof document === 'undefined') return;
    this.dismissMessageBox();
    this._currentScreenMode = 'char_select';
    this._lastCharacters = Array.isArray(characters) ? characters : [];

    const validSelected = this._lastCharacters.find((c) => c.objectId === this._selectedCharObjectId);
    this._selectedCharObjectId = validSelected ? validSelected.objectId : (this._lastCharacters[0]?.objectId ?? null);
    const selChar = this._lastCharacters.find((c) => c.objectId === this._selectedCharObjectId) || null;

    if (typeof this.onEnterCharSelect === 'function') {
      this.onEnterCharSelect(this._lastCharacters, selChar);
    }

    await this.wasm?.ensureClientCatalogsAsync?.();
    const screenTree = await this._ensureDialogTree('charSelect', 'data/ui/ui_select.xml');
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
        skipNames: new Set(['lobby_option', 'lobby_credit', 'create_option_txt', 'create_team_txt', 'char_reason', 'select_restore'])
      });
      const widgets = this._mountResolvedDialogItems(wrap, items, {
        onButtonClick: (item, btn) => {
          if (item.name === 'start_button') {
            if (this._selectedCharObjectId == null) return;
            btn.disabled = true;
            this.protocol?.enterWorld(this._selectedCharObjectId);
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
          } else if (item.name === 'quit_button' || item.name === 'select_server') {
            this.protocol?.disconnect();
            this.onReturnToLogin?.();
            if (this._lastScreenTree) this._mountLoginDom(this._lastScreenTree, true);
          }
        }
      });

      const listEl = widgets.get('char_list');
      const startBtn = widgets.get('start_button');
      const delBtn = widgets.get('select_delete');
      if (startBtn) startBtn.id = 'cry-ui-btn-enter-world';

      const slotUpSkin = this._resolvePresetSkin('v5_select_menu_slot', 'up');
      const slotSelSkin = this._resolvePresetSkin('v5_select_menu_selected_slot', 'up') || slotUpSkin;
      const slotInfoSkin = this._resolvePresetSkin('v5_select_Info_slot', 'up');

      if (listEl) {
        listEl.classList.add('cry-ui-xml-char-list');
        const scale = dialogRect.scale || 0.7;
        const cardW = Math.round(520 * scale);
        const cardH = Math.round(68 * scale);

        const renderCards = () => {
          listEl.innerHTML = '';
          for (const ch of this._lastCharacters) {
            const isSel = ch.objectId === this._selectedCharObjectId;
            const labels = charLabels.get(ch.objectId) || {};
            const card = document.createElement('button');
            card.type = 'button';
            card.className = `cry-ui-char-slot${isSel ? ' selected' : ''}`;
            card.dataset.objectId = String(ch.objectId);
            card.style.height = `${cardH}px`;

            const skName = isSel ? slotSelSkin : slotUpSkin;
            const bgUrl = skName ? this.renderSkinDataUrl(skName, Math.round(376), 70) : null;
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
              if (typeof this.onEnterCharSelect === 'function') {
                this.onEnterCharSelect(this._lastCharacters, ch);
              }
              renderCards();
            });
            card.addEventListener('dblclick', (e) => {
              e.stopPropagation();
              if (startBtn) startBtn.disabled = true;
              this.protocol?.enterWorld(ch.objectId);
            });
            listEl.appendChild(card);
          }
          if (startBtn) startBtn.disabled = this._selectedCharObjectId == null;
          if (delBtn) delBtn.disabled = this._selectedCharObjectId == null;
        };
        renderCards();
      }

      this.rootEl.innerHTML = '';
      this.rootEl.style.display = 'block';
      this.rootEl.appendChild(wrap);
      return;
    }

    // Minimal host DOM fallback if UI_Select.xml unavailable
    const wrap = document.createElement('div');
    wrap.id = 'cry-ui-char-select';
    wrap.className = 'cry-ui-char-stage';
    const panel = document.createElement('div');
    panel.className = 'cry-ui-panel cry-ui-char-panel';
    const listEl = document.createElement('div');
    listEl.id = 'cry-ui-char-list';
    listEl.className = 'cry-ui-char-list';
    for (const ch of this._lastCharacters) {
      const labels = charLabels.get(ch.objectId) || {};
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `cry-ui-char-card${ch.objectId === this._selectedCharObjectId ? ' selected' : ''}`;
      card.textContent = `${ch.name} - Lv.${ch.level || 1} ${labels.className} | ${labels.worldName}`;
      card.addEventListener('click', () => { this._selectedCharObjectId = ch.objectId; });
      listEl.appendChild(card);
    }
    const enterBtn = this._makeSkinnedButton('cry-ui-btn-enter-world', this.tr('STR_LOBBY_SELECT__START') || 'Start', 220, 32, () => {
      if (this._selectedCharObjectId != null) this.protocol?.enterWorld(this._selectedCharObjectId);
    });
    panel.appendChild(listEl);
    panel.appendChild(enterBtn);
    wrap.appendChild(panel);
    this.rootEl.innerHTML = '';
    this.rootEl.style.display = 'block';
    this.rootEl.appendChild(wrap);
  }

  async _openCreateCharacterModal() {
    if (typeof document === 'undefined') return;
    this.dismissMessageBox();
    const createTree = await this._ensureDialogTree('charCreate', 'data/ui/ui_create.xml');
    if (createTree) await this.prepareUiAssets(createTree);
    await this.wasm?.ensureClientCatalogsAsync?.();

    const startingClassIds = [0, 3, 6, 9, 12, 15];
    const classOptionsHtml = startingClassIds.map((cid) => {
      const label = this.wasm?.resolveClassDisplayNameSync?.(cid) || String(cid);
      return `<option value="${cid}">${label}</option>`;
    }).join('');

    const parent = this.rootEl || document.body;
    const backdrop = document.createElement('div');
    backdrop.id = 'cry-ui-msgbox-backdrop';
    backdrop.className = 'cry-ui-msgbox-backdrop';

    const box = document.createElement('div');
    box.className = 'cry-ui-msgbox cry-ui-create-modal';
    box.style.width = '406px';
    box.style.fontFamily = `"${this.fontFamilyName}", "Cinzel", "Inter", sans-serif`;
    const bgSkin = this._resolvePresetSkin('v4_dialog2', 'up') || 'lobby_dialog_frame';
    const bgUrl = this.renderSkinDataUrl(bgSkin, 406, 330);
    if (bgUrl) {
      box.style.backgroundImage = `url("${bgUrl}")`;
      box.style.backgroundSize = '100% 100%';
    }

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
      const classId = Number(form.querySelector('#cry-create-class')?.value || 0);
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
      this.dismissMessageBox();
      this.renderCharSelectScreen(this.protocol?.characters || []);
      return;
    }
    this.showMessageBox({
      title: this.tr('STR_LOBBY_SELECT__CREATE_CHARACTER') || 'Create',
      message: `${ev.code ?? '?'}`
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

    const ch = this.protocol?.selectedChar || {};
    const worldId = spawnEv?.worldId || ch.mapId || 0;
    const zoneName = (await this.wasm?.resolveWorldDisplayName?.(worldId)) || String(worldId);

    const [basicTree, expTree, radarTree, quickbarTree, startTree, chatTree] = await Promise.all([
      this._ensureDialogTree('basicStatus', 'ui/game_hud_s1/basic_status_dialog.xml'),
      this._ensureDialogTree('expBar', 'ui/game_hud_s1/exp_bar_dialog.xml'),
      this._ensureDialogTree('radarDialog', 'ui/game_hud_s1/radar_dialog.xml'),
      this._ensureDialogTree('quickbarDialog', 'ui/game_hud_s1/quickbar_dialog.xml'),
      this._ensureDialogTree('startDialog', 'ui/game_hud_s1/start_dialog.xml'),
      this._ensureDialogTree('chatDialog', 'ui/game/chat_dialog.xml')
    ]);
    for (const t of [basicTree, expTree, radarTree, quickbarTree, startTree, chatTree]) {
      if (t) await this.prepareUiAssets(t);
    }
    await this._ensureDdsTextureCanvas('textures/ui/v4_hud_s1.dds');
    await this._ensureDdsTextureCanvas('textures/ui/v4_l10n.dds');

    const hud = document.createElement('div');
    hud.id = 'cry-ui-inworld-hud';
    hud.className = 'cry-ui-hud';

    // 1. Official Status Unit Frame (`v4_hud_char_s1` skin from preload/hud_s1.xml + live HP/MP/DP + LV + Name)
    const unit = document.createElement('div');
    unit.id = 'cry-ui-hud-unit';
    unit.className = 'cry-ui-hud-unit';
    const charFrameUrl = this.renderSkinDataUrl('v4_hud_char_s1', 353, 151);
    if (charFrameUrl) {
      unit.classList.add('skinned');
      unit.style.backgroundImage = `url("${charFrameUrl}")`;
      unit.style.backgroundSize = '100% 100%';
    }
    unit.innerHTML = `
      <div class="cry-ui-hud-header">
        <span id="cry-hud-char-name" class="cry-ui-hud-name"></span>
        <span id="cry-hud-char-lvl" class="cry-ui-hud-lvl"></span>
      </div>
      <div class="cry-ui-hud-bars">
        <div class="cry-ui-hud-bar cry-bar-hp"><div id="cry-hud-hp-fill" class="cry-ui-hud-fill"></div><span id="cry-hud-hp-text" class="cry-ui-hud-bartext">HP</span></div>
        <div class="cry-ui-hud-bar cry-bar-mp"><div id="cry-hud-mp-fill" class="cry-ui-hud-fill"></div><span id="cry-hud-mp-text" class="cry-ui-hud-bartext">MP</span></div>
        <div class="cry-ui-hud-bar cry-bar-dp"><div id="cry-hud-dp-fill" class="cry-ui-hud-fill"></div><span id="cry-hud-dp-text" class="cry-ui-hud-bartext">DP</span></div>
      </div>
      <div class="cry-ui-hud-loc">
        <span id="cry-hud-zone"></span>
        <span id="cry-hud-coords"></span>
      </div>
    `;
    unit.querySelector('#cry-hud-char-name').textContent = ch.name || 'Daeva';
    unit.querySelector('#cry-hud-char-lvl').textContent = `LV ${stats?.level || ch.level || 1}`;
    unit.querySelector('#cry-hud-zone').textContent = zoneName;
    unit.querySelector('#cry-hud-coords').textContent = spawnEv
      ? `${Math.round(spawnEv.x || 0)}, ${Math.round(spawnEv.y || 0)}, ${Math.round(spawnEv.z || 0)}`
      : '';

    const subzoneBg = this.renderSkinDataUrl('v4_hud_subzone_name_s1', 134, 38);
    if (subzoneBg) {
      const zEl = unit.querySelector('#cry-hud-zone');
      zEl.style.backgroundImage = `url("${subzoneBg}")`;
      zEl.style.backgroundSize = '100% 100%';
      zEl.classList.add('cry-ui-subzone-badge');
    }

    const vw = window.innerWidth || document.documentElement?.clientWidth || 1280;
    const vh = window.innerHeight || document.documentElement?.clientHeight || 720;

    // 2. Authentic Bottom Docked HUD Dialogs from `UI_GameHUD_s1.xml` (Quickbar, Exp Bar, Start Button, Radar)
    const hudWidgetsLayer = document.createElement('div');
    hudWidgetsLayer.className = 'cry-ui-hud-xml-layer';
    for (const tree of [expTree, quickbarTree, startTree, radarTree]) {
      const dlg = tree?.tag === 'Dialog' ? tree : tree?.children?.find((c) => c.tag === 'Dialog');
      if (!dlg) continue;
      const { items } = this.resolveDialogLayout(dlg, vw, vh, { refScreenW: 1280, refScreenH: 960 });
      this._mountResolvedDialogItems(hudWidgetsLayer, items, {
        onButtonClick: (item) => {
          if (item.name === 'start_button') {
            this.protocol?.disconnect();
            this.onReturnToLogin?.();
            if (this._lastScreenTree) this._mountLoginDom(this._lastScreenTree, true);
          }
        }
      });
    }

    const sysWrap = document.createElement('div');
    sysWrap.id = 'cry-ui-hud-sys';
    sysWrap.className = 'cry-ui-hud-sys';
    const logoutBtn = this._makeSkinnedButton('cry-ui-btn-logout', this.tr('STR_LOBBY_SELECT__TITLE') || 'Personagens', 120, 26, () => {
      this.protocol?.disconnect();
      this.onReturnToLogin?.();
      if (this._lastScreenTree) this._mountLoginDom(this._lastScreenTree, true);
    });
    sysWrap.appendChild(logoutBtn);

    // 3. Official Chat Dialog (`ui/game/chat_dialog.xml`)
    const chat = document.createElement('div');
    chat.id = 'cry-ui-hud-chat';
    chat.className = 'cry-ui-hud-chat';
    const chatTabBg = this.renderSkinDataUrl(this._resolvePresetSkin('v3_chat_tabpage', 'up') || '', 390, 126);
    if (chatTabBg) {
      chat.style.backgroundImage = `url("${chatTabBg}")`;
      chat.style.backgroundSize = '100% 100%';
    }
    const chatLog = document.createElement('div');
    chatLog.id = 'cry-ui-chat-log';
    chatLog.className = 'cry-ui-chat-log';
    const chatInput = document.createElement('input');
    chatInput.id = 'cry-ui-chat-input';
    chatInput.type = 'text';
    chatInput.className = 'cry-ui-chat-input';
    chatInput.placeholder = this.tr('STR_CHAT_DIALOG__CHAT_TABFRAME_CH_TAB_0') || 'Chat';
    chatInput.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        const msg = chatInput.value.trim();
        if (msg) {
          this.protocol?.sendChat(msg, 0);
          chatInput.value = '';
        }
        this.scene?.canvas?.focus?.();
      }
    });
    chat.appendChild(chatLog);
    chat.appendChild(chatInput);

    hud.appendChild(hudWidgetsLayer);
    hud.appendChild(unit);
    hud.appendChild(sysWrap);
    hud.appendChild(chat);

    this.rootEl.innerHTML = '';
    this.rootEl.style.display = 'block';
    this.rootEl.appendChild(hud);
    this._hudEls = {
      unit,
      lvlEl: unit.querySelector('#cry-hud-char-lvl'),
      hpFill: unit.querySelector('#cry-hud-hp-fill'),
      hpText: unit.querySelector('#cry-hud-hp-text'),
      mpFill: unit.querySelector('#cry-hud-mp-fill'),
      mpText: unit.querySelector('#cry-hud-mp-text'),
      dpFill: unit.querySelector('#cry-hud-dp-fill'),
      dpText: unit.querySelector('#cry-hud-dp-text'),
      zoneEl: unit.querySelector('#cry-hud-zone'),
      coordsEl: unit.querySelector('#cry-hud-coords'),
      chatLog
    };
    if (stats) this.updatePlayerStats(stats);
  }

  updatePlayerStats(stats) {
    if (!stats || !this._hudEls) return;
    const { lvlEl, hpFill, hpText, mpFill, mpText, dpFill, dpText } = this._hudEls;
    if (lvlEl && stats.level) lvlEl.textContent = `LV ${stats.level}`;
    const maxHp = Math.max(1, Number(stats.maxHp || 100));
    const curHp = Math.max(0, Number(stats.hp ?? maxHp));
    if (hpFill) hpFill.style.width = `${Math.min(100, Math.round((curHp / maxHp) * 100))}%`;
    if (hpText) hpText.textContent = `HP ${curHp} / ${maxHp}`;

    const maxMp = Math.max(1, Number(stats.maxMp || 100));
    const curMp = Math.max(0, Number(stats.mp ?? maxMp));
    if (mpFill) mpFill.style.width = `${Math.min(100, Math.round((curMp / maxMp) * 100))}%`;
    if (mpText) mpText.textContent = `MP ${curMp} / ${maxMp}`;

    const maxDp = Math.max(1, Number(stats.maxDp || 4000));
    const curDp = Math.max(0, Number(stats.dp ?? 0));
    if (dpFill) dpFill.style.width = `${Math.min(100, Math.round((curDp / maxDp) * 100))}%`;
    if (dpText) dpText.textContent = `DP ${curDp} / ${maxDp}`;
  }

  updateWorldCoords(x, y, z) {
    if (this._hudEls?.coordsEl) {
      this._hudEls.coordsEl.textContent = `${Math.round(x)}, ${Math.round(y)}, ${Math.round(z)}`;
    }
  }

  appendChatMessage(ev) {
    const log = this._hudEls?.chatLog;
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
