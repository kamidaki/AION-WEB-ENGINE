// frontend/js/ui/mobile/MobileHudEditController.js
// Shared real game .dds icon hydrator (zero inline SVGs) + full drag/scale/extra-quickbar
// Mobile HUD Edit Mode persisted per character in localStorage.

import { resolveEffectivePtLang } from '../dialogs/DefaultOptionsHelper.js';

export const MOBILE_GAME_ICONS = Object.freeze({
  attack: ['icon_action_combatmode', 'icon_action_weaponboost'],
  jump: ['live_fi_jumpattack_g1', 'cbt_ch_chant_improvedfly_g1', 'icon_action_runmode'],
  wings: ['icon_action_flymode', 'cbt_ch_chant_improvedfly_g1'],
  target: ['icon_action_assist', 'icon_action_operation'],
  swap: ['icon_action_changeweapon'],
  returnHome: ['cbt_returnhome1', 'cbt_returnhome_blue', 'cbt_returnhome_red'],
  interact: ['icon_action_get_item'],
  bag: ['icon_action_get_item', 'icon_action_shop03'],
  map: ['cbt_returnhome_blue', 'icon_action_runmode'],
  quests: ['icon_action_operation', 'icon_action_assist'],
  skills: ['icon_action_weaponboost', 'icon_action_combatmode'],
  profile: ['icon_action_assist', 'icon_action_special01'],
  menu: ['icon_action_special01', 'icon_action_operation'],
  editHud: ['icon_action_special02', 'icon_action_changeweapon'],
  hudMode: ['icon_action_changeweapon', 'icon_action_special01'],
  legion: ['icon_action_weaponboost', 'icon_action_assist'],
  friends: ['icon_action_assist', 'icon_action_restmode'],
  mail: ['icon_action_rewardpet', 'icon_action_get_item'],
  broker: ['icon_action_shop03', 'icon_action_shop04'],
  settings: ['icon_action_operation', 'icon_action_special02'],
  camera: ['icon_action_special01', 'icon_action_runmode']
});

export async function hydrateMobileGameIcon(cryUi, el, keyOrCandidates) {
  if (!el || typeof cryUi?.resolveIconDataUrlAsync !== 'function') return null;
  const list = Array.isArray(keyOrCandidates)
    ? keyOrCandidates
    : (MOBILE_GAME_ICONS[keyOrCandidates] || (keyOrCandidates ? [keyOrCandidates] : []));
  if (list.length === 0) return null;
  const sig = list.join('|');
  const now = Date.now();
  if (el.dataset.mobIconSig === sig && (el.dataset.mobIconLoaded === '1' || el.dataset.mobIconPending === sig || (Number(el.dataset.mobIconRetryAt) || 0) > now)) {
    return el.style.backgroundImage;
  }
  el.dataset.mobIconSig = sig;
  el.dataset.mobIconPending = sig;
  el.dataset.mobIconLoaded = '';
  el.dataset.mobIconName = '';
  el.style.backgroundImage = '';
  el.classList?.add?.('aion-mob-dds-icon');
  for (const name of list) {
    try {
      const url = await cryUi.resolveIconDataUrlAsync(name);
      if (url && el.dataset.mobIconSig === sig) {
        el.style.backgroundImage = `url("${url}")`;
        el.style.backgroundSize = 'cover';
        el.style.backgroundPosition = 'center';
        el.style.backgroundRepeat = 'no-repeat';
        el.dataset.mobIconLoaded = '1';
        el.dataset.mobIconPending = '';
        el.dataset.mobIconRetryAt = '';
        el.dataset.mobIconName = name;
        return url;
      }
    } catch { }
  }
  if (el.dataset.mobIconSig === sig) {
    el.dataset.mobIconPending = '';
    el.dataset.mobIconRetryAt = String(Date.now() + 5000);
  }
  return null;
}

const EDITABLE_IDS = [
  { id: 'aion-mob-top-left', pt: 'Status', en: 'Unit Frame' },
  { id: 'aion-mob-target-box', pt: 'Alvo', en: 'Target' },
  { id: 'aion-mob-top-right', pt: 'Minimapa', en: 'Minimap' },
  { id: 'aion-mob-bottom-left', pt: 'Joystick', en: 'Joystick' },
  { id: 'aion-mob-bottom-center', pt: 'Chat / Cast', en: 'Chat / Cast' },
  { id: 'aion-mob-bottom-right', pt: 'Combate', en: 'Skill Arc' },
  { id: 'aion-mob-consumable-rail', pt: 'Consumíveis', en: 'Consumables' }
];

const EXTRA_BANKS = [3, 6, 9];

export class MobileHudEditController {
  constructor(cryUi, layoutCtrl) {
    this.cryUi = cryUi;
    this.layoutCtrl = layoutCtrl;
    this.isEditing = false;
    this.selectedId = null;
    this.toolbarEl = null;
    this.extraBarEls = new Map();
    this.state = { items: {}, extraBars: [] };
    this._snapshotBeforeEdit = null;
    this._cleanupFns = [];
  }

  _storageKey() {
    const cid = Number(this.cryUi?.protocol?.selectedChar?.objectId || 0);
    return cid ? `aion_mobile_hud_layout_v1_${cid}` : 'aion_mobile_hud_layout_v1';
  }

  _isPt() {
    return resolveEffectivePtLang(this.cryUi);
  }

  loadAndApply(root) {
    if (!root) return;
    this.state = { items: {}, extraBars: [] };
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(this._storageKey()) : null;
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          this.state.items = parsed.items && typeof parsed.items === 'object' ? parsed.items : {};
          this.state.extraBars = Array.isArray(parsed.extraBars) ? parsed.extraBars.slice(0, 3) : [];
        }
      }
    } catch { }
    this._rebuildExtraBars(root);
    this._applyAllPositions(root);
  }

  save() {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(this._storageKey(), JSON.stringify(this.state));
      }
    } catch { }
  }

  _applyElementTransform(id, root) {
    const el = root?.querySelector?.(`#${id}`) || (typeof document !== 'undefined' ? document.getElementById(id) : null);
    if (!el) return;
    const cfg = this.state.items[id];
    if (!cfg) {
      el.style.left = '';
      el.style.top = '';
      el.style.right = '';
      el.style.bottom = '';
      el.style.transform = '';
      if (el.dataset) delete el.dataset.mobMoved;
      return;
    }
    if (Number.isFinite(cfg.left)) {
      el.style.left = `${Math.round(cfg.left)}px`;
      el.style.right = 'auto';
    }
    if (Number.isFinite(cfg.top)) {
      if (el.dataset) el.dataset.mobMoved = '1';
      el.style.top = `${Math.round(cfg.top)}px`;
      el.style.bottom = 'auto';
    }
    const sc = Number.isFinite(cfg.scale) ? Math.max(0.75, Math.min(1.35, cfg.scale)) : 1.0;
    el.style.transformOrigin = 'top left';
    el.style.transform = sc !== 1.0 ? `scale(${sc.toFixed(2)})` : 'none';
  }

  _applyAllPositions(root) {
    for (const meta of EDITABLE_IDS) this._applyElementTransform(meta.id, root);
    for (const bar of this.state.extraBars) this._applyElementTransform(bar.id, root);
  }

  _rebuildExtraBars(root) {
    for (const el of this.extraBarEls.values()) el.remove?.();
    this.extraBarEls.clear();
    if (!root || typeof document === 'undefined') return;
    for (const bar of this.state.extraBars) {
      const wrap = document.createElement('div');
      wrap.id = bar.id;
      wrap.className = `aion-mob-extra-bar ${bar.vertical ? 'is-vertical' : 'is-horizontal'}`;
      wrap.dataset.extraBank = String(bar.bank);
      for (let si = 0; si < 6; si++) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'aion-mob-extra-slot';
        btn.dataset.bank = String(bar.bank);
        btn.dataset.slot = String(si);
        const ico = document.createElement('span');
        ico.className = 'aion-mob-skill-icon';
        const lbl = document.createElement('span');
        lbl.className = 'aion-mob-skill-lbl';
        btn.appendChild(ico);
        btn.appendChild(lbl);
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (this.isEditing) return;
          const entry = this.cryUi?._quickbars?.[bar.bank]?.[si];
          if (entry) {
            const page = Math.floor(bar.bank / 3) + 1;
            const prev = this.cryUi._quickbarPage;
            try {
              this.cryUi._quickbarPage = page;
              this.cryUi.triggerQuickbarSlot?.(bar.bank % 3, si);
            } finally {
              this.cryUi._quickbarPage = prev;
            }
          }
        });
        wrap.appendChild(btn);
      }
      const ctrlRow = document.createElement('div');
      ctrlRow.className = 'aion-mob-extra-bar-ctrls';
      const rotBtn = document.createElement('button');
      rotBtn.type = 'button';
      rotBtn.textContent = bar.vertical ? '\u21C4' : '\u21C5';
      rotBtn.title = this._isPt() ? 'Alternar Horizontal/Vertical' : 'Rotate Bar';
      rotBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        bar.vertical = !bar.vertical;
        wrap.classList.toggle('is-vertical', bar.vertical);
        wrap.classList.toggle('is-horizontal', !bar.vertical);
        rotBtn.textContent = bar.vertical ? '\u21C4' : '\u21C5';
      });
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.textContent = '\u2715';
      delBtn.title = this._isPt() ? 'Remover Barra' : 'Remove Bar';
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.removeExtraQuickbar(bar.id);
      });
      ctrlRow.append(rotBtn, delBtn);
      wrap.appendChild(ctrlRow);
      root.appendChild(wrap);
      this.extraBarEls.set(bar.id, wrap);
      if (this.isEditing) this._bindDraggable(wrap, bar.id, this._isPt() ? `Barra Extra` : `Extra Bar`);
    }
    this.syncExtraBars();
  }

  syncExtraBars() {
    if (!this.cryUi?._quickbars || this.extraBarEls.size === 0) return;
    for (const [id, wrap] of this.extraBarEls.entries()) {
      const bank = Number(wrap.dataset.extraBank) || 3;
      const row = this.cryUi._quickbars[bank] || [];
      const btns = wrap.querySelectorAll?.('.aion-mob-extra-slot') || [];
      btns.forEach((btn, si) => {
        const entry = row[si] || null;
        const ico = btn.querySelector?.('.aion-mob-skill-icon');
        const lbl = btn.querySelector?.('.aion-mob-skill-lbl');
        if (!entry) {
          if (ico) { ico.style.backgroundImage = ''; ico.dataset.mobIconSig = ''; ico.dataset.mobIconLoaded = ''; }
          if (lbl) lbl.textContent = '';
          return;
        }
        btn.title = entry.label || '';
        if (lbl) lbl.textContent = entry.iconName ? '' : (entry.shortLabel || '');
        if (ico && entry.iconName) hydrateMobileGameIcon(this.cryUi, ico, [entry.iconName]);
        else if (ico) { ico.style.backgroundImage = ''; ico.dataset.mobIconSig = ''; ico.dataset.mobIconLoaded = ''; }
      });
      void id;
    }
  }

  addExtraQuickbar() {
    const root = this.layoutCtrl?.root;
    if (!root || this.state.extraBars.length >= EXTRA_BANKS.length) return null;
    const used = new Set(this.state.extraBars.map((b) => b.bank));
    const bank = EXTRA_BANKS.find((b) => !used.has(b)) ?? EXTRA_BANKS[0];
    const id = `aion-mob-extra-bar-${bank}`;
    const idx = this.state.extraBars.length;
    const bar = { id, bank, vertical: false };
    this.state.extraBars.push(bar);
    this.state.items[id] = { left: 236, top: 128 + idx * 58, scale: 1.0 };
    this._rebuildExtraBars(root);
    this._applyAllPositions(root);
    return bar;
  }

  removeExtraQuickbar(id) {
    const root = this.layoutCtrl?.root;
    this.state.extraBars = this.state.extraBars.filter((b) => b.id !== id);
    delete this.state.items[id];
    this.extraBarEls.get(id)?.remove?.();
    this.extraBarEls.delete(id);
    if (this.selectedId === id) this.selectedId = null;
    if (root) this._applyAllPositions(root);
  }

  _bindDraggable(el, id, label) {
    if (!el) return;
    el.classList.add('aion-mob-editable');
    el.dataset.editLabel = label;
    if (id === 'aion-mob-target-box' && el.style.display === 'none') {
      el.dataset.wasHiddenBeforeEdit = '1';
      el.style.display = 'flex';
    }
    let drag = null;
    const onDown = (e) => {
      if (!this.isEditing) return;
      if (e.target?.closest?.('.aion-mob-extra-bar-ctrls')) return;
      e.preventDefault();
      e.stopPropagation();
      this.selectedId = id;
      for (const n of (this.layoutCtrl?.root?.querySelectorAll?.('.aion-mob-editable.is-selected') || [])) {
        n.classList.remove('is-selected');
      }
      el.classList.add('is-selected');
      const rect = el.getBoundingClientRect();
      drag = { pid: e.pointerId, ox: e.clientX - rect.left, oy: e.clientY - rect.top };
      el.setPointerCapture?.(e.pointerId);
    };
    const onMove = (e) => {
      if (!drag || e.pointerId !== drag.pid) return;
      e.preventDefault();
      const vw = Math.max(320, window.innerWidth || 844);
      const vh = Math.max(240, window.innerHeight || 390);
      const left = Math.max(0, Math.min(vw - 44, e.clientX - drag.ox));
      const top = Math.max(0, Math.min(vh - 44, e.clientY - drag.oy));
      const prev = this.state.items[id] || { scale: 1.0 };
      this.state.items[id] = { ...prev, left, top };
      this._applyElementTransform(id, this.layoutCtrl?.root);
    };
    const onUp = (e) => {
      if (drag && e.pointerId === drag.pid) {
        drag = null;
        el.releasePointerCapture?.(e.pointerId);
      }
    };
    el.addEventListener('pointerdown', onDown, true);
    el.addEventListener('pointermove', onMove, true);
    el.addEventListener('pointerup', onUp, true);
    el.addEventListener('pointercancel', onUp, true);
    this._cleanupFns.push(() => {
      el.classList.remove('aion-mob-editable', 'is-selected');
      if (el.dataset.wasHiddenBeforeEdit === '1') {
        delete el.dataset.wasHiddenBeforeEdit;
        if (!this.cryUi?.protocol?.selectedTarget) el.style.display = 'none';
      }
      el.removeEventListener('pointerdown', onDown, true);
      el.removeEventListener('pointermove', onMove, true);
      el.removeEventListener('pointerup', onUp, true);
      el.removeEventListener('pointercancel', onUp, true);
    });
  }

  adjustSelectedScale(delta) {
    if (!this.selectedId || typeof document === 'undefined') return;
    const el = this.layoutCtrl?.root?.querySelector?.(`#${this.selectedId}`) || document.getElementById(this.selectedId);
    const rect = el?.getBoundingClientRect?.();
    const cur = this.state.items[this.selectedId] || { left: rect?.left ?? 20, top: rect?.top ?? 20, scale: 1.0 };
    const baseScale = Number.isFinite(cur.scale) ? cur.scale : 1.0;
    cur.scale = Math.max(0.75, Math.min(1.35, Number((baseScale + delta).toFixed(2))));
    this.state.items[this.selectedId] = cur;
    this._applyElementTransform(this.selectedId, this.layoutCtrl?.root);
  }

  enter() {
    const root = this.layoutCtrl?.root;
    if (!root || this.isEditing || typeof document === 'undefined') return;
    this.isEditing = true;
    this.selectedId = null;
    this._snapshotBeforeEdit = JSON.parse(JSON.stringify(this.state));
    root.classList.add('is-edit-mode');
    const isPt = this._isPt();
    for (const meta of EDITABLE_IDS) {
      const el = root.querySelector(`#${meta.id}`);
      if (el && meta.id === 'aion-mob-target-box' && !this.state.items[meta.id]) {
        el.style.top = '58px';
      }
      this._bindDraggable(el, meta.id, isPt ? meta.pt : meta.en);
    }
    for (const [id, el] of this.extraBarEls.entries()) {
      this._bindDraggable(el, id, isPt ? 'Barra Extra' : 'Extra Bar');
    }

    const bar = document.createElement('div');
    bar.id = 'aion-mob-edit-toolbar';
    bar.className = 'aion-mob-edit-toolbar';
    const mk = (txt, fn, primary = false) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `aion-mob-edit-btn${primary ? ' is-primary' : ''}`;
      b.textContent = txt;
      b.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
      return b;
    };
    bar.append(
      mk(isPt ? '+ Barra Rápida' : '+ Quickbar', () => this.addExtraQuickbar()),
      mk('A-', () => this.adjustSelectedScale(-0.1)),
      mk('A+', () => this.adjustSelectedScale(0.1)),
      mk(isPt ? 'Resetar' : 'Reset', () => {
        this.state = { items: {}, extraBars: [] };
        this._rebuildExtraBars(root);
        this._applyAllPositions(root);
      }),
      mk(isPt ? 'Cancelar' : 'Cancel', () => this.exit(false)),
      mk(isPt ? 'Salvar' : 'Save', () => this.exit(true), true)
    );
    root.appendChild(bar);
    this.toolbarEl = bar;
  }

  exit(commit = true) {
    const root = this.layoutCtrl?.root;
    if (!this.isEditing) return;
    this.isEditing = false;
    while (this._cleanupFns.length) {
      try { this._cleanupFns.pop()(); } catch { }
    }
    this.toolbarEl?.remove?.();
    this.toolbarEl = null;
    root?.classList?.remove?.('is-edit-mode');
    if (commit) {
      this.save();
      if (root) this._applyAllPositions(root);
    } else if (this._snapshotBeforeEdit && root) {
      this.state = this._snapshotBeforeEdit;
      this._rebuildExtraBars(root);
      this._applyAllPositions(root);
    }
    this._snapshotBeforeEdit = null;
  }

  destroy() {
    this.exit(false);
    for (const el of this.extraBarEls.values()) el.remove?.();
    this.extraBarEls.clear();
  }
}
