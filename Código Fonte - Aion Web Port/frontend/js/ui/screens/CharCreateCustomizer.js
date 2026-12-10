// frontend/js/ui/screens/CharCreateCustomizer.js
// Step-3 character appearance customizer (presets, skin/hair/eye/lip palettes, sliders, voice) & fallback form.

import { packRgbBytesToAionColor, aionColorToCssHex } from '../assets/CryUiHelpers.js';

export const charCreateCustomizerMethods = {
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
      app._userCustomized = true;
      const previewPayload = {
        _isCreate: true,
        _createStep: 3,
        _raceChosen: true,
        race: state.race,
        gender: state.gender,
        classId: state.classId,
        name: state.charName || '',
        appearance: app,
        _armorMode: state.armorMode || 'class'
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
      inner.style.fontSize = '11px';
      inner.style.justifyContent = 'center';
      inner.style.color = '#e4ebf4';
    };

    const cLangCfg = this.wasm?.clientConfig;
    const cLangRaw = String(cLangCfg?.activeLanguage || '');
    const cLangEff = /^mob$/i.test(cLangRaw) ? String(cLangCfg?.desktopBaseLanguage || 'bra') : cLangRaw;
    const isBraLang = /^(bra|pt(-br)?)$/i.test(cLangEff);
    const customizerWords = isBraLang
      ? { hair: 'Cabelo', face: 'Rosto', decor: 'Decor', tattoo: 'Tatuagem', contour: 'Contorno', voice: 'Voz', none: 'Nenhuma', expr: 'Expressão' }
      : { hair: 'Hair', face: 'Face', decor: 'Decor', tattoo: 'Tattoo', contour: 'Contour', voice: 'Voice', none: 'None', expr: 'Expression' };

    const syncLabelsAndSliders = () => {
      const f1Val = Number(app.expression ?? app.sliders?.[2] ?? 0);
      const f2Val = Number(app.tattoo ?? app.sliders?.[0] ?? 0);
      const bumpVal = Number(app.faceContour ?? app.sliders?.[1] ?? 0);
      setStaticLabel('hair_name', `${customizerWords.hair} ${Number(app.hair ?? 1)} / ${info.hairCount}`);
      setStaticLabel('face_name', `${customizerWords.face} ${Number(app.face ?? 1)} / ${info.faceCount}`);
      setStaticLabel('feature1_name', `${customizerWords.decor} ${f1Val + 1} / ${info.feature1Count}`);
      setStaticLabel('feature2_name', `${customizerWords.tattoo} ${f2Val + 1} / ${info.feature2Count}`);
      setStaticLabel('bump_name', `${customizerWords.contour} ${bumpVal + 1} / ${info.bumpCount}`);
      setStaticLabel('voice_name', `${customizerWords.voice} ${Number(app.voice || 0) + 1} / ${info.voiceCount}`);
      const exprVal = Number(app.faceExpression || 0);
      setStaticLabel('expression_name', exprVal === 0 ? customizerWords.none : `${customizerWords.expr} ${exprVal}`);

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
    bindCycle('expression_prev', 'expression_next', () => app.faceExpression || 0, (v) => {
      app.faceExpression = v;
    }, Math.max(1, (info.expressionCount || 7) - 1), 0);
    bindCycle('voice_prev', 'voice_next', () => app.voice, (v) => { app.voice = v; }, Math.max(0, info.voiceCount - 1), 0);

    widgets.get('voice_listen')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.wasm?.playVoicePreviewAsync?.({ race: state.race, gender: state.gender, classId: state.classId, voiceIdx: app.voice || 0 }).catch(() => { });
    });

    const hsvToRgb = (h, s, v) => {
      const hh = (((h % 360) + 360) % 360) / 60;
      const c = v * s;
      const x = c * (1 - Math.abs((hh % 2) - 1));
      const m = v - c;
      let r = 0, g = 0, b = 0;
      if (hh < 1) [r, g, b] = [c, x, 0];
      else if (hh < 2) [r, g, b] = [x, c, 0];
      else if (hh < 3) [r, g, b] = [0, c, x];
      else if (hh < 4) [r, g, b] = [0, x, c];
      else if (hh < 5) [r, g, b] = [x, 0, c];
      else [r, g, b] = [c, 0, x];
      return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
    };
    const rgbToHsv = (r, g, b) => {
      const rn = r / 255, gn = g / 255, bn = b / 255;
      const mx = Math.max(rn, gn, bn), mn = Math.min(rn, gn, bn), d = mx - mn;
      let h = 0;
      if (d > 1e-5) {
        if (mx === rn) h = 60 * (((gn - bn) / d) % 6);
        else if (mx === gn) h = 60 * ((bn - rn) / d + 2);
        else h = 60 * ((rn - gn) / d + 4);
      }
      if (h < 0) h += 360;
      return [h, mx > 1e-5 ? d / mx : 0, mx];
    };
    const unpackAionRgb = (colInt) => {
      const n = Number(colInt) >>> 0;
      return [n & 0xFF, (n >>> 8) & 0xFF, (n >>> 16) & 0xFF];
    };

    const pickerSyncFns = [];
    const wirePalette = (prefix, fieldKey, pickerWidgetName, palette, spectrumKind = 'rainbow') => {
      const pickerHost = widgets.get(pickerWidgetName);
      let syncPicker = null;
      if (pickerHost && typeof document !== 'undefined') {
        const initRgb = unpackAionRgb(app[fieldKey]);
        let [curH, curS, curV] = rgbToHsv(initRgb[0], initRgb[1], initRgb[2]);
        const rangeCfg = spectrumKind === 'lip'
          ? { h0: 32, h1: 318, sMin: 0.20, sMax: 0.88 }
          : spectrumKind === 'skin'
            ? { h0: 14, h1: 42, sMin: 0.06, sMax: 0.56 }
            : { h0: 0, h1: 360, sMin: 0.14, sMax: 1.0 };

        const wrapEl = document.createElement('div');
        wrapEl.className = 'cry-hsv-picker';
        const satWrap = document.createElement('div');
        satWrap.className = 'cry-hsv-sat-wrap';
        const satCanvas = document.createElement('canvas');
        satCanvas.width = 160;
        satCanvas.height = 64;
        satCanvas.className = 'cry-hsv-sat-canvas';
        const satCursor = document.createElement('div');
        satCursor.className = 'cry-hsv-cursor';
        satWrap.appendChild(satCanvas);
        satWrap.appendChild(satCursor);

        const valWrap = document.createElement('div');
        valWrap.className = 'cry-hsv-val-wrap';
        const valCanvas = document.createElement('canvas');
        valCanvas.width = 16;
        valCanvas.height = 64;
        valCanvas.className = 'cry-hsv-val-canvas';
        const valCursor = document.createElement('div');
        valCursor.className = 'cry-hsv-bar-cursor';
        valWrap.appendChild(valCanvas);
        valWrap.appendChild(valCursor);

        wrapEl.appendChild(satWrap);
        wrapEl.appendChild(valWrap);

        const drawSat = () => {
          const ctx = satCanvas.getContext?.('2d');
          if (!ctx) return;
          const w = satCanvas.width, h = satCanvas.height;
          if (typeof ctx.createImageData === 'function') {
            const img = ctx.createImageData(w, h);
            for (let y = 0; y < h; y++) {
              const yn = y / Math.max(1, h - 1);
              const sat = rangeCfg.sMax - yn * (rangeCfg.sMax - rangeCfg.sMin);
              for (let x = 0; x < w; x++) {
                const xn = x / Math.max(1, w - 1);
                let rr, gg, bb;
                if (spectrumKind === 'skin') {
                  const isAsmoSkin = Number(state.race) === 1;
                  const warmHue = rangeCfg.h0 + xn * (rangeCfg.h1 - rangeCfg.h0);
                  const [wr, wg, wb] = hsvToRgb(warmHue, sat, 0.86 - yn * 0.24);
                  if (isAsmoSkin) {
                    const coolT = Math.max(0, Math.min(1, (xn - 0.35) / 0.65));
                    const smoothT = coolT * coolT * (3 - 2 * coolT);
                    const [cr, cg, cb] = hsvToRgb(220 + xn * 22, 0.12 + (1 - yn) * 0.22, 0.80 - yn * 0.24);
                    rr = Math.round(wr + (cr - wr) * smoothT);
                    gg = Math.round(wg + (cg - wg) * smoothT);
                    bb = Math.round(wb + (cb - wb) * smoothT);
                  } else {
                    rr = wr; gg = wg; bb = wb;
                  }
                } else if (spectrumKind === 'lip') {
                  const hue = (rangeCfg.h0 - xn * (360 - (rangeCfg.h1 - rangeCfg.h0)) + 360) % 360;
                  [rr, gg, bb] = hsvToRgb(hue, sat, 0.94 - yn * 0.34);
                } else {
                  const hue = rangeCfg.h0 + xn * (rangeCfg.h1 - rangeCfg.h0);
                  [rr, gg, bb] = hsvToRgb(hue, sat, 0.96 - yn * 0.34);
                }
                const off = (y * w + x) * 4;
                img.data[off] = rr; img.data[off + 1] = gg; img.data[off + 2] = bb; img.data[off + 3] = 255;
              }
            }
            ctx.putImageData(img, 0, 0);
          }
        };
        const drawValBar = () => {
          const ctx = valCanvas.getContext?.('2d');
          if (!ctx) return;
          const [rr, gg, bb] = hsvToRgb(curH, Math.max(0.25, curS), 1.0);
          const grad = ctx.createLinearGradient(0, 0, 0, valCanvas.height);
          grad.addColorStop(0, '#ffffff');
          grad.addColorStop(0.45, `rgb(${rr},${gg},${bb})`);
          grad.addColorStop(1, '#181418');
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, valCanvas.width, valCanvas.height);
        };
        const updateCursors = () => {
          let xn = (curH - rangeCfg.h0) / Math.max(1, rangeCfg.h1 - rangeCfg.h0);
          if (spectrumKind === 'skin' && curH > 120) xn = 0.85;
          else if (spectrumKind === 'lip') xn = 0.45;
          xn = Math.max(0.03, Math.min(0.97, xn));
          const yn = Math.max(0.05, Math.min(0.95, 1 - (curS - rangeCfg.sMin) / Math.max(0.01, rangeCfg.sMax - rangeCfg.sMin)));
          satCursor.style.left = `${(xn * 100).toFixed(1)}%`;
          satCursor.style.top = `${(yn * 100).toFixed(1)}%`;
          valCursor.style.top = `${((1 - Math.max(0.02, Math.min(0.98, curV))) * 100).toFixed(1)}%`;
          drawValBar();
        };
        const commitColor = () => {
          const rgb = hsvToRgb(curH, curS, curV);
          app[fieldKey] = packRgbBytesToAionColor(rgb);
          updateCursors();
          pushPreview();
        };
        const pickSatAt = (ev) => {
          const r = satCanvas.getBoundingClientRect();
          if (!r || r.width <= 0 || r.height <= 0) return;
          const xn = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
          const yn = Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height));
          if (spectrumKind === 'skin') {
            const isAsmoSkin = Number(state.race) === 1;
            const satPick = rangeCfg.sMax - yn * (rangeCfg.sMax - rangeCfg.sMin);
            const [wr, wg, wb] = hsvToRgb(rangeCfg.h0 + xn * (rangeCfg.h1 - rangeCfg.h0), satPick, 0.86 - yn * 0.24);
            if (isAsmoSkin) {
              const coolT = Math.max(0, Math.min(1, (xn - 0.35) / 0.65));
              const smoothT = coolT * coolT * (3 - 2 * coolT);
              const [cr, cg, cb] = hsvToRgb(220 + xn * 22, 0.12 + (1 - yn) * 0.22, 0.80 - yn * 0.24);
              [curH, curS] = rgbToHsv(wr + (cr - wr) * smoothT, wg + (cg - wg) * smoothT, wb + (cb - wb) * smoothT);
            } else {
              curH = rangeCfg.h0 + xn * (rangeCfg.h1 - rangeCfg.h0);
              curS = satPick;
            }
          } else if (spectrumKind === 'lip') {
            curH = (rangeCfg.h0 - xn * (360 - (rangeCfg.h1 - rangeCfg.h0)) + 360) % 360;
            curS = rangeCfg.sMax - yn * (rangeCfg.sMax - rangeCfg.sMin);
          } else {
            curH = rangeCfg.h0 + xn * (rangeCfg.h1 - rangeCfg.h0);
            curS = rangeCfg.sMax - yn * (rangeCfg.sMax - rangeCfg.sMin);
          }
          satCursor.style.left = `${(xn * 100).toFixed(1)}%`;
          satCursor.style.top = `${(yn * 100).toFixed(1)}%`;
          const rgb = hsvToRgb(curH, curS, curV);
          app[fieldKey] = packRgbBytesToAionColor(rgb);
          drawValBar();
          pushPreview();
        };
        const pickValAt = (ev) => {
          const r = valCanvas.getBoundingClientRect();
          if (!r || r.height <= 0) return;
          const yn = Math.max(0.02, Math.min(0.98, (ev.clientY - r.top) / r.height));
          curV = 1 - yn;
          commitColor();
        };
        const bindDrag = (el, fn) => {
          el.addEventListener('pointerdown', (ev) => {
            ev.stopPropagation();
            el.setPointerCapture?.(ev.pointerId);
            fn(ev);
          });
          el.addEventListener('pointermove', (ev) => {
            if (ev.buttons & 1) { ev.stopPropagation(); fn(ev); }
          });
        };
        bindDrag(satCanvas, pickSatAt);
        bindDrag(valCanvas, pickValAt);
        drawSat();
        updateCursors();
        syncPicker = () => {
          const rgb = unpackAionRgb(app[fieldKey]);
          [curH, curS, curV] = rgbToHsv(rgb[0], rgb[1], rgb[2]);
          updateCursors();
        };
        pickerSyncFns.push(syncPicker);

        pickerHost.innerHTML = '';
        pickerHost.style.pointerEvents = 'auto';
        pickerHost.appendChild(wrapEl);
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
          syncPicker?.();
          swatchBtns.forEach((b) => b.classList.remove('selected'));
          w.classList.add('selected');
          pushPreview();
        });
        swatchBtns.push(w);
      }
    };

    wirePalette('hair_color', 'hairRGB', 'color_select_hair', info.hairColors, 'rainbow');
    wirePalette('eye_color', 'eyeRGB', 'color_select_eye', info.eyeColors, 'rainbow');
    wirePalette('lip_color', 'lipRGB', 'color_select_lip', info.lipColors, 'lip');
    wirePalette('skin_color', 'skinRGB', 'color_select_skin', info.skinColors, 'skin');

    const hSlider = widgets.get('height_ruler');
    if (hSlider) {
      hSlider.addEventListener('pointerdown', () => hSlider.focus?.());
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
      sl.addEventListener('pointerdown', () => sl.focus?.());
      sl.addEventListener('input', () => {
        const val = Math.max(-100, Math.min(100, Number(sl.value) || 0));
        app.sliders[byteIdx] = (val < 0 ? (256 + val) : val) & 0xFF;
        pushPreview();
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
      pickerSyncFns.forEach((fn) => fn());
      syncLabelsAndSliders();
      pushPreview();
    });
    widgets.get('create_head_basic_reset')?.addEventListener('click', async (e) => {
      e.stopPropagation();
      const basePreset = state.presetSourceKey
        ? await this.wasm?.loadCustomPresetAsync?.(state.presetSourceKey).catch(() => null)
        : null;
      Object.assign(app, this._createDefaultAppearanceState(), basePreset || {});
      if (basePreset?.height != null && basePreset.heightPercent == null) {
        app.heightPercent = Math.round((Number(basePreset.height) || 1.0) * 100);
      }
      pickerSyncFns.forEach((fn) => fn());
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

    const syncArmorButtons = () => {
      for (const armorKind of ['armor_light', 'armor_normal', 'armor_heavy']) {
        const el = widgets.get(armorKind);
        const isSel = (state.armorMode || 'normal') === armorKind.replace('armor_', '');
        if (typeof this.setButtonSelectedSkin === 'function') this.setButtonSelectedSkin(el, isSel);
        else el?.classList?.toggle?.('selected', isSel);
      }
    };
    for (const armorKind of ['armor_light', 'armor_normal', 'armor_heavy']) {
      widgets.get(armorKind)?.addEventListener('click', (e) => {
        e.stopPropagation();
        state.armorMode = armorKind.replace('armor_', '');
        syncArmorButtons();
        pushPreview();
      });
    }
    syncArmorButtons();

    // Physique Preset 4-column thumbnail grid on Physique tab (list_body — Aion0019 parity)
    const bodyListHost = widgets.get('list_body');
    const bodyPresets = Array.isArray(info.bodyPresets) ? info.bodyPresets.slice(0, 10) : [];
    if (bodyListHost && bodyPresets.length > 0 && typeof document !== 'undefined') {
      const codeUpper = code.toUpperCase();
      const bodyIconPaths = bodyPresets.map((_, idx) => `preset/icons/icon_preset_body_${codeUpper}_${String(idx + 1).padStart(3, '0')}.dds`);
      await this.wasm?.locateAndMountMissingPaks?.(bodyIconPaths).catch(() => { });
      const bodyGrid = document.createElement('div');
      bodyGrid.className = 'cry-body-preset-grid';
      const bodyBtns = [];
      for (let bi = 0; bi < bodyPresets.length; bi++) {
        const bp = bodyPresets[bi];
        const bBtn = document.createElement('button');
        bBtn.type = 'button';
        bBtn.className = 'cry-body-preset-btn';
        bBtn.title = bp.desc || bp.preset;
        const iconPath = bodyIconPaths[bi];
        this._ensureDdsTextureCanvas?.(iconPath, true)?.then?.((cv) => {
          if (cv && typeof cv.toDataURL === 'function') {
            bBtn.style.backgroundImage = `url("${cv.toDataURL('image/png')}")`;
          }
        }).catch(() => { });
        bBtn.addEventListener('click', async (ev) => {
          ev.stopPropagation();
          bodyBtns.forEach((b) => b.classList.remove('selected'));
          bBtn.classList.add('selected');
          const loaded = await this.wasm?.loadCustomPresetAsync?.(bp.preset).catch(() => null);
          if (loaded) {
            if (Array.isArray(loaded.sliders)) {
              for (const [wName, byteIdx] of Object.entries(sliderMap)) {
                if (/^create_slide_body_/i.test(wName) && loaded.sliders[byteIdx] !== undefined) {
                  app.sliders[byteIdx] = loaded.sliders[byteIdx];
                }
              }
            }
            if (loaded.height) {
              app.height = loaded.height;
              app.heightPercent = Math.round(loaded.height * 100);
            }
            syncLabelsAndSliders();
            pushPreview();
          }
        });
        bodyGrid.appendChild(bBtn);
        bodyBtns.push(bBtn);
      }
      bodyListHost.innerHTML = '';
      bodyListHost.style.pointerEvents = 'auto';
      bodyListHost.appendChild(bodyGrid);
    }

    const featured = await this.wasm?.listFeaturedPresetsAsync?.(code).catch(() => []) || [];
    if (featured.length > 0) {
      const presetTexPaths = [];
      for (const fp of featured) {
        const pSkin = this._resolvePresetSkin(fp.widgetPreset, 'up') || fp.widgetPreset;
        const sk = pSkin ? this.skins.get(pSkin) : null;
        const rawTex = String(sk?.attrs?.texture || '').trim().replace(/\\/g, '/').toLowerCase();
        if (!rawTex) continue;
        const normDds = rawTex.endsWith('.dds') ? rawTex : `${rawTex}.dds`;
        if (!this.textureCanvases.has(normDds)) presetTexPaths.push(normDds);
      }
      if (presetTexPaths.length > 0) {
        const uniquePaths = [...new Set(presetTexPaths)];
        await this.wasm?.locateAndMountMissingPaks?.(uniquePaths).catch(() => { });
        await Promise.all(uniquePaths.map((p) => this._ensureDdsTextureCanvas(p, true).catch(() => null)));
      }
    }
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
          pickerSyncFns.forEach((fn) => fn());
          syncLabelsAndSliders();
          pushPreview();
        }
      });
      presetButtons.push(btn);
    }

    syncLabelsAndSliders();
  },

  _renderCreateFallbackModal() {
    if (typeof document === 'undefined') return;
    const bardVisible = this.protocol?.compat?.sessionState?.isBardClassVisible?.() !== false
      && this.protocol?.compat?.isBardClassVisible?.() !== false;
    const candidateIds = [1, 2, 4, 5, 7, 8, 10, 11, 13, 16, 19, ...(bardVisible ? [20] : []), 22, 25];
    const classEntries = candidateIds
      .map((cid) => {
        const label = this.wasm?.resolveClassDisplayNameSync?.(cid);
        if (!label || label === String(cid) || /^STR_/i.test(label)) return null;
        return [String(cid), String(label)];
      })
      .filter(Boolean);

    const parent = this.rootEl || document.body;
    const backdrop = document.createElement('div');
    backdrop.id = 'cry-ui-msgbox-backdrop';
    backdrop.className = 'cry-ui-msgbox-backdrop';

    const box = document.createElement('div');
    box.className = 'cry-ui-msgbox cry-ui-create-modal';
    box.style.width = '406px';
    box.style.fontFamily = this.getUiFontStack?.() || `"${this.uiFontFamilyName || 'AionUiSans'}", "DejaVu Sans", "Segoe UI", sans-serif`;

    const title = document.createElement('div');
    title.className = 'cry-ui-msgbox-title';
    title.textContent = this.tr('STR_LOBBY_SELECT__CREATE_CHARACTER') || 'Create Character';

    const form = document.createElement('div');
    form.className = 'cry-ui-create-form';
    const makeField = (labelTxt, ctrlEl) => {
      const lbl = document.createElement('label');
      lbl.className = 'cry-ui-field';
      const sp = document.createElement('span');
      sp.textContent = labelTxt;
      lbl.appendChild(sp);
      lbl.appendChild(ctrlEl);
      return lbl;
    };
    const makeSelect = (id, pairs) => {
      const sel = document.createElement('select');
      sel.id = id;
      for (const [v, t] of pairs) {
        const opt = document.createElement('option');
        opt.value = v;
        opt.textContent = t;
        sel.appendChild(opt);
      }
      return sel;
    };
    const nameInput = document.createElement('input');
    nameInput.id = 'cry-create-name';
    nameInput.type = 'text';
    nameInput.maxLength = 16;
    nameInput.autocomplete = 'off';
    const raceSel = makeSelect('cry-create-race', [
      ['0', this.tr('STR_COMMON__LIGHT_RACE') || 'Elyos'],
      ['1', this.tr('STR_COMMON__DARK_RACE') || 'Asmodian']
    ]);
    const classSel = makeSelect('cry-create-class', classEntries);
    const genderSel = makeSelect('cry-create-gender', [
      ['1', this.tr('STR_COMMON__FEMALE') || 'F'],
      ['0', this.tr('STR_COMMON__MALE') || 'M']
    ]);
    const syncFallbackGenderLock = () => {
      const isLum = Number(classSel.value) === 19;
      if (isLum) genderSel.value = '1';
      genderSel.disabled = isLum;
    };
    classSel.addEventListener('change', syncFallbackGenderLock);
    syncFallbackGenderLock();
    form.appendChild(makeField(this.tr('STR_LOBBY_CREATE__CHAR_NAME') || 'Name', nameInput));
    form.appendChild(makeField(this.tr('STR_LOBBY_CREATE__RACE') || 'Race', raceSel));
    form.appendChild(makeField(this.tr('STR_LOBBY_CREATE__CLASS') || 'Class', classSel));
    form.appendChild(makeField(this.tr('STR_LOBBY_CREATE__GENDER') || 'Gender', genderSel));
    form.addEventListener('keydown', (e) => e.stopPropagation());

    const btnRow = document.createElement('div');
    btnRow.className = 'cry-ui-panel-actions';
    const cancelBtn = this._makeSkinnedButton('cry-create-cancel', this.tr('STR_COMMON__CANCEL') || 'Cancel', 110, 28, () => this.dismissMessageBox());
    const confirmBtn = this._makeSkinnedButton('cry-create-confirm', this.tr('STR_LOBBY_CREATE__CUSTOM_CREATE') || 'OK', 120, 28, () => {
      const charName = form.querySelector('#cry-create-name')?.value?.trim() || '';
      const race = Number(form.querySelector('#cry-create-race')?.value || 0);
      const classId = Number(form.querySelector('#cry-create-class')?.value || 1);
      const gender = Number(classId) === 19 ? 1 : Number(form.querySelector('#cry-create-gender')?.value ?? 1);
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

};
