// frontend/js/ui/assets/CryUiAssetCatalog.js
// LRU caches, PAK skin/atlas indexing, DDS icon hydration, font loading, L10N string lookup & UI click SFX.

import { parseRect, parseColorRgba, renderTiledNineSlice } from '../pak/PakStylePrimitives.js';
import { resolveBraStringtableFixup } from '../l10n/BraStringtableFixups.js';

export const cryUiAssetCatalogMethods = {
  _lruGet(map, key) {
    if (!map.has(key)) return undefined;
    const val = map.get(key);
    map.delete(key);
    map.set(key, val);
    return val;
  },

  _lruSet(map, key, val, maxSize) {
    if (map.has(key)) {
      map.delete(key);
    } else if (map.size >= maxSize) {
      const oldest = map.keys().next().value;
      if (oldest !== undefined) map.delete(oldest);
    }
    map.set(key, val);
  },

  async resolveIconDataUrlAsync(iconName) {
    const clean = String(iconName || '').trim().replace(/\\/g, '/').replace(/\.dds$/i, '').toLowerCase();
    if (!clean || typeof document === 'undefined') return null;
    const cached = this._lruGet(this._iconDataUrls, clean);
    if (cached !== undefined) return cached;
    if (!this._iconInflight) this._iconInflight = new Map();
    if (this._iconInflight.has(clean)) return this._iconInflight.get(clean);

    const base = `${clean.split('/').pop()}.dds`;
    const candidates = [
      `items/${clean}.dds`,
      `items/special/${clean}.dds`,
      `items/special2/${clean}.dds`,
      `europe/items/${clean}.dds`,
      `skills/${clean}.dds`,
      `skills/special/${clean}.dds`,
      `data/items/${clean}.dds`,
      `data/skills/${clean}.dds`,
      `textures/ui/icons/${clean}.dds`,
      `textures/ui/itemicon/${clean}.dds`,
      `textures/ui/skillicon/${clean}.dds`,
      `textures/ui/${clean}.dds`,
      `${clean}.dds`
    ];

    const findInMountedIndex = () => {
      const idx = this.wasm?._ensureEntryIndex?.();
      if (idx?.ddsByFull && idx?.ddsByBase) {
        for (const c of candidates) {
          const hit = idx.ddsByFull.get(c);
          if (hit) return hit;
        }
        const byBase = idx.ddsByBase.get(base);
        if (byBase) return byBase;
        return null;
      }
      const ddsEntries = this.wasm?.listEntries?.('.dds') || [];
      for (const c of candidates) {
        const hit = ddsEntries.find((e) => e.replace(/\\/g, '/').toLowerCase() === c);
        if (hit) return hit;
      }
      return ddsEntries.find((e) => {
        const low = e.replace(/\\/g, '/').toLowerCase();
        return low.endsWith(`/${base}`) || low === base;
      }) || null;
    };

    const p = (async () => {
      let matched = findInMountedIndex();
      if (!matched) {
        try {
          await this.wasm?.locateAndMountMissingPaks?.([
            `items/${clean}.dds`,
            `items/special/${clean}.dds`,
            `items/special2/${clean}.dds`,
            `europe/items/${clean}.dds`,
            `skills/${clean}.dds`,
            `textures/ui/icons/${clean}.dds`,
            `${clean}.dds`
          ]);
        } catch { }
        matched = findInMountedIndex();
      }
      if (!matched) {
        this._lruSet(this._iconDataUrls, clean, null, this._maxIconDataUrls);
        return null;
      }
      const cv = await this._ensureDdsTextureCanvas(matched, true);
      if (!cv || typeof cv.toDataURL !== 'function') {
        this._lruSet(this._iconDataUrls, clean, null, this._maxIconDataUrls);
        return null;
      }
      // CryEngine pads 40x40 item/skill icons into top-left of 64x64 POT DDS textures;
      // detect transparent/black right+bottom padding and crop tightly so icons fill 100% of every slot.
      let outCv = cv;
      if (cv.width >= 48 && cv.height >= 48 && typeof document !== 'undefined') {
        try {
          const sctx = cv.getContext?.('2d');
          const img = sctx?.getImageData?.(0, 0, cv.width, cv.height);
          if (img?.data) {
            const d = img.data;
            const w = cv.width;
            const h = cv.height;
            let maxX = 0;
            let maxY = 0;
            for (let y = 0; y < h; y++) {
              const row = y * w;
              for (let x = 0; x < w; x++) {
                const o = (row + x) * 4;
                if (d[o + 3] > 14 && (d[o] + d[o + 1] + d[o + 2]) > 8) {
                  if (x > maxX) maxX = x;
                  if (y > maxY) maxY = y;
                }
              }
            }
            const cropW = maxX + 1;
            const cropH = maxY + 1;
            if (cropW >= 24 && cropH >= 24 && (cropW <= w - 8 || cropH <= h - 8)) {
              const side = Math.min(w, h, Math.max(cropW, cropH));
              const snapped = (side >= 38 && side <= 42) ? Math.min(w, h, 40) : side;
              const cropped = document.createElement('canvas');
              cropped.width = snapped;
              cropped.height = snapped;
              const cctx = cropped.getContext?.('2d');
              if (cctx) {
                cctx.drawImage(cv, 0, 0, snapped, snapped, 0, 0, snapped, snapped);
                outCv = cropped;
              }
            }
          }
        } catch { }
      }
      const url = outCv.toDataURL('image/png');
      this._lruSet(this._iconDataUrls, clean, url, this._maxIconDataUrls);
      return url;
    })().finally(() => {
      this._iconInflight?.delete(clean);
    });
    this._iconInflight.set(clean, p);
    return p;
  },

  tr(keyOrText) {
    const raw = String(keyOrText || '').trim();
    if (!raw) return '';
    if (this.wasm?.lookupString && /^STR_[A-Z0-9_]+$/i.test(raw)) {
      const activeLang = this.wasm?.clientConfig?.activeLanguage || '';
      const braFix = resolveBraStringtableFixup(raw, activeLang);
      if (braFix !== null) return braFix;
      if (/^STR_CHAT_DIALOG__CHAT_TABFRAME_CH_TAB_[1-5]$/i.test(raw)) {
        return '';
      }
      const serverNewMatch = /^STR_SERVER_(FREE|NORMAL|CROWDED|FULL|DOWN)(?:_NEW)?$/i.exec(raw);
      if (serverNewMatch) {
        const direct = this.wasm.lookupString(raw);
        if (direct && direct !== raw) return direct;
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
      if (resolved && resolved !== key) {
        return resolved.replace(/\bbate\s+-papo\b/gi, 'bate-papo').replace(/\bpalavra\s+-chave\b/gi, 'palavra-chave');
      }
      const isBra = /^bra$/i.test(activeLang);
      const CREATE_DESC_FALLBACKS = isBra ? {
        STR_LOBBY_CREATE_DESCRIPTION_PRESET_01: 'Recomendados',
        STR_LOBBY_CREATE_DESCRIPTION_PRESET_02: 'Avançado',
        STR_LOBBY_CREATE_DESCRIPTION_PRESET_BODY: 'Predefinição Física',
        STR_LOBBY_CREATE_DESCRIPTION_DRESSUP: 'Prévia',
        STR_LOBBY_CREATE_DESCRIPTION_ROTATION: 'Girar',
        STR_LOBBY_CREATE_DESCRIPTION_MOUSE: 'Roda: Zoom +/-'
      } : {
        STR_LOBBY_CREATE_DESCRIPTION_PRESET_01: 'Recommended',
        STR_LOBBY_CREATE_DESCRIPTION_PRESET_02: 'Advanced',
        STR_LOBBY_CREATE_DESCRIPTION_PRESET_BODY: 'Body Preset',
        STR_LOBBY_CREATE_DESCRIPTION_DRESSUP: 'Preview',
        STR_LOBBY_CREATE_DESCRIPTION_ROTATION: 'Rotate',
        STR_LOBBY_CREATE_DESCRIPTION_MOUSE: 'Wheel: Zoom In/Out'
      };
      if (CREATE_DESC_FALLBACKS[raw]) return CREATE_DESC_FALLBACKS[raw];
    }
    return raw;
  },

  _cleanDisplayText(txt) {
    let clean = String(txt || '').trim();
    if (!clean || /^STR_[A-Z0-9_]+$/i.test(clean)) return '';
    if (/[\uAC00-\uD7AF]/.test(clean)) return '';
    clean = clean
      .replace(/\[%[^\]]+\]\s*/g, '')
      .replace(/&lt;br\s*\/?&gt;|<br\s*\/?>/gi, ' ')
      .replace(/&lt;\/?font[^&]*&gt;|<\/?font[^>]*>/gi, '')
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, '&')
      .replace(/InventÁrio/g, 'Inventário')
      .replace(/NÚmero/g, 'Número')
      .replace(/VariÁvel/g, 'Variável')
      .replace(/MissÕes/g, 'Missões')
      .replace(/OpçÕes/g, 'Opções')
      .replace(/InformaçÕes/g, 'Informações')
      .replace(/ProprietÁrio/g, 'Proprietário')
      .replace(/ConteÚdo/g, 'Conteúdo')
      .replace(/LeilÃo/g, 'Leilão')
      .replace(/BÁsico/g, 'Básico')
      .replace(/PrÓprio/g, 'Próprio')
      .replace(/PrÓximos/g, 'Próximos')
      .replace(/AnimaçÃo/g, 'Animação')
      .replace(/\bTtulo\b/g, 'Título')
      .replace(/\s+/g, ' ')
      .trim();
    return clean;
  },

  _collectFontShaders(node) {
    if (!node || typeof node !== 'object') return;
    if (!this.fontShaders) this.fontShaders = new Map();
    if (/^fontshader$/i.test(node.tag || '') && node.attrs?.name) {
      const fNode = (node.children || []).find((c) => /^font$/i.test(c.tag || ''));
      if (fNode?.attrs) {
        const fa = fNode.attrs;
        this.fontShaders.set(String(node.attrs.name).trim().toLowerCase(), {
          name: String(node.attrs.name).trim(),
          fontName: String(fa.name || 'Vera').trim(),
          logicalSize: Math.abs(Number(fa.logical_size) || 12),
          color: fa.color ? parseColorRgba(fa.color, null, null, true) : null,
          over: fa.over ? parseColorRgba(fa.over, null, null, true) : null,
          selected: fa.selected ? parseColorRgba(fa.selected, null, null, true) : null,
          disabled: fa.disabled ? parseColorRgba(fa.disabled, null, null, true) : null,
          shadow: String(fa.shadow || '').toLowerCase() === 'true'
        });
      }
    }
    if (Array.isArray(node.children)) {
      for (const ch of node.children) this._collectFontShaders(ch);
    }
  },

  getFontShader(shaderName) {
    if (!shaderName || !this.fontShaders) return null;
    return this.fontShaders.get(String(shaderName).trim().toLowerCase()) || null;
  },

  getUiFontStack(shaderName = '') {
    const sh = this.getFontShader(shaderName);
    const fn = String(sh?.fontName || '').toLowerCase();
    if (fn.includes('hansrf')) {
      return '"AionHanSrf", "AionUiSans", "DejaVu Sans", "Segoe UI", sans-serif';
    }
    return `"${this.uiFontFamilyName || 'AionUiSans'}", "DejaVu Sans", "Segoe UI", "Inter", sans-serif`;
  },

  _collectColorTable(node) {
    if (!node || typeof node !== 'object') return;
    if (node.tag === 'color' && node.attrs?.desc && node.attrs?.value) {
      const css = parseColorRgba(node.attrs.value, null, null, true);
      if (css) this.colorTable.set(String(node.attrs.desc).trim().toLowerCase(), css);
    }
    if (Array.isArray(node.children)) {
      for (const ch of node.children) this._collectColorTable(ch);
    }
  },

  async loadSkinCatalog() {
    if (!this.wasm?.initialized) return { skinCount: 0, presetCount: 0 };
    const xmlEntries = this.wasm.listEntries('.xml') || [];

    // 1. Parse official ui_colortable.xml & fonts/fontshader.xml if mounted
    const colorEntry = xmlEntries.find((e) => /(?:^|\/)ui_colortable\.xml$/i.test(e));
    if (colorEntry) {
      const colorDec = await this.wasm.decodeXmlFromPakAsync(colorEntry);
      if (colorDec?.ok && colorDec.tree) {
        this._collectColorTable(colorDec.tree);
      }
    }
    const fontShaderEntry = xmlEntries.find((e) => /(?:^|\/)fonts\/fontshader\.xml$/i.test(e))
      || xmlEntries.find((e) => /(?:^|\/)fonts\/fontshader_notosans\.xml$/i.test(e));
    if (fontShaderEntry) {
      const fsDec = await this.wasm.decodeXmlFromPakAsync(fontShaderEntry);
      if (fsDec?.ok && fsDec.tree) {
        this._collectFontShaders(fsDec.tree);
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
      .filter((f) => !seenFiles.has(f) && !(preloadOrder.length > 0 && /(?:^|\/)v4_lobby\.xml$/i.test(f)))
      .sort((a, b) => (weight(a) - weight(b)) || a.localeCompare(b));
    const finalOrder = preloadOrder.length > 0 ? [...remaining, ...ordered] : [...ordered, ...remaining];

    for (const file of finalOrder) {
      const dec = await this.wasm.decodeXmlFromPakAsync(file);
      if (!dec?.ok || !dec.tree) continue;
      this._indexSkinTree(dec.tree);
    }
    return { skinCount: this.skins.size, presetCount: this.presets.size, colorCount: this.colorTable.size };
  },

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
  },

  async ensureAtreiaFontLoaded() {
    if (this.fontLoaded || typeof document === 'undefined' || typeof FontFace === 'undefined') return false;
    try {
      const ttfEntries = this.wasm.listEntries('.ttf') || [];
      const otfEntries = this.wasm.listEntries('.otf') || [];
      const allFonts = [...ttfEntries, ...otfEntries];
      const loadFace = async (familyName, entryPath, weight = '400') => {
        if (!entryPath) return false;
        const bytes = await this.wasm.readEntryBytesAsync(entryPath);
        if (!bytes || bytes.byteLength < 1024) return false;
        const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        const face = new FontFace(familyName, buf, { weight, style: 'normal' });
        await face.load();
        if (face.status === 'loaded') {
          document.fonts.add(face);
          return true;
        }
        return false;
      };

      // Native fonts/fontshader.xml maps UI body fonts to Vera / DejaVuSans (full crisp PT-BR diacritics!)
      const uiSansRegular = allFonts.find((e) => /(?:^|\/)dejavusans\.ttf$/i.test(e))
        || allFonts.find((e) => /(?:^|\/)vera\.ttf$/i.test(e))
        || allFonts.find((e) => /(?:^|\/)notosanskr-medium\.ttf$/i.test(e))
        || allFonts[0];
      const uiSansBold = allFonts.find((e) => /(?:^|\/)notosanskr-bold\.ttf$/i.test(e))
        || allFonts.find((e) => /(?:bold|bd)\.(?:ttf|otf)$/i.test(e))
        || uiSansRegular;
      const hanSrfEntry = allFonts.find((e) => /(?:^|\/)hansrf\.ttf$/i.test(e));
      const atreiaEntry = allFonts.find((e) => /aionatreia\.ttf$/i.test(e)) || uiSansRegular;

      const uiFamily = this.uiFontFamilyName || 'AionUiSans';
      const loadedUiReg = await loadFace(uiFamily, uiSansRegular, '400').catch(() => false);
      await loadFace(uiFamily, uiSansBold, '700').catch(() => false);
      if (hanSrfEntry) {
        await loadFace('AionHanSrf', hanSrfEntry, '400').catch(() => false);
      }
      const loadedAtreia = await loadFace(this.fontFamilyName, atreiaEntry, '400').catch(() => false);
      if (loadedAtreia) {
        await loadFace(this.fontFamilyName, atreiaEntry, '700').catch(() => false);
      }
      this.fontLoaded = Boolean(loadedUiReg || loadedAtreia);
      return this.fontLoaded;
    } catch {
      return false;
    }
  },

  async _ensureDdsTextureCanvas(texPathRaw, skipMountLookup = false) {
    const clean = String(texPathRaw || '').trim().replace(/\\/g, '/').toLowerCase();
    if (!clean) return null;
    const normDds = clean.endsWith('.dds') ? clean : `${clean}.dds`;
    const cached = this._lruGet(this.textureCanvases, normDds);
    if (cached !== undefined) return cached;

    if (!skipMountLookup) {
      await this.wasm.locateAndMountMissingPaks?.([normDds]);
    }
    const tex = await this.wasm.loadDdsFromPakAsync(normDds);
    if (!tex || !tex.rgbaData || !tex.width || !tex.height) {
      this._lruSet(this.textureCanvases, normDds, null, this._maxTextureCanvases);
      return null;
    }

    if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
      const stub = { width: tex.width, height: tex.height, rgbaData: tex.rgbaData };
      this._lruSet(this.textureCanvases, normDds, stub, this._maxTextureCanvases);
      return stub;
    }

    const cv = document.createElement('canvas');
    cv.width = tex.width;
    cv.height = tex.height;
    const ctx = cv.getContext('2d');
    const imgData = new ImageData(new Uint8ClampedArray(tex.rgbaData), tex.width, tex.height);
    ctx.putImageData(imgData, 0, 0);
    this._lruSet(this.textureCanvases, normDds, cv, this._maxTextureCanvases);
    return cv;
  },

  _collectRequiredTexturesFromTree(node, texSet = new Set()) {
    if (!node || typeof node !== 'object') return texSet;

    const addSkinTex = (skinName) => {
      const sk = this.skins.get(skinName);
      if (sk?.attrs?.texture) texSet.add(sk.attrs.texture);
    };
    const addPresetTex = (presetName) => {
      if (!presetName) return;
      const pr = this.presets.get(presetName);
      if (pr?.states) {
        for (const skName of Object.values(pr.states)) addSkinTex(skName);
      }
      if (pr?.statesByMain) {
        for (const skName of Object.values(pr.statesByMain)) addSkinTex(skName);
      }
      addSkinTex(presetName);
    };

    if (node.tag === 'Skin' && node.attrs?.name) {
      addSkinTex(node.attrs.name);
    }
    if (node.attrs?.preset) addPresetTex(node.attrs.preset);
    if (node.attrs?.close_preset) addPresetTex(node.attrs.close_preset);
    if (Array.isArray(node.children)) {
      for (const ch of node.children) this._collectRequiredTexturesFromTree(ch, texSet);
    }
    return texSet;
  },

  renderSkinDataUrl(skinName, targetW, targetH) {
    if (!skinName || typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
    const sk = this.skins.get(skinName);
    if (!sk) return null;
    const a = sk.attrs;
    const w = Math.max(1, Math.round(targetW));
    const h = Math.max(1, Math.round(targetH));
    const cacheKey = `${skinName}:${w}x${h}`;
    const cachedUrl = this._lruGet(this.spriteDataUrls, cacheKey);
    if (cachedUrl !== undefined) return cachedUrl;

    const texKey = String(a.texture || '').trim().replace(/\\/g, '/').toLowerCase();
    const normDds = texKey.endsWith('.dds') ? texKey : `${texKey}.dds`;
    const atlas = this._lruGet(this.textureCanvases, normDds);
    if (!atlas || typeof atlas.getContext !== 'function') return null;

    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const ctx = out.getContext('2d');
    ctx.imageSmoothingEnabled = true;

    if (a.type === 'tiled' || a.src_middle_middle || a.src_left_middle) {
      renderTiledNineSlice(ctx, atlas, a, w, h);
    } else if (a.src_image) {
      const [sx, sy, sw, sh] = parseRect(a.src_image);
      if (sw > 0 && sh > 0) {
        ctx.drawImage(atlas, sx, sy, sw, sh, 0, 0, w, h);
      }
    }

    const url = out.toDataURL('image/png');
    this._lruSet(this.spriteDataUrls, cacheKey, url, this._maxSpriteDataUrls);
    return url;
  },

  renderTintedSkinDataUrl(skinName, targetW, targetH, tintCss = '#56d136') {
    if (!skinName || typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
    const sk = this.skins.get(skinName);
    if (!sk) return null;
    const a = sk.attrs;
    const w = Math.max(1, Math.round(targetW));
    const h = Math.max(1, Math.round(targetH));
    const tintKey = String(tintCss || '').trim().toLowerCase();
    const cacheKey = `${skinName}:${w}x${h}:tint:${tintKey}`;
    const cachedUrl = this._lruGet(this.spriteDataUrls, cacheKey);
    if (cachedUrl !== undefined) return cachedUrl;

    const texKey = String(a.texture || '').trim().replace(/\\/g, '/').toLowerCase();
    const normDds = texKey.endsWith('.dds') ? texKey : `${texKey}.dds`;
    const atlas = this._lruGet(this.textureCanvases, normDds);
    if (!atlas || typeof atlas.getContext !== 'function') return null;

    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const ctx = out.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    if (a.type === 'tiled' || a.src_middle_middle || a.src_left_middle) {
      renderTiledNineSlice(ctx, atlas, a, w, h);
    } else if (a.src_image) {
      const [sx, sy, sw, sh] = parseRect(a.src_image);
      if (sw > 0 && sh > 0) ctx.drawImage(atlas, sx, sy, sw, sh, 0, 0, w, h);
    }
    if (tintCss) {
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = tintCss;
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'source-over';
    }
    const url = out.toDataURL('image/png');
    this._lruSet(this.spriteDataUrls, cacheKey, url, this._maxSpriteDataUrls);
    return url;
  },

  async prepareUiAssets(screenTreeOrTrees) {
    if (this.skins.size === 0) await this.loadSkinCatalog();
    await this.ensureAtreiaFontLoaded();
    const trees = Array.isArray(screenTreeOrTrees) ? screenTreeOrTrees : [screenTreeOrTrees];
    const requiredTex = new Set();
    for (const t of trees) {
      if (t) this._collectRequiredTexturesFromTree(t, requiredTex);
    }
    const coreSkins = [
      'lobby_dialog_frame', 'lobby_button_default_up', 'v3_hud_char', 'v4_hud_char_s1',
      'v3_hud_radar', 'v3_hud_radar_wnd', 'v3_hud_radar_sight_back', 'v3_hud_dp',
      'v3_fly_gauge_fly_time_bg', 'v3_fly_gauge_fly_time01', 'v3_fly_gauge_fly_time_warn',
      'v3_hud_map_sun', 'v3_hud_map_moon', 'v3_target_dist_bg', 'v4_target_same',
      'v3_chat_write_frame', 'v3_move_marker', 'v4_quest_ind_bullet', 'v4_tooltip',
      'v3_dialog02', 'v4_dialog', 'v3_msgbox', 'v3_close3_up', 'v3_tab01_button_up',
      'v4_check_uncheck', 'v3_quickbar_slot_bg', 'v3_slot_bg',
      'inventory_lock_up', 'inventory_lock_disable', 'v5_paperdoll_bg'
    ];
    for (const skName of coreSkins) {
      const sk = this.skins.get(skName);
      if (sk?.attrs?.texture) requiredTex.add(sk.attrs.texture);
    }
    const missingPaths = [];
    for (const t of requiredTex) {
      const clean = String(t || '').trim().replace(/\\/g, '/').toLowerCase();
      if (!clean) continue;
      const normDds = clean.endsWith('.dds') ? clean : `${clean}.dds`;
      if (!this.textureCanvases.has(normDds)) missingPaths.push(normDds);
    }
    if (missingPaths.length > 0) {
      await this.wasm?.locateAndMountMissingPaks?.(missingPaths);
      await Promise.all(missingPaths.map((p) => this._ensureDdsTextureCanvas(p, true)));
    }
    return { texturesLoaded: requiredTex.size };
  },


  async prewarmInventoryIcons() {
    if (!this.wasm || !this.protocol || typeof document === 'undefined') return 0;
    const inv = [...(this.protocol.inventoryItems?.values?.() || []), ...(this.protocol.equippedItems?.values?.() || [])];
    if (inv.length === 0) return 0;
    try {
      if (typeof this.wasm.ensureClientCatalogsAsync === 'function') {
        await this.wasm.ensureClientCatalogsAsync();
      }
    } catch { }
    const iconNames = [];
    const seen = new Set();
    for (const it of inv) {
      const tid = Number(it?.templateId || it?.itemId || 0);
      if (!tid || tid === 182400001) continue;
      const tpl = this.wasm.lookupItemById?.(tid) || null;
      const nm = String(tpl?.iconName || '').trim();
      if (!nm) continue;
      const low = nm.toLowerCase();
      if (!seen.has(low) && !this._iconDataUrls?.has?.(low)) {
        seen.add(low);
        iconNames.push(nm);
      }
    }
    if (iconNames.length === 0) return 0;
    await Promise.allSettled(iconNames.slice(0, 36).map((nm) => this.resolveIconDataUrlAsync(nm)));
    return iconNames.length;
  },

  _playUiSound(kind = 'click', volume = 0.72) {
    try {
      const cat = this.scene?.wasmAudioCatalog || {};
      const map = {
        click: cat.uiClick,
        open: cat.uiClick,
        close: cat.uiClose || cat.uiClick,
        hover: cat.uiHover,
        error: cat.uiError || cat.uiClose || cat.uiClick,
        info: cat.uiInfo || cat.uiClick
      };
      const uiSnd = map[kind] || cat.uiClick;
      if (uiSnd && this.wasm?.playSound2D && this.scene?.soundBridge?.ctx?.state === 'running') {
        this.wasm.playSound2D(uiSnd, volume, false);
        this.scene.soundBridge.drainWasmCommands();
      }
    } catch { }
  },

  _playUiClickSound() {
    this._playUiSound('click', 0.72);
  },

  _playUiHoverSound() {
    this._playUiSound('hover', 0.36);
  },

  _playUiCloseSound() {
    this._playUiSound('close', 0.65);
  }

};
