// frontend/js/ui/dialogs/InventoryInteractionController.js
// Deep Inventory Slot Rendering, Rarity Frames, Tradeable/Locked Badges, Drag & Drop,
// Native Context Menu, and Live Equipment Comparison Tooltips (AAion0024 & AAion0031 parity).

import { inferItemRarity } from '../XmlTooltipManager.js';

export class InventoryInteractionController {
  constructor(cryUi) {
    this.cryUi = cryUi || null;
    this.selectedObjectId = 0;
    this.dragState = null;
    this.ghostEl = null;
    this.contextMenuEl = null;
    this._boundDocClick = null;
  }

  decorateInventorySlot(slotEl, item, tpl, slotIdx, { isEquipable = false, isEquipped = false, isLocked = false } = {}) {
    if (!slotEl) return;
    slotEl.dataset.slotIndex = String(slotIdx);

    if (isLocked) {
      slotEl.classList.add('cry-inv-slot-locked');
      slotEl.addEventListener('click', (e) => {
        e.stopPropagation();
        this.cryUi?.xmlUi?.triggerUiEffect?.('slotLocked', slotEl);
      });
      return;
    }

    // Wire drop target for every unlocked inventory slot (both empty and occupied for swap/move!)
    slotEl.dataset.dropSlot = String(slotIdx);

    if (!item) {
      slotEl.classList.add('cry-inv-slot-empty');
      return;
    }

    const rarity = inferItemRarity(item, tpl);
    slotEl.dataset.itemObjectId = String(item.objectId || 0);
    slotEl.dataset.rarity = rarity;
    slotEl.classList.add('cry-inv-slot-filled', `cry-rarity-${rarity}`);
    if (isEquipped) slotEl.classList.add('cry-inv-slot-equipped');
    if (this.selectedObjectId && this.selectedObjectId === Number(item.objectId)) {
      slotEl.classList.add('cry-inv-slot-selected');
    }

    // Tradeable / Soulbound micro-badge (top-left, AAion0024 parity)
    const isBound = Boolean(item.soulBound || tpl?.canExchange === false);
    const badge = document.createElement('span');
    badge.className = `cry-inv-micro-badge ${isBound ? 'bound' : 'tradeable'}`;
    badge.title = isBound ? 'Vinculado' : 'Negociável';
    badge.textContent = isBound ? 'B' : 'T';
    slotEl.appendChild(badge);

    if (isEquipped) {
      const eqTag = document.createElement('span');
      eqTag.className = 'cry-inv-equipped-badge';
      eqTag.textContent = 'E';
      slotEl.appendChild(eqTag);
    }

    // High rarity subtle glint effect on hover + rich native Tooltip with Equipment Comparison
    slotEl.addEventListener('mouseenter', (e) => {
      this.cryUi?.xmlUi?.triggerUiEffect?.('slotHover', slotEl);
      if (rarity === 'unique' || rarity === 'epic' || rarity === 'mythic') {
        this.cryUi?.xmlUi?.triggerUiEffect?.('slotRarityGlint', slotEl);
      }
      this.cryUi?.tooltipManager?.showItemTooltip?.(item, e.clientX, e.clientY);
    });
    slotEl.addEventListener('mousemove', (e) => {
      if (!this.dragState) {
        this.cryUi?.tooltipManager?.showItemTooltip?.(item, e.clientX, e.clientY);
      }
    });
    slotEl.addEventListener('mouseleave', () => {
      this.cryUi?.tooltipManager?.hide?.();
    });

    // Selection highlight
    slotEl.addEventListener('click', (e) => {
      e.stopPropagation();
      this.closeContextMenu();
      this.selectSlot(slotEl, item);
    });

    // Native right-click Context Menu
    slotEl.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.cryUi?.tooltipManager?.hide?.();
      this.selectSlot(slotEl, item);
      this.openContextMenu(item, tpl, isEquipable, e.clientX, e.clientY);
    });

    // Pointer-based Drag & Drop (supports inventory swap, move, quickbar drop & visual ghost)
    slotEl.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      this._beginPotentialDrag(e, slotEl, item, tpl, slotIdx);
    });
  }

  selectSlot(slotEl, item) {
    const parent = slotEl?.parentElement;
    if (parent) {
      for (const prev of parent.querySelectorAll('.cry-inv-slot-selected')) {
        prev.classList.remove('cry-inv-slot-selected');
      }
    }
    slotEl?.classList?.add('cry-inv-slot-selected');
    this.selectedObjectId = Number(item?.objectId || 0);
    this.cryUi?.xmlUi?.triggerUiEffect?.('slotSelect', slotEl);
  }

  _beginPotentialDrag(downEvent, sourceSlotEl, item, tpl, sourceSlotIdx) {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const startX = downEvent.clientX;
    const startY = downEvent.clientY;
    let dragging = false;

    const onMove = (ev) => {
      const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
      if (!dragging && dist >= 6) {
        dragging = true;
        this.cryUi?.tooltipManager?.hide?.();
        this.closeContextMenu();
        this._startDragVisual(sourceSlotEl, item, tpl, sourceSlotIdx, ev.clientX, ev.clientY);
      }
      if (dragging && this.ghostEl) {
        this.ghostEl.style.left = `${ev.clientX + 10}px`;
        this.ghostEl.style.top = `${ev.clientY + 10}px`;
        this._highlightDropTarget(ev.clientX, ev.clientY);
      }
    };

    const onUp = (ev) => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (dragging) {
        this._finishDrag(ev.clientX, ev.clientY);
      }
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  _startDragVisual(sourceSlotEl, item, tpl, sourceSlotIdx, x, y) {
    this.dragState = { sourceSlotEl, item, tpl, sourceSlotIdx };
    sourceSlotEl.classList.add('cry-inv-slot-dragging');
    const ghost = document.createElement('div');
    ghost.className = `cry-inv-drag-ghost cry-rarity-${inferItemRarity(item, tpl)}`;
    const iconEl = sourceSlotEl.querySelector?.('.cry-pak-slot-icon');
    if (iconEl?.style?.backgroundImage) {
      ghost.style.backgroundImage = iconEl.style.backgroundImage;
    } else {
      ghost.textContent = (this.cryUi?._resolveItemDisplayName?.(item.templateId) || 'Item').slice(0, 4);
    }
    ghost.style.left = `${x + 10}px`;
    ghost.style.top = `${y + 10}px`;
    document.body.appendChild(ghost);
    this.ghostEl = ghost;
  }

  _clearDropHighlights() {
    if (typeof document === 'undefined') return;
    for (const el of document.querySelectorAll('.cry-inv-drop-valid, .cry-inv-drop-invalid')) {
      el.classList.remove('cry-inv-drop-valid', 'cry-inv-drop-invalid');
    }
  }

  _highlightDropTarget(x, y) {
    this._clearDropHighlights();
    const target = document.elementFromPoint?.(x, y);
    if (!target) return null;
    const invSlot = target.closest?.('[data-drop-slot]');
    if (invSlot) {
      invSlot.classList.add('cry-inv-drop-valid');
      return { kind: 'inventory', el: invSlot, slotIdx: Number(invSlot.dataset.dropSlot) };
    }
    const lockedSlot = target.closest?.('.cry-inv-slot-locked');
    if (lockedSlot) {
      lockedSlot.classList.add('cry-inv-drop-invalid');
      return { kind: 'locked', el: lockedSlot };
    }
    const qbSlot = target.closest?.('.cry-ui-qb-slot');
    if (qbSlot) {
      qbSlot.classList.add('cry-inv-drop-valid');
      return { kind: 'quickbar', el: qbSlot, barIdx: Number(qbSlot.dataset.bar || 0), slotIdx: Number(qbSlot.dataset.slot || 0) };
    }
    return null;
  }

  startSkillDrag(downEvent, skillEntry, sourceEl) {
    if (!downEvent || downEvent.button !== 0 || !skillEntry || !sourceEl) return;
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const startX = downEvent.clientX, startY = downEvent.clientY;
    let dragging = false;
    const onMove = (ev) => {
      if (!dragging && Math.hypot(ev.clientX - startX, ev.clientY - startY) >= 6) {
        dragging = true;
        this.cryUi?.tooltipManager?.hide?.();
        this.dragState = { dragKind: 'skill', sourceSlotEl: sourceEl, skillEntry };
        sourceEl.classList?.add?.('cry-inv-slot-dragging');
        const ghost = document.createElement('div');
        ghost.className = 'cry-inv-drag-ghost';
        const iconEl = sourceEl.querySelector?.('.cry-pak-slot-icon');
        if (iconEl?.style?.backgroundImage) ghost.style.backgroundImage = iconEl.style.backgroundImage;
        else ghost.textContent = String(skillEntry.shortLabel || skillEntry.label || 'Skill').slice(0, 4);
        ghost.style.left = `${ev.clientX + 10}px`;
        ghost.style.top = `${ev.clientY + 10}px`;
        document.body.appendChild(ghost);
        this.ghostEl = ghost;
      }
      if (dragging && this.ghostEl) {
        this.ghostEl.style.left = `${ev.clientX + 10}px`;
        this.ghostEl.style.top = `${ev.clientY + 10}px`;
        this._highlightDropTarget(ev.clientX, ev.clientY);
      }
    };
    const onUp = (ev) => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (dragging) this._finishDrag(ev.clientX, ev.clientY);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  startQuickbarSlotDrag(downEvent, barIdx, slotIdx, sourceEl) {
    if (!downEvent || downEvent.button !== 0 || !sourceEl || this.cryUi?._quickbarLocked) return;
    const bankIdx = this.cryUi?._resolveQuickbarBankIndex ? this.cryUi._resolveQuickbarBankIndex(barIdx) : barIdx;
    const entry = this.cryUi?._quickbars?.[bankIdx]?.[slotIdx];
    if (!entry) return;
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const startX = downEvent.clientX, startY = downEvent.clientY;
    let dragging = false;
    const onMove = (ev) => {
      if (!dragging && Math.hypot(ev.clientX - startX, ev.clientY - startY) >= 8) {
        dragging = true;
        this.cryUi?.tooltipManager?.hide?.();
        this.dragState = { dragKind: 'quickbar', sourceSlotEl: sourceEl, fromBankIdx: bankIdx, fromSlotIdx: slotIdx, entry };
        sourceEl.classList?.add?.('cry-inv-slot-dragging');
        const ghost = document.createElement('div');
        ghost.className = 'cry-inv-drag-ghost';
        const iconEl = sourceEl.querySelector?.('.cry-pak-slot-icon');
        if (iconEl?.style?.backgroundImage) ghost.style.backgroundImage = iconEl.style.backgroundImage;
        else ghost.textContent = String(entry.shortLabel || entry.label || '').slice(0, 4);
        ghost.style.left = `${ev.clientX + 10}px`;
        ghost.style.top = `${ev.clientY + 10}px`;
        document.body.appendChild(ghost);
        this.ghostEl = ghost;
      }
      if (dragging && this.ghostEl) {
        this.ghostEl.style.left = `${ev.clientX + 10}px`;
        this.ghostEl.style.top = `${ev.clientY + 10}px`;
        this._highlightDropTarget(ev.clientX, ev.clientY);
      }
    };
    const onUp = (ev) => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (dragging) this._finishDrag(ev.clientX, ev.clientY);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  _finishDrag(x, y) {
    const state = this.dragState;
    const hit = this._highlightDropTarget(x, y);
    this._clearDropHighlights();
    if (state?.sourceSlotEl) state.sourceSlotEl.classList.remove('cry-inv-slot-dragging');
    if (this.ghostEl?.parentNode) this.ghostEl.parentNode.removeChild(this.ghostEl);
    this.ghostEl = null;
    this.dragState = null;
    if (!state) return false;

    if (state.dragKind === 'quickbar') {
      if (this.cryUi?._quickbarLocked) return false;
      const bars = this.cryUi?._quickbars;
      if (!bars) return false;
      if (hit?.kind === 'quickbar') {
        const toBank = this.cryUi?._resolveQuickbarBankIndex ? this.cryUi._resolveQuickbarBankIndex(hit.barIdx) : hit.barIdx;
        if (toBank === state.fromBankIdx && hit.slotIdx === state.fromSlotIdx) return false;
        const prev = bars[toBank][hit.slotIdx] || null;
        bars[toBank][hit.slotIdx] = state.entry;
        bars[state.fromBankIdx][state.fromSlotIdx] = prev;
      } else {
        // Dragged off quickbar while unlocked -> clear slot
        bars[state.fromBankIdx][state.fromSlotIdx] = null;
      }
      this.cryUi._refreshQuickbarSlots?.();
      this.cryUi.saveQuickbarsToServer?.();
      return true;
    }

    if (state.dragKind === 'skill') {
      if (hit?.kind !== 'quickbar' || this.cryUi?._quickbarLocked) return false;
      const bankIdx = this.cryUi?._resolveQuickbarBankIndex ? this.cryUi._resolveQuickbarBankIndex(hit.barIdx) : hit.barIdx;
      if (this.cryUi?._quickbars?.[bankIdx]) {
        this.cryUi._quickbars[bankIdx][hit.slotIdx] = { ...state.skillEntry };
        this.cryUi._refreshQuickbarSlots?.();
        this.cryUi.saveQuickbarsToServer?.();
        this.cryUi?.xmlUi?.triggerUiEffect?.('slotEquip', hit.el);
        return true;
      }
      return false;
    }

    if (!hit) return false;

    if (hit.kind === 'locked') {
      this.cryUi?.xmlUi?.triggerUiEffect?.('slotLocked', hit.el);
      return false;
    }

    if (hit.kind === 'inventory' && Number.isInteger(hit.slotIdx) && hit.slotIdx !== state.sourceSlotIdx) {
      return this.swapInventorySlots(state.sourceSlotIdx, hit.slotIdx, state.item);
    }

    if (hit.kind === 'quickbar') {
      if (this.cryUi?._quickbarLocked) return false;
      const bankIdx = this.cryUi?._resolveQuickbarBankIndex ? this.cryUi._resolveQuickbarBankIndex(hit.barIdx) : hit.barIdx;
      const dispName = this.cryUi?._resolveItemDisplayName?.(state.item.templateId) || 'Item';
      if (this.cryUi?._quickbars?.[bankIdx]) {
        this.cryUi._quickbars[bankIdx][hit.slotIdx] = {
          type: 'item',
          itemObjectId: state.item.objectId,
          templateId: state.item.templateId,
          label: dispName,
          shortLabel: dispName.slice(0, 6),
          iconName: state.tpl?.iconName || ''
        };
        this.cryUi._refreshQuickbarSlots?.();
        this.cryUi.saveQuickbarsToServer?.();
        this.cryUi?.xmlUi?.triggerUiEffect?.('slotEquip', hit.el);
        return true;
      }
    }
    return false;
  }

  swapInventorySlots(fromIdx, toIdx, draggedItem) {
    const itemsMap = this.cryUi?.protocol?.inventoryItems;
    if (!itemsMap || !draggedItem) return false;
    let occupant = null;
    for (const it of itemsMap.values()) {
      if (Number(it.slot) === toIdx && it.objectId !== draggedItem.objectId) {
        occupant = it;
        break;
      }
    }
    draggedItem.slot = toIdx;
    if (occupant) occupant.slot = fromIdx;
    this.cryUi?.protocol?.sendMoveItem?.(draggedItem.objectId, 0, 0, toIdx);
    this.cryUi?.renderInventoryWindow?.(this.cryUi._inventoryTab || 'all');
    return true;
  }

  openContextMenu(item, tpl, isEquipable, x, y) {
    if (typeof document === 'undefined') return;
    this.closeContextMenu();
    const isPt = /^bra$/i.test(this.cryUi?.wasm?.clientConfig?.activeLanguage || 'bra');
    const menu = document.createElement('div');
    menu.id = 'cry-ui-xml-context-menu';
    menu.className = 'cry-xml-context-menu';

    const actions = [
      {
        label: isEquipable ? (isPt ? 'Equipar Item' : 'Equip Item') : (isPt ? 'Usar Item' : 'Use Item'),
        run: () => {
          if (isEquipable) this.cryUi?.protocol?.sendEquipItem?.(0, item.allowedSlot1 || 1, item.objectId, 0);
          else this.cryUi?.protocol?.sendUseItem?.(item.objectId, 0, 0, 0);
        }
      },
      {
        label: isPt ? 'Enviar para Barra Rápida' : 'Assign to Quickbar',
        run: () => {
          const bar = this.cryUi?._quickbars?.[0];
          if (!bar) return;
          const emptyIdx = bar.findIndex((s) => !s);
          const idx = emptyIdx >= 0 ? emptyIdx : 11;
          const dispName = this.cryUi?._resolveItemDisplayName?.(item.templateId) || 'Item';
          bar[idx] = {
            type: 'item',
            itemObjectId: item.objectId,
            templateId: item.templateId,
            label: dispName,
            shortLabel: dispName.slice(0, 6),
            iconName: tpl?.iconName || ''
          };
          this.cryUi._refreshQuickbarSlots?.();
          this.cryUi.saveQuickbarsToServer?.();
        }
      },
      {
        label: isPt ? 'Inspecionar Detalhes' : 'Inspect Details',
        run: () => this.cryUi?.tooltipManager?.showItemTooltip?.(item, x, y)
      }
    ];

    for (const act of actions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cry-xml-ctx-btn';
      btn.textContent = act.label;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.closeContextMenu();
        act.run();
      });
      menu.appendChild(btn);
    }

    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    menu.style.left = `${Math.max(8, Math.min(vw - 176, x))}px`;
    menu.style.top = `${Math.max(8, Math.min(vh - 132, y))}px`;
    document.body.appendChild(menu);
    this.contextMenuEl = menu;

    this._boundDocClick = () => this.closeContextMenu();
    this._ctxMenuTimer = setTimeout(() => {
      this._ctxMenuTimer = null;
      if (this._boundDocClick) document.addEventListener('click', this._boundDocClick, { once: true });
    }, 0);
  }

  closeContextMenu() {
    if (this._ctxMenuTimer) {
      clearTimeout(this._ctxMenuTimer);
      this._ctxMenuTimer = null;
    }
    if (this._boundDocClick && typeof document !== 'undefined') {
      document.removeEventListener('click', this._boundDocClick);
      this._boundDocClick = null;
    }
    if (this.contextMenuEl?.parentNode) {
      this.contextMenuEl.parentNode.removeChild(this.contextMenuEl);
    }
    this.contextMenuEl = null;
  }

  dispose() {
    this.closeContextMenu();
    if (typeof window !== 'undefined') {
      if (this._onDragMove) window.removeEventListener('pointermove', this._onDragMove);
      if (this._onDragUp) window.removeEventListener('pointerup', this._onDragUp);
      if (this._onDragUp) window.removeEventListener('pointercancel', this._onDragUp);
    }
    if (this.ghostEl?.parentNode) this.ghostEl.parentNode.removeChild(this.ghostEl);
    this.ghostEl = null;
    this.dragState = null;
  }
}
