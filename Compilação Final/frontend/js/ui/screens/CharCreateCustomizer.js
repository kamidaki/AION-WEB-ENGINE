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
      this.wasm?.playVoicePreviewAsync?.({ race: state.race, gender: state.gender, classId: state.classId, voiceIdx: app.voice || 0 }).catch(() => { });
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
    const candidateIds = [1, 2, 4, 5, 7, 8, 10, 11, 13, 16, 19, 20, 22, 25];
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
    box.style.fontFamily = `"${this.fontFamilyName}", "Cinzel", "Inter", sans-serif`;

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

};
