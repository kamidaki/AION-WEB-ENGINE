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

    this.skins = new Map();
    this.presets = new Map();
    this.textureCanvases = new Map();
    this.spriteDataUrls = new Map();
    this.fontLoaded = false;
    this.fontFamilyName = 'AIONAtreia';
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
      const resolved = this.wasm.lookupString(raw);
      if (resolved && resolved !== raw) return resolved;
    }
    return raw;
  }

  async loadSkinCatalog() {
    if (!this.wasm?.initialized) return { skinCount: 0, presetCount: 0 };
    const xmlEntries = this.wasm.listEntries('.xml');
    const skinFiles = xmlEntries.filter((e) =>
      /(?:^|\/)(?:preload\/)?(?:v3_lobby|v4_lobby|login|ver4|ver5|version4|version5)\.xml$/i.test(e)
    );
    // Process lower version bases first so ver5 / v4_lobby / login take precedence cleanly
    const ordered = skinFiles.sort((a, b) => a.localeCompare(b));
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

      const walkWidgets = (node, px = 0, py = 0) => {
        for (const ch of (node.children || [])) {
          if (ch.tag !== 'Widget') continue;
          const flags = String(ch.attrs?.flag || '').toLowerCase();
          if (flags.includes('not_visible')) continue;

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
        if (this._lastScreenTree && this.rootEl && this.rootEl.style.display !== 'none') {
          this._mountLoginDom(this._lastScreenTree, true);
        }
      };
      window.addEventListener('resize', this._lastResizeHandler, { passive: true });
    }

    return { ok: true, widgetCount: this.rootEl.children.length };
  }

  _mountLoginDom(screenTree, preserveValues = false) {
    if (!this.rootEl || typeof document === 'undefined') return;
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
    const cfgAddr = this.wasm?.clientConfig?.serverAddr || {};
    const okBtn = typeof document !== 'undefined' ? document.getElementById('cry-ui-ok') : null;
    if (okBtn) okBtn.disabled = true;

    let errorHandled = false;
    const baseOnError = this._baseProtoOnError || (this._baseProtoOnError = this.protocol.onError);
    const baseOnServers = this._baseProtoOnServers || (this._baseProtoOnServers = this.protocol.onServers);

    const showConnError = (rawErr) => {
      if (errorHandled) return;
      errorHandled = true;
      this._isSubmittingLogin = false;
      if (okBtn) okBtn.disabled = false;
      const fallbackMsg = this.tr('STR_LOGIN_ERROR_CONNECTION_FAIL');
      const finalMsg = (fallbackMsg && fallbackMsg !== 'STR_LOGIN_ERROR_CONNECTION_FAIL')
        ? fallbackMsg
        : (rawErr || 'Não é possível conectar-se ao servidor de login.');
      this.showMessageBox({
        title: this.tr('STR_LOBBY_LOGIN__TITLE') || 'Conectar',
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
        loginHost: cfgAddr.host || null,
        loginPort: cfgAddr.port || null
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
    if (!this.rootEl || typeof document === 'undefined') return;
    const title = this.tr('STR_LOBBY_SERVER__TITLE') || 'Selecione servidor';
    const itemsHtml = servers.length === 0
      ? 'Nenhum servidor disponível.'
      : '';
    this.showMessageBox({
      title,
      message: servers.length
        ? `Servidores online (${servers.length}): clique em OK para entrar.`
        : itemsHtml,
      onConfirm: () => {
        if (servers.length > 0) this.protocol?.selectServer(servers[0].id);
      }
    });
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
