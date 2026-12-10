// frontend/js/ui/dialogs/DefaultOptionsHelper.js
// Native Aion Classic 5.0 new-player default option checkboxes (applied only when the GameServer
// SM_UI_SETTINGS payload has no saved user customization yet) + Game Menu fallback helper +
// Mobile HUD model selector injection (Mobile default vs Desktop responsive landscape-only).

export const DEFAULT_NATIVE_OPTION_CHECKBOXES = Object.freeze({
  // Exact verified ui/game/global_option_dialog.xml default-checked widgets for new characters
  cb_show_name_me: true,
  cb_show_name_party: true,
  cb_show_name_alliance: true,
  cb_show_name_npc: true,
  cb_show_name_pc: true,
  cb_show_name_pc_other: true,
  cb_show_name_etc_npc: true,
  cb_show_gauge_num: true,
  cb_show_hp_party: true,
  cb_show_hp_alliance: true,
  cb_show_hp_target: true,
  cb_show_quick_ctrl: true,
  cb_show_quick_alt: true,
  cb_change_chain_skill: true,
  cb_change_usable_skill: true,
  cb_supprot_quickbar: true,
  cb_cooltime: true,
  cb_abnormal_time: true,
  cb_show_tooltip_compare: true,
  cb_dlg_auto_align: true,
  cb_show_subzone_name_dialog: true,
  cb_show_path_find_helper: true,
  cb_word_filtering: true,
  cb_show_dmg_party: true,
  cb_show_dmg_pet: true,
  cb_show_dmg_target: true,
  cb_show_dmg_me: true,
  cb_target_dist: true,
  cb_show_target_skill_gauge: true,
  cb_show_target_assist_dialog: true,
  cb_show_target_assist_skill_gauge: true,
  cb_show_move_state: true
});

export function loadSavedOptionPrefs(charId = 0, serverPrefs = null) {
  if (serverPrefs && typeof serverPrefs === 'object' && Object.keys(serverPrefs).length > 0) {
    return { ...DEFAULT_NATIVE_OPTION_CHECKBOXES, ...serverPrefs };
  }
  try {
    const key = charId ? `aion_ui_opts_${charId}` : 'aion_ui_opts_default';
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return { ...DEFAULT_NATIVE_OPTION_CHECKBOXES, ...parsed };
    }
  } catch { }
  return { ...DEFAULT_NATIVE_OPTION_CHECKBOXES };
}

export function saveOptionPrefs(charId, prefs, protocol = null) {
  try {
    const key = charId ? `aion_ui_opts_${charId}` : 'aion_ui_opts_default';
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, JSON.stringify(prefs));
  } catch { }
  if (protocol?.sendUiSettings && typeof TextEncoder !== 'undefined') {
    try {
      const body = new TextEncoder().encode(`AWP0${JSON.stringify(prefs)}`);
      if (body.byteLength <= 0x1C00) protocol.sendUiSettings(0, body);
    } catch { }
  }
}

export function applyDefaultAndSavedOptionCheckboxes(cryUi, rec) {
  const noop = { commit() {}, revert() {}, resetDefaults() {} };
  if (!rec?.widgets) return noop;
  const charId = Number(cryUi?.protocol?.selectedChar?.objectId || 0);
  const loaded = loadSavedOptionPrefs(charId, cryUi?._serverUiOptionPrefs || null);
  const replaceKeys = (dst, src) => {
    for (const k of Object.keys(dst)) {
      if (!(k in src)) delete dst[k];
    }
    Object.assign(dst, src);
  };
  const state = rec._nativeOptState || (rec._nativeOptState = { committed: {}, draft: {} });
  replaceKeys(state.committed, loaded);
  replaceKeys(state.draft, loaded);
  const paintAll = (src) => {
    for (const [wName, val] of Object.entries(src)) {
      const w = rec.widgets.get(wName);
      if (!w) continue;
      if (typeof w._setChecked === 'function') w._setChecked(Boolean(val));
      w.classList?.toggle?.('checked', Boolean(val));
      if (w.dataset) w.dataset.checked = val ? 'true' : 'false';
    }
  };
  for (const wName of Object.keys(state.draft)) {
    const w = rec.widgets.get(wName);
    if (!w || w.dataset?.nativeOptBound === '1') continue;
    if (w.dataset) w.dataset.nativeOptBound = '1';
    w.addEventListener?.('click', () => {
      const cur = rec._nativeOptState;
      if (!cur) return;
      let next;
      if (typeof w._isChecked === 'function') next = Boolean(w._isChecked());
      else if (w.dataset?.checked === 'true') next = true;
      else if (w.dataset?.checked === 'false') next = false;
      else next = !Boolean(cur.draft[wName]);
      cur.draft[wName] = next;
      w.classList?.toggle?.('checked', next);
      if (w.dataset) w.dataset.checked = next ? 'true' : 'false';
    });
  }
  paintAll(state.draft);
  cryUi?._mobileHudMode?.injectOptionsSelector?.(rec);
  return {
    commit() {
      replaceKeys(state.committed, state.draft);
      if (cryUi) cryUi._serverUiOptionPrefs = { ...state.committed };
      saveOptionPrefs(charId, state.committed, cryUi?.protocol);
    },
    revert() {
      const removed = Object.keys(state.draft).filter((k) => !(k in state.committed));
      replaceKeys(state.draft, state.committed);
      paintAll(state.draft);
      for (const k of removed) paintAll({ [k]: false });
    },
    resetDefaults() {
      const removed = Object.keys(state.draft).filter((k) => !(k in DEFAULT_NATIVE_OPTION_CHECKBOXES));
      replaceKeys(state.draft, DEFAULT_NATIVE_OPTION_CHECKBOXES);
      replaceKeys(state.committed, DEFAULT_NATIVE_OPTION_CHECKBOXES);
      if (cryUi) cryUi._serverUiOptionPrefs = { ...state.committed };
      paintAll(state.draft);
      for (const k of removed) paintAll({ [k]: false });
      saveOptionPrefs(charId, state.committed, cryUi?.protocol);
    }
  };
}

export function resolveEffectivePtLang(cryUi) {
  const cfg = cryUi?.wasm?.clientConfig;
  const raw = String(cfg?.activeLanguage || 'bra');
  const eff = /^mob$/i.test(raw) ? String(cfg?.desktopBaseLanguage || 'bra') : raw;
  return /^(bra|pt(-br)?)$/i.test(eff);
}

export function routeExtraSystemMenuItem(cryUi, nm, isPt, runAndClose) {
  if (nm === 'menu_hud') {
    return runAndClose(() => {
      if (cryUi._mobileHud && cryUi._mobileHudMode?.getMode?.() !== 'desktop') {
        cryUi._mobileHud.enterEditMode?.();
      } else {
        cryUi.toggleHudEditMode?.();
      }
    });
  }
  if (nm === 'cha_pet') return runAndClose(() => cryUi.togglePetWindow ? cryUi.togglePetWindow() : cryUi.appendChatMessage?.({ message: isPt ? 'Lista de Mascotes (Miol): nenhum mascote invocado.' : 'Pet List (Miol): no active pet summoned.' }));
  if (nm === 'menu_artifact_cal' || nm === 'menu_ratio') return runAndClose(() => cryUi.toggleSiegeWindow?.());
  if (/^menu_ranking0[1-3]$/.test(nm)) return runAndClose(() => cryUi.toggleProfileWindow?.(2));
  if (nm === 'menu_personal_shop') return runAndClose(() => cryUi.appendChatMessage?.({ message: isPt ? 'Loja Privada: use /shop <mensagem> enquanto estiver sentado (,).' : 'Private Store: use /shop <message> while resting (,).' }));
  if (nm === 'menu_personal_channel') return runAndClose(() => cryUi.appendChatMessage?.({ message: isPt ? 'Canais Personalizados: use /join <canal> ou /leave <canal> no chat.' : 'Custom Channels: use /join <channel> or /leave <channel> in chat.' }));
  if (nm === 'item_skill_enchant') return runAndClose(() => cryUi.toggleSkillbookWindow?.('active'));
  if (nm === 'menu_moros') return runAndClose(() => cryUi.toggleQuestWindow?.());
  if (nm === 'menu_storybook') return runAndClose(() => cryUi.toggleQuestWindow?.());
  if (nm === 'menu_option_clear' || nm === 'menu_item_compose') return runAndClose(() => cryUi.toggleHighcraftWindow?.());
  return false;
}

