// frontend/js/ui/dialogs/OptionsColorPanel.js
// Authentic CryEngine-styled Color, Brightness, Filter & Calibration controls for Options -> Graphics.
// Wires native cb_color & slide_brightness and appends zero-cost GPU shader grading controls inside video_scrollable.

export const COLOR_PROFILE_OPTIONS_PT = [
  ['0', '32-bit Padrão'],
  ['1', '32-bit Vívido (HDR)'],
  ['2', '32-bit Quente (Elysea)'],
  ['3', '32-bit Frio (Asmodae)'],
  ['4', '32-bit Cinema (ACES)'],
  ['5', '16-bit Clássico'],
  ['6', 'Daltonismo: Protanopia'],
  ['7', 'Daltonismo: Deuteranopia'],
  ['8', 'Daltonismo: Tritanopia']
];

export const COLOR_PROFILE_OPTIONS_EN = [
  ['0', '32-bit Standard'],
  ['1', '32-bit Vivid (HDR)'],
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
  const { rec, scene, pending, isPtLang, uiFontStack, fillSelect, setReadout } = ctx;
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
    const brightStat = rec.widgets.get('static_brightness');
    if (brightStat) {
      const slLeft = parseFloat(brightSlider.style?.left) || 340;
      brightStat.style.left = `${Math.max(296, Math.round(slLeft - 52))}px`;
      brightStat.style.width = '48px';
      brightStat.style.textAlign = 'right';
    }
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
      `font-family:${uiFontStack || '"AionUiSans","DejaVu Sans","Segoe UI",sans-serif'}`,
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
    commitPreview: () => {
      if (scene) {
        Object.assign(initialCg, readCurrentColorGrading(scene));
      } else {
        for (const k of Object.keys(DEFAULT_COLOR_GRADING)) {
          if (pending[k] !== undefined) initialCg[k] = pending[k];
        }
      }
    },
    revertPreview: () => {
      applyLiveColorPreview(scene, initialCg);
    },
    resetDefaults: () => {
      previewPatch({ ...DEFAULT_COLOR_GRADING });
    }
  };
}

const AION_KEYMAP_ENTRIES = [
  ['Movimento', 'Movement', 'Avançar', 'Move Forward', 'W', 'Seta Cima'],
  ['Movimento', 'Movement', 'Recuar', 'Move Backward', 'S', 'Seta Baixo'],
  ['Movimento', 'Movement', 'Mover à Esquerda', 'Strafe Left', 'Q', 'A'],
  ['Movimento', 'Movement', 'Mover à Direita', 'Strafe Right', 'E', 'D'],
  ['Movimento', 'Movement', 'Saltar / Subir Voo', 'Jump / Ascend', 'Espaço', 'R'],
  ['Movimento', 'Movement', 'Descer em Voo', 'Descend', 'F', '-'],
  ['Movimento', 'Movement', 'Decolar / Pousar', 'Take Off / Land', 'Page Up', 'Page Down'],
  ['Movimento', 'Movement', 'Correr / Caminhar', 'Run / Walk', 'Num Lock', '/'],
  ['Combate', 'Combat', 'Atacar / Conversar', 'Attack / Chat', 'C', '-'],
  ['Combate', 'Combat', 'Saquear / Coletar Tudo', 'Loot All', 'Shift + C', '-'],
  ['Combate', 'Combat', 'Alternar Modo de Combate', 'Toggle Combat Mode', 'X', 'Shift + Z'],
  ['Combate', 'Combat', 'Selecionar Inimigo Próximo', 'Target Nearest Enemy', 'Tab', 'F8'],
  ['Combate', 'Combat', 'Assistir Alvo (Alvo do Alvo)', 'Assist (Target of Target)', '`', '-'],
  ['Combate', 'Combat', 'Selecionar a Si / Grupo', 'Target Self / Party', 'F1', 'F2 – F6'],
  ['Combate', 'Combat', 'Barra Rápida 1 – 12', 'Quickbar 1 – 12', '1 – =', 'Shift + 1 – 4'],
  ['Combate', 'Combat', 'Barra Rápida Alt / Ctrl', 'Alt / Ctrl Quickbar', 'Alt + 1 – =', 'Ctrl + 1 – ='],
  ['Combate', 'Combat', 'Descansar / Caminhar', 'Rest / Walk Toggle', ',', '.'],
  ['Interface', 'Interface', 'Visual AION (AION Look)', 'AION Look', 'Shift + R', '-'],
  ['Interface', 'Interface', 'Passe Daeva (Daeva Pass)', 'Daeva Pass', 'Shift + P', '-'],
  ['Interface', 'Interface', 'Responder Sussurro / Chat /', 'Whisper Reply / Slash', 'T', '/'],
  ['Interface', 'Interface', 'Perfil do Personagem', 'Profile', 'P', '-'],
  ['Interface', 'Interface', 'Inventário (Cubo)', 'Inventory (Cube)', 'I', '-'],
  ['Interface', 'Interface', 'Habilidades', 'Skills', 'K', '-'],
  ['Interface', 'Interface', 'Diário de Missões', 'Quests', 'J', '-'],
  ['Interface', 'Interface', 'Mapa do Mundo', 'World Map', 'M', 'N'],
  ['Interface', 'Interface', 'Menu do Jogo', 'Game Menu', 'O', 'Esc'],
  ['Interface', 'Interface', 'Legião', 'Legion', 'G', 'Shift + G'],
  ['Interface', 'Interface', 'Lista de Amigos', 'Friends List', 'V', '-'],
  ['Interface', 'Interface', 'Procurar Grupo (LFG)', 'Find Group (LFG)', 'Shift + V', '-'],
  ['Interface', 'Interface', 'Grupo / Aliança', 'Group / Alliance', ';', 'L'],
  ['Interface', 'Interface', 'Macros', 'Macros', 'U', '-'],
  ['Câmera', 'Camera', 'Aproximar / Afastar Zoom', 'Zoom In / Out', 'Roda Mouse', '+ / -'],
  ['Câmera', 'Camera', 'Ocultar / Exibir Interface', 'Toggle HUD Visibility', 'Shift + F12', '-']
];

/**
 * Populates the Options -> Key Mapping scrollable table and polishes Graphics & Sound label widths
 * without the old 96px truncation so every label fits cleanly inside its native XML column.
 */
export function populateOptionsKeymapAndPolish(rec, isPtLang, uiFontStack) {
  if (!rec || !rec.widgets || typeof document === 'undefined') return;
  const scale = rec.dialogRect?.scale || 1;
  const fontCss = uiFontStack || '"AionUiSans", "DejaVu Sans", "Segoe UI", sans-serif';

  // 1. Populate UI sound theme dropdown (cb_uisound_theme) if empty
  const uiThemeSel = rec.widgets.get('cb_uisound_theme');
  if (uiThemeSel && uiThemeSel.tagName === 'SELECT' && uiThemeSel.options.length === 0) {
    for (const [val, lbl] of [
      ['default', isPtLang ? 'Padrão' : 'Default'],
      ['classic', isPtLang ? 'Clássico' : 'Classic']
    ]) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = lbl;
      uiThemeSel.appendChild(opt);
    }
  }

  // 2. Polish Graphics & Sound static label widths so PT-BR labels never wrap or collide with dropdowns
  const conRes = rec.widgets.get('con_resolution');
  if (conRes) {
    for (const st of conRes.querySelectorAll?.('[data-xml-kind="static"]') || []) {
      const nm = st.dataset?.xmlWidget || '';
      if (nm === 'static_brightness') continue;
      const curLeft = parseFloat(st.style.left) || 0;
      const maxW = curLeft < 100 * scale ? Math.round(92 * scale) : Math.round(100 * scale);
      st.style.width = `${Math.max(parseFloat(st.style.width) || 0, maxW)}px`;
      const tx = st.querySelector?.('.cry-ui-widget-text');
      if (tx) {
        tx.style.whiteSpace = 'nowrap';
        tx.style.fontSize = `${Math.max(10, Math.round(11 * scale))}px`;
      }
    }
  }

  const conEng = rec.widgets.get('con_engine');
  if (conEng) {
    for (const nm of ['st_oq_00', 'st_engine_select', 'st_oq_0']) {
      const el = rec.widgets.get(nm);
      if (!el) continue;
      el.style.width = `${Math.round(92 * scale)}px`;
      const tx = el.querySelector?.('.cry-ui-widget-text');
      if (tx) {
        tx.style.whiteSpace = 'nowrap';
        tx.style.fontSize = `${Math.max(10, Math.round(11 * scale))}px`;
      }
    }
    const tickPos = [
      ['st_oq_1', 84, 78],
      ['st_oq_2', 164, 72],
      ['st_oq_3', 238, 76],
      ['st_oq_4', 316, 62],
      ['st_oq_5', 378, 78]
    ];
    for (const [nm, lx, lw] of tickPos) {
      const el = rec.widgets.get(nm);
      if (!el) continue;
      el.style.left = `${Math.round(lx * scale)}px`;
      el.style.width = `${Math.round(lw * scale)}px`;
      const tx = el.querySelector?.('.cry-ui-widget-text');
      if (tx) {
        tx.style.justifyContent = 'center';
        tx.style.textAlign = 'center';
        tx.style.whiteSpace = 'nowrap';
        tx.style.fontSize = `${Math.max(9, Math.round(9.5 * scale))}px`;
      }
    }
    const detBtn = rec.widgets.get('detect');
    const detLeftPx = Math.round(446 * scale);
    if (detBtn) {
      detBtn.style.width = `${Math.round(110 * scale)}px`;
      detBtn.style.left = `${detLeftPx}px`;
      detBtn.style.fontSize = `${Math.max(9.5, Math.round(10 * scale))}px`;
    }
    const qualSl = rec.widgets.get('slide_overallquality');
    if (qualSl) {
      const qLeft = parseFloat(qualSl.style.left) || Math.round(108 * scale);
      qualSl.style.width = `${Math.max(120, detLeftPx - qLeft - Math.round(12 * scale))}px`;
    }
    // Populate any empty advanced detail dropdown (e.g. Bloom effect tier inside con_detail_mrt / con_detail_low)
    const bloomTierLabels = isPtLang
      ? [['0', 'Desligado'], ['1', 'Baixo'], ['2', 'Médio'], ['3', 'Alto']]
      : [['0', 'Off'], ['1', 'Low'], ['2', 'Medium'], ['3', 'High']];
    for (const hostKey of ['con_detail_mrt', 'con_detail_low']) {
      const dHost = rec.widgets.get(hostKey);
      for (const sel of (dHost?.querySelectorAll?.('select') || [])) {
        if (sel.options && sel.options.length > 0) continue;
        for (const [val, lbl] of bloomTierLabels) {
          const opt = document.createElement('option');
          opt.value = val;
          opt.textContent = lbl;
          if (val === '2') opt.selected = true;
          sel.appendChild(opt);
        }
      }
    }
  }

  // Sound tab static labels: widen only when slider sits below label (global_option_dialog), not inline (lobby_option_dialog)
  const bgSlider = rec.widgets.get('slide_sound_bg');
  const soundTabPage = bgSlider?.parentElement || null;
  if (soundTabPage) {
    const bgSlLeft = parseFloat(bgSlider?.style?.left) || 0;
    const isInlineSliderLayout = bgSlLeft > Math.round(90 * scale);
    for (const st of soundTabPage.querySelectorAll?.(':scope > [data-xml-kind="static"]') || []) {
      const nm = st.dataset?.xmlWidget || '';
      if (nm.startsWith('static_sound_')) continue;
      const curLeft = parseFloat(st.style.left) || 0;
      const curTop = parseFloat(st.style.top) || 0;
      const isThemeRow = Math.abs(curTop - Math.round(177 * scale)) <= Math.round(16 * scale) && curLeft < 100 * scale;
      const targetW = isInlineSliderLayout
        ? Math.round(92 * scale)
        : (isThemeRow ? Math.round(98 * scale) : Math.round(166 * scale));
      st.style.width = `${isInlineSliderLayout ? targetW : Math.max(parseFloat(st.style.width) || 0, targetW)}px`;
      const tx = st.querySelector?.('.cry-ui-widget-text');
      if (tx) {
        tx.style.whiteSpace = 'nowrap';
        tx.style.fontSize = (isThemeRow || isInlineSliderLayout)
          ? `${Math.max(9.5, Math.round(10 * scale))}px`
          : `${Math.max(10, Math.round(11 * scale))}px`;
      }
    }
  }
  const stCharHide = rec.widgets.get('st_charhide');
  if (stCharHide) {
    stCharHide.style.width = `${Math.round(114 * scale)}px`;
    const tx = stCharHide.querySelector?.('.cry-ui-widget-text');
    if (tx) tx.style.fontSize = `${Math.max(9.5, Math.round(10 * scale))}px`;
  }

  // 3. Populate Key Mapping column headers & scrollable binding list
  const setHdr = (wName, label) => {
    const el = rec.widgets.get(wName);
    if (!el) return;
    let tx = el.querySelector?.('.cry-ui-widget-text');
    if (!tx) {
      tx = document.createElement('div');
      tx.className = 'cry-ui-widget-text';
      el.appendChild(tx);
    }
    tx.textContent = label;
    tx.style.justifyContent = 'center';
    tx.style.color = '#f0dfa9';
    tx.style.fontWeight = '600';
    tx.style.fontSize = `${Math.max(10, Math.round(11 * scale))}px`;
  };
  setHdr('col_title', isPtLang ? 'Categoria' : 'Category');
  setHdr('col_key', isPtLang ? 'Ação' : 'Function');
  setHdr('col_hotkey', isPtLang ? 'Tecla 1' : 'Key 1');
  setHdr('col_hotkey_ex', isPtLang ? 'Tecla 2' : 'Key 2');

  const keyInfoEl = rec.widgets.get('key_info');
  if (keyInfoEl) {
    let tx = keyInfoEl.querySelector?.('.cry-ui-widget-text');
    if (!tx) {
      tx = document.createElement('div');
      tx.className = 'cry-ui-widget-text';
      keyInfoEl.appendChild(tx);
    }
    tx.textContent = isPtLang
      ? 'Atalhos ativos do Aion Classic 5.0 (Teclado e Mouse).'
      : 'Active Aion Classic 5.0 keybindings (Keyboard & Mouse).';
    tx.style.color = '#b8cadc';
    tx.style.fontSize = `${Math.max(10, Math.round(10.5 * scale))}px`;
  }

  const kmHost = rec.widgets.get('keymap_list');
  if (kmHost) {
    kmHost.innerHTML = '';
    kmHost.style.overflowY = 'auto';
    kmHost.style.overflowX = 'hidden';
    kmHost.style.background = 'rgba(8, 13, 21, 0.72)';
    kmHost.style.border = '1px solid rgba(132, 118, 86, 0.34)';
    kmHost.style.boxSizing = 'border-box';
    kmHost.style.fontFamily = fontCss;

    const colW0 = Math.round(106 * scale);
    const colW1 = Math.round(176 * scale);
    const colW2 = Math.round(134 * scale);

    for (let i = 0; i < AION_KEYMAP_ENTRIES.length; i++) {
      const [catPt, catEn, actPt, actEn, k1, k2] = AION_KEYMAP_ENTRIES[i];
      const row = document.createElement('div');
      row.className = 'cry-keymap-row';
      row.style.cssText = [
        'display:grid',
        `grid-template-columns:${colW0}px ${colW1}px ${colW2}px 1fr`,
        'align-items:center',
        'min-height:23px',
        'padding:2px 4px',
        'box-sizing:border-box',
        `background:${i % 2 === 0 ? 'rgba(20,30,44,0.45)' : 'rgba(12,18,28,0.35)'}`,
        'border-bottom:1px solid rgba(255,255,255,0.05)',
        'font-size:11px',
        'color:#dce6f2',
        'cursor:pointer'
      ].join(';');

      const c0 = document.createElement('span');
      c0.textContent = isPtLang ? catPt : catEn;
      c0.style.color = '#d9c48e';
      c0.style.fontSize = '10.5px';

      const c1 = document.createElement('span');
      c1.textContent = isPtLang ? actPt : actEn;
      c1.style.color = '#e6eef8';

      const c2 = document.createElement('span');
      c2.textContent = k1;
      c2.style.cssText = 'text-align:center;color:#9ed4ff;font-weight:600;background:rgba(16,28,44,0.72);border:1px solid rgba(110,148,188,0.28);border-radius:2px;margin:0 4px;padding:1px 4px;';

      const c3 = document.createElement('span');
      c3.textContent = k2;
      c3.style.cssText = 'text-align:center;color:#b2c4d8;background:rgba(14,22,34,0.55);border:1px solid rgba(100,126,154,0.2);border-radius:2px;margin:0 4px;padding:1px 4px;';

      row.appendChild(c0);
      row.appendChild(c1);
      row.appendChild(c2);
      row.appendChild(c3);
      row.addEventListener('click', () => {
        for (const r of kmHost.querySelectorAll('.cry-keymap-row')) {
          r.style.outline = '';
        }
        row.style.outline = '1px solid rgba(242, 205, 118, 0.75)';
        if (keyInfoEl) {
          const tx = keyInfoEl.querySelector?.('.cry-ui-widget-text') || keyInfoEl;
          tx.textContent = isPtLang
            ? `${actPt}: [${k1}]${k2 !== '-' ? ` ou [${k2}]` : ''}`
            : `${actEn}: [${k1}]${k2 !== '-' ? ` or [${k2}]` : ''}`;
        }
      });
      kmHost.appendChild(row);
    }
  }
}
