// frontend/js/ui/mobile/MobileConsumableRail.js
// Dedicated vertical 5-slot consumable column (potions, serums, recovery items, scrolls, food/drinks)
// kept completely separate from the 5 main Mobile skill arc slots, hydrated with real game .dds icons.

import { hydrateMobileGameIcon } from './MobileHudEditController.js';

const CONSUMABLE_PRIORITY_PATTERNS = [
  /^(?!.*(?:mana|\bmp\b|mental)).*(?:(?:life|hp|heal|healing|recover|recovery|minor|lesser|major|fine|greater).*potion|potion.*(?:life|hp|heal|recover|minor|lesser|major|fine|greater)|item_potion_r|po[cç][aã]o.*(?:vida|hp|cura))/i,
  /(?:mana|\bmp\b|mental).*(?:potion|serum)|(?:potion|serum).*(?:mana|\bmp\b|mental)|item_potion_b|po[cç][aã]o.*(?:mana|mp)/i,
  /(?:run|running|speed|sprint|sprinting|wind|raging).*scroll|scroll.*(?:run|running|speed|sprint|sprinting|wind|raging)|pergaminho.*(?:corr|veloc)/i,
  /(?:courage|awaken|awakening|attack|cast|crit|strike|spell).*scroll|scroll.*(?:courage|awaken|attack|cast|crit|strike|spell)|pergaminho.*(?:corag|despert|ataq|conj|cr[ií]t)/i,
  /scroll|potion|elixir|serum|recovery|remedy|bandage|antidote|food|drink|jelly|odella|pergaminho|po[cç][aã]o|comida|bebida|elixir/i
];

export function isConsumableInventoryItem(item, wasmClient) {
  if (!item || Number(item.count || 0) <= 0) return false;
  const tid = Number(item.templateId || item.itemId || 0);
  if (!tid || tid === 182400001) return false; // Exclude Kinah
  const tpl = wasmClient?.lookupItemById?.(tid) || null;
  const disp = (tpl?.desc && wasmClient?.lookupString?.(tpl.desc)) || tpl?.name || item.name || '';
  const hay = `${tpl?.itemType || ''} ${tpl?.name || ''} ${tpl?.iconName || ''} ${disp}`;
  if (/weapon|armor|wing|shield|helmet|ring|earring|necklace|belt/i.test(String(tpl?.equipmentSlots || ''))
    || /\b(?:manastone|enchant|godstone)\b/i.test(`${tpl?.itemType || ''} ${tpl?.name || ''}`)) {
    return false;
  }
  return CONSUMABLE_PRIORITY_PATTERNS[4].test(hay);
}

export function selectFiveMobileConsumables(rawInv, wasmClient) {
  const list = rawInv instanceof Map
    ? [...rawInv.values()]
    : (Array.isArray(rawInv) ? rawInv : []);
  const eligible = list.filter((it) => isConsumableInventoryItem(it, wasmClient));
  const picked = new Array(5).fill(null);
  const usedIds = new Set();

  const textOf = (it) => {
    const tid = Number(it.templateId || it.itemId || 0);
    const tpl = wasmClient?.lookupItemById?.(tid) || null;
    const disp = (tpl?.desc && wasmClient?.lookupString?.(tpl.desc)) || tpl?.name || it.name || '';
    return `${tpl?.name || ''} ${tpl?.iconName || ''} ${disp}`;
  };

  for (let slot = 0; slot < 4; slot++) {
    const hit = eligible.find((it) => {
      const key = Number(it.templateId || it.itemId || it.objectId || 0);
      return !usedIds.has(key) && CONSUMABLE_PRIORITY_PATTERNS[slot].test(textOf(it));
    });
    if (hit) {
      picked[slot] = hit;
      usedIds.add(Number(hit.templateId || hit.itemId || hit.objectId || 0));
    }
  }
  for (const it of eligible) {
    const key = Number(it.templateId || it.itemId || it.objectId || 0);
    if (usedIds.has(key)) continue;
    const emptyIdx = picked.indexOf(null);
    if (emptyIdx < 0) break;
    picked[emptyIdx] = it;
    usedIds.add(key);
  }
  return picked;
}

export class MobileConsumableRail {
  constructor(cryUi) {
    this.cryUi = cryUi;
    this.railEl = null;
    this.slots = [];
  }

  mount(parentEl) {
    this.destroy();
    if (!parentEl || typeof document === 'undefined') return null;
    const rail = document.createElement('div');
    rail.id = 'aion-mob-consumable-rail';
    rail.className = 'aion-mob-consumable-rail';
    rail.setAttribute?.('aria-label', 'Consumíveis');
    this.slots = [];
    for (let i = 0; i < 5; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = `aion-mob-consumable-slot-${i}`;
      btn.className = 'aion-mob-consumable-slot';
      btn.dataset.consumableSlot = String(i);
      const ico = document.createElement('span');
      ico.className = 'aion-mob-consumable-icon';
      const cnt = document.createElement('span');
      cnt.className = 'aion-mob-consumable-count';
      btn.appendChild(ico);
      btn.appendChild(cnt);
      const rec = { idx: i, btn, ico, cnt, item: null };
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (this.cryUi?._mobileHud?.editCtrl?.isEditing) return;
        globalThis.window?.aionApp?.androidBridge?.vibrate?.(12);
        if (!rec.item) {
          this.cryUi?.toggleInventoryWindow?.();
          return;
        }
        const id = Number(rec.item.objectId || rec.item.itemObjId || 0);
        if (id > 0) this.cryUi?.protocol?.sendUseItem?.(id, 0, 0, 0);
      });
      rail.appendChild(btn);
      this.slots.push(rec);
    }
    parentEl.appendChild(rail);
    this.railEl = rail;
    this.sync();
    return rail;
  }

  sync() {
    if (!this.railEl) return;
    const raw = this.cryUi?.protocol?.inventoryItems || this.cryUi?.protocol?.inventory || [];
    const items = selectFiveMobileConsumables(raw, this.cryUi?.wasm);
    for (let i = 0; i < 5; i++) {
      const rec = this.slots[i];
      const it = items[i] || null;
      rec.item = it;
      rec.btn.classList.toggle('has-item', Boolean(it));
      if (!it) {
        rec.cnt.textContent = '';
        rec.btn.title = '';
        rec.ico.style.backgroundImage = '';
        rec.ico.dataset.mobIconSig = '';
        rec.ico.dataset.mobIconLoaded = '';
        continue;
      }
      const tid = Number(it.templateId || it.itemId || 0);
      const tpl = this.cryUi?.wasm?.lookupItemById?.(tid) || null;
      const nm = (tpl?.desc && this.cryUi?.wasm?.lookupString?.(tpl.desc)) || tpl?.name || it.name || '';
      rec.btn.title = this.cryUi?._cleanDisplayText?.(nm) || nm;
      rec.cnt.textContent = String(Math.max(1, Number(it.count || 1)));
      if (tpl?.iconName) hydrateMobileGameIcon(this.cryUi, rec.ico, [tpl.iconName]);
      else {
        rec.ico.style.backgroundImage = '';
        rec.ico.dataset.mobIconSig = '';
        rec.ico.dataset.mobIconLoaded = '';
      }
    }
  }

  destroy() {
    this.railEl?.remove?.();
    this.railEl = null;
    this.slots = [];
  }
}
