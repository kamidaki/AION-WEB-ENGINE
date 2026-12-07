// frontend/js/ui/dialogs/OptionsColorPanel.js
// Authentic CryEngine-styled Color, Brightness, Filter & Calibration controls for Options -> Graphics.
// Wires native cb_color & slide_brightness and appends zero-cost GPU shader grading controls inside video_scrollable.

export const COLOR_PROFILE_OPTIONS_PT = [
  ['0', '32-bit Padrão (CryEngine)'],
  ['1', '32-bit Vívido (Atreia HDR)'],
  ['2', '32-bit Quente (Elysea)'],
  ['3', '32-bit Frio (Asmodae)'],
  ['4', '32-bit Cinematográfico (ACES)'],
  ['5', '16-bit Clássico'],
  ['6', 'Daltonismo: Protanopia'],
  ['7', 'Daltonismo: Deuteranopia'],
  ['8', 'Daltonismo: Tritanopia']
];

export const COLOR_PROFILE_OPTIONS_EN = [
  ['0', '32-bit Standard (CryEngine)'],
  ['1', '32-bit Vivid (Atreia HDR)'],
  ['2', '32-bit Warm (Elysea)'],
  ['3', '32-bit Cool (Asmodae)'],
  ['4', '32-bit Cinematic (ACES)'],
  ['5', '16-bit Classic'],
  ['6', 'Colorblind: Protanopia'],
  ['7', 'Colorblind: Deuteranopia'],
  ['8', 'Colorblind: Tritanopia']
];

export const DEFAULT_COLOR_GRADING = Object.freeze({
  brightness: 1.0,
  contrast: 1.0,
  saturation: 1.0,
  gamma: 2.2,
  colorProfile: 0,
  colorTemp: 0.0,
  sharpness: 0.0
});

export function readCurrentColorGrading(scene) {
  const gp = scene?.graphicsProfile || {};
  const cg = scene?.colorGrading || {};
  return {
    brightness: Number.isFinite(Number(cg.brightness ?? gp.brightness)) ? Number(cg.brightness ?? gp.brightness) : 1.0,
    contrast: Number.isFinite(Number(cg.contrast ?? gp.contrast)) ? Number(cg.contrast ?? gp.contrast) : 1.0,
    saturation: Number.isFinite(Number(cg.saturation ?? gp.saturation)) ? Number(cg.saturation ?? gp.saturation) : 1.0,
    gamma: Number.isFinite(Number(cg.gamma ?? gp.gamma)) ? Number(cg.gamma ?? gp.gamma) : 2.2,
    colorProfile: Number.isFinite(Number(cg.colorProfile ?? gp.colorProfile)) ? Math.round(Number(cg.colorProfile ?? gp.colorProfile)) : 0,
    colorTemp: Number.isFinite(Number(cg.colorTemp ?? gp.colorTemp)) ? Number(cg.colorTemp ?? gp.colorTemp) : 0.0,
    sharpness: Number.isFinite(Number(cg.sharpness ?? gp.sharpness)) ? Number(cg.sharpness ?? gp.sharpness) : 0.0
  };
}

export function applyLiveColorPreview(scene, patch) {
  if (!scene || !patch) return;
  const next = { ...readCurrentColorGrading(scene), ...patch };
  scene.colorGrading = next;
  if (scene.lighting) {
    scene.lighting.gamma = next.gamma;
    scene.lighting.colorGrading = next;
  }
  scene.backend?.setColorGrading?.(next);
}

/**
 * Binds native cb_color, slide_brightness, static_brightness and mounts the extended
 * Color, Filter & Calibration container cleanly inside video_scrollable.
 */
export function wireGraphicsColorAndBrightness(ctx) {
  const { rec, scene, pending, isPtLang, fontFamilyName, fillSelect, setReadout } = ctx;
  const initialCg = readCurrentColorGrading(scene);
  const initialRenderScale = Number.isFinite(Number(scene?.renderScale)) ? Number(scene.renderScale) : 1.0;

  const previewPatch = (patch) => {
    Object.assign(pending, patch);
    applyLiveColorPreview(scene, patch);
  };

  // 1. Native cb_color -> Real GPU Color Depth & Filter Profile
  const profileItems = isPtLang ? COLOR_PROFILE_OPTIONS_PT : COLOR_PROFILE_OPTIONS_EN;
  const colorSel = fillSelect('cb_color', profileItems, String(initialCg.colorProfile));
  if (colorSel) {
    colorSel.addEventListener('change', () => {
      const pid = Math.max(0, Math.min(8, parseInt(colorSel.value, 10) || 0));
      previewPatch({ colorProfile: pid });
    });
  }

  // 2. Native slide_brightness -> Real GPU Exposure / Brightness (50%..150%, decoupled from renderScale)
  const brightSlider = rec.widgets.get('slide_brightness');
  const setBrightUi = (val) => {
    const pct = Math.max(50, Math.min(150, Math.round(val * 100)));
    if (brightSlider) brightSlider.value = String(pct);
    setReadout('static_brightness', `(${pct}%)`);
  };
  if (brightSlider) {
    brightSlider.min = '50';
    brightSlider.max = '150';
    brightSlider.step = '1';
    setBrightUi(initialCg.brightness);
    brightSlider.addEventListener('input', () => {
      const pct = Math.max(50, Math.min(150, Number(brightSlider.value) || 100));
      setReadout('static_brightness', `(${pct}%)`);
      previewPatch({ brightness: pct / 100 });
    });
  }

  // 3. Extended CryEngine Color, Filter & Calibration panel appended into video_scrollable
  const videoScroll = rec.widgets.get('video_scrollable');
  const controlSyncers = [];
  if (videoScroll && typeof document !== 'undefined') {
    const existing = videoScroll.querySelector?.('.cry-opt-color-ext-panel');
    if (existing) existing.remove();

    const scale = rec.dialogRect?.scale || 1;
    const panel = document.createElement('div');
    panel.className = 'cry-opt-color-ext-panel';
    panel.dataset.xmlWidget = 'con_color_grading';
    panel.style.cssText = [
      'position:relative',
      `width:${Math.round(542 * scale)}px`,
      'margin:6px 0 4px 2px',
      'padding:8px 10px 10px 10px',
      'box-sizing:border-box',
      'background:rgba(10,16,26,0.58)',
      'border:1px solid rgba(154,138,96,0.38)',
      'border-radius:2px',
      `font-family:"${fontFamilyName || 'AionAtreia'}","Cinzel","Inter",sans-serif`,
      'color:#dce6f2'
    ].join(';');

    const hdr = document.createElement('div');
    hdr.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-bottom:7px;border-bottom:1px solid rgba(154,138,96,0.28);padding-bottom:4px;';
    const title = document.createElement('span');
    title.textContent = isPtLang ? 'Cor, Filtros e Calibração (Web Engine — Zero Impacto FPS)' : 'Color, Filters & Calibration (Web Engine — Zero FPS Cost)';
    title.style.cssText = 'font-size:11px;font-weight:700;color:#f3ddb0;letter-spacing:0.2px;';
    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'cry-pak-mini-btn';
    resetBtn.textContent = isPtLang ? 'Restaurar Cores' : 'Reset Colors';
    resetBtn.style.cssText = 'font-size:10px;padding:2px 8px;cursor:pointer;background:rgba(34,48,68,0.88);color:#e6eef8;border:1px solid rgba(164,148,104,0.55);border-radius:2px;';
    hdr.appendChild(title);
    hdr.appendChild(resetBtn);
    panel.appendChild(hdr);

    const grid = document.createElement('div');
    grid.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:6px 14px;';
    panel.appendChild(grid);

    const addSliderRow = ({ id, label, min, max, step, initVal, format, onInput }) => {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;flex-direction:column;gap:2px;';
      const top = document.createElement('div');
      top.style.cssText = 'display:flex;justify-content:space-between;font-size:10.5px;color:#d2dfee;';
      const lbl = document.createElement('span');
      lbl.textContent = label;
      const valEl = document.createElement('span');
      valEl.style.color = '#f0dfa9';
      valEl.textContent = format(initVal);
      top.appendChild(lbl);
      top.appendChild(valEl);

      const input = document.createElement('input');
      input.type = 'range';
      input.id = id;
      input.min = String(min);
      input.max = String(max);
      input.step = String(step);
      input.value = String(initVal);
      input.style.cssText = 'width:100%;height:14px;accent-color:#d8b56c;cursor:pointer;';
      input.addEventListener('input', () => {
        const num = Number(input.value);
        valEl.textContent = format(num);
        onInput(num);
      });
      row.appendChild(top);
      row.appendChild(input);
      grid.appendChild(row);
      controlSyncers.push((val) => {
        input.value = String(val);
        valEl.textContent = format(val);
      });
      return input;
    };

    addSliderRow({
      id: 'cry-opt-contrast',
      label: isPtLang ? 'Contraste' : 'Contrast',
      min: 70, max: 140, step: 1,
      initVal: Math.round(initialCg.contrast * 100),
      format: (v) => `${Math.round(v)}%`,
      onInput: (v) => previewPatch({ contrast: v / 100 })
    });
    addSliderRow({
      id: 'cry-opt-saturation',
      label: isPtLang ? 'Saturação' : 'Saturation',
      min: 0, max: 160, step: 1,
      initVal: Math.round(initialCg.saturation * 100),
      format: (v) => `${Math.round(v)}%`,
      onInput: (v) => previewPatch({ saturation: v / 100 })
    });
    addSliderRow({
      id: 'cry-opt-gamma',
      label: isPtLang ? 'Gama (Display)' : 'Gamma',
      min: 160, max: 280, step: 5,
      initVal: Math.round(initialCg.gamma * 100),
      format: (v) => (v / 100).toFixed(2),
      onInput: (v) => previewPatch({ gamma: v / 100 })
    });
    addSliderRow({
      id: 'cry-opt-colortemp',
      label: isPtLang ? 'Temperatura (Frio / Quente)' : 'Color Temp (Cool / Warm)',
      min: -35, max: 35, step: 1,
      initVal: Math.round(initialCg.colorTemp * 100),
      format: (v) => (v > 0 ? `+${v}` : `${v}`),
      onInput: (v) => previewPatch({ colorTemp: v / 100 })
    });
    addSliderRow({
      id: 'cry-opt-sharpness',
      label: isPtLang ? 'Nitidez (Filtro)' : 'Sharpness Filter',
      min: 0, max: 100, step: 5,
      initVal: Math.round(initialCg.sharpness * 100),
      format: (v) => `${Math.round(v)}%`,
      onInput: (v) => previewPatch({ sharpness: v / 100 })
    });
    addSliderRow({
      id: 'cry-opt-renderscale',
      label: isPtLang ? 'Escala de Resolução' : 'Resolution Scale',
      min: 50, max: 150, step: 5,
      initVal: Math.max(50, Math.min(150, Math.round(initialRenderScale * 100))),
      format: (v) => `${Math.round(v)}%`,
      onInput: (v) => { pending.renderScale = Math.max(0.5, Math.min(1.5, v / 100)); }
    });

    resetBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (colorSel) colorSel.value = '0';
      setBrightUi(1.0);
      const resetVals = [100, 100, 220, 0, 0, 100];
      controlSyncers.forEach((fn, idx) => fn(resetVals[idx]));
      previewPatch({ ...DEFAULT_COLOR_GRADING, renderScale: 1.0 });
    });

    videoScroll.appendChild(panel);
    videoScroll._rearrangeChildren?.();
  }

  return {
    revertPreview: () => {
      applyLiveColorPreview(scene, initialCg);
    },
    resetDefaults: () => {
      previewPatch({ ...DEFAULT_COLOR_GRADING });
    }
  };
}
