// frontend/js/ui/dialogs/NpcTradeDialogs.js
// Authentic PAK XML windows for NPC HTML dialogs, Corpse Loot, Merchant Trade Shop & Warehouse.

import { renderItemViewSlot } from '../CryPakDialogChrome.js';
import { isMobileRuntimeActive, renderCinematicNpcDialog } from '../mobile/MobileDialogAdapter.js';

export const npcTradeDialogMethods = {
  async handleDialogWindow(dialogEv) {
    if (!dialogEv || Number(dialogEv.dialogPageId) === 0) {
      this.dismissHtmlDialog();
      return null;
    }
    const targetObjId = Number(dialogEv.targetObjectId || 0);
    const ents = this.scene?._lastRemoteEntities || this.wasm?.getWorldEntities?.()?.entities || [];
    const entity = ents.find((e) => Number(e?.objectId) === targetObjId) || null;
    const vm = await this._getDialogEngine().buildDialogViewModel(dialogEv, {
      entity,
      playerName: this.protocol?.selectedChar?.name || 'Daeva',
      nearbyQuests: this.protocol?.nearbyQuests
    });
    if (!vm || typeof document === 'undefined') return vm;

    if (isMobileRuntimeActive()) {
      renderCinematicNpcDialog(this, vm);
      return vm;
    }

    const rec = this._createPakDialogWindow(
      'cry-ui-dialog-window',
      'npcHtmlDialog',
      'ui/game/dlg_dialog.xml',
      vm.questTitle ? `${vm.npcTitle} - ${vm.questTitle}` : vm.npcTitle,
      {
        fallbackWidth: 410,
        fallbackHeight: 536,
        onClose: () => this.protocol?.sendCloseDialog?.(vm.targetObjectId),
        onAsyncHydrated: () => this.handleDialogWindow(dialogEv)
      }
    );
    if (!rec) return vm;

    const htmlHost = rec.widgets.get('html_view') || rec.bodyHost;
    this._clearDialogHost(rec, htmlHost);

    const prose = document.createElement('div');
    prose.className = 'cry-pak-prose cry-ui-dialog-prose';
    prose.textContent = vm.bodyText;
    htmlHost.appendChild(prose);

    const actsDiv = document.createElement('div');
    actsDiv.className = 'cry-pak-dialog-actions';
    for (const act of vm.actions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cry-pak-action-btn cry-ui-chain-btn';
      btn.textContent = act.label;
      btn.addEventListener('click', () => {
        if (/armaz|warehouse|deposito|legion.*bank/i.test(act.label || '') || act.actionId === 26 || act.actionId === 27 || act.actionId === 56) {
          this._warehouseOpenRequested = true;
        }
        this.protocol?.sendDialogSelect?.(
          vm.targetObjectId,
          act.actionId,
          act.rewardIndex || 0,
          vm.dialogPageId,
          vm.questId || 0,
          0
        );
      });
      actsDiv.appendChild(btn);
    }
    htmlHost.appendChild(actsDiv);
    if (rec.footer) rec.footer.textContent = `Pagina #${vm.dialogPageId}${vm.htmlPath ? ` | ${vm.htmlPath}` : ''}`;
    return vm;
  },

  dismissHtmlDialog() {
    this.closeGameplayWindow('cry-ui-dialog-window');
  },

  // ---------- 6. Loot Window (ui/game/loot_dialog.xml) ----------
  handleLootUpdate(lootEv) {
    if (!lootEv || !Array.isArray(lootEv.items) || lootEv.items.length === 0) {
      this.dismissLootWindow();
      return null;
    }
    const lootAll = () => {
      this.scene?.soundBridge?.playUiSfx?.('loot', 0.36);
      for (const it of lootEv.items) {
        this.protocol?.sendLootItem?.(lootEv.targetObjectId, it.index);
      }
    };
    const rec = this._createPakDialogWindow(
      'cry-ui-loot-window',
      'lootDialog',
      'ui/game/loot_dialog.xml',
      this._cleanDisplayText(this.tr('STR_LOOT_DIALOG')) || `Saque - #${lootEv.targetObjectId}`,
      {
        fallbackWidth: 267,
        fallbackHeight: 366,
        onClose: () => {
          if (lootEv?.targetObjectId) this.protocol?.sendStartLoot?.(lootEv.targetObjectId, 1);
        },
        onAsyncHydrated: () => this.handleLootUpdate(lootEv),
        onButtonClick: (item) => {
          if (item.name === 'takeall_button') lootAll();
        }
      }
    );
    if (!rec) return null;

    const listHost = rec.widgets.get('item_list') || rec.bodyHost;
    this._clearDialogHost(rec, listHost);
    for (const it of lootEv.items) {
      const tpl = this.wasm?.lookupItemById?.(it.itemId) || null;
      const row = document.createElement('div');
      row.className = 'cry-pak-list-row';
      const iconBox = document.createElement('div');
      iconBox.className = 'cry-pak-itemview cry-pak-row-icon';
      renderItemViewSlot(this, iconBox, {
        filled: true,
        label: this._resolveItemDisplayName(it.itemId),
        iconName: tpl?.iconName || '',
        count: Number(it.count || 1)
      });
      const nm = document.createElement('div');
      nm.className = 'cry-pak-row-title';
      nm.textContent = `${this._resolveItemDisplayName(it.itemId)} x${it.count || 1}`;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cry-pak-mini-btn cry-ui-mini-btn';
      btn.textContent = 'Pegar';
      btn.addEventListener('click', () => {
        this.scene?.soundBridge?.playUiSfx?.('loot', 0.36);
        this.protocol?.sendLootItem?.(lootEv.targetObjectId, it.index);
      });
      row.appendChild(iconBox);
      row.appendChild(nm);
      row.appendChild(btn);
      listHost.appendChild(row);
    }

    const takeAllXmlBtn = rec.widgets.get('takeall_button');
    if (takeAllXmlBtn) {
      takeAllXmlBtn.classList?.add?.('cry-ui-chain-btn');
      takeAllXmlBtn.textContent = 'Pegar Tudo';
    } else if (rec.footer) {
      const allBtn = document.createElement('button');
      allBtn.type = 'button';
      allBtn.className = 'cry-pak-action-btn cry-ui-chain-btn';
      allBtn.textContent = 'Pegar Tudo';
      allBtn.addEventListener('click', lootAll);
      rec.footer.innerHTML = '';
      rec.footer.appendChild(allBtn);
    }
    return rec.el;
  },

  dismissLootWindow() {
    this.closeGameplayWindow('cry-ui-loot-window');
  },

  // ---------- 7. NPC Shop (ui/game/vendor_dialog.xml) ----------
  handleTradeList(shopEv, mode = 'buy') {
    if (!shopEv) {
      this.dismissShopWindow();
      return null;
    }
    this._lastShopEv = shopEv;
    const rec = this._createPakDialogWindow(
      'cry-ui-shop-window',
      'vendorDialog',
      'ui/game/vendor_dialog.xml',
      this._cleanDisplayText(this.tr('STR_VENDOR_DIALOG')) || 'Comerciante NPC',
      {
        fallbackWidth: 900,
        fallbackHeight: 590,
        tabs: [
          { key: 'buy', label: 'Comprar' },
          ...(shopEv.showSellTab !== false ? [{ key: 'sell', label: 'Vender' }] : [])
        ],
        activeTab: mode,
        onAsyncHydrated: () => this.handleTradeList(shopEv, mode),
        onTabChange: (nextMode) => {
          if (nextMode === 'register_item_btn' || nextMode === 'sell') this.handleTradeList(shopEv, 'sell');
          else this.handleTradeList(shopEv, 'buy');
        }
      }
    );
    if (!rec) return null;

    const listHost = rec.widgets.get('total_sell_list') || rec.bodyHost;
    this._clearDialogHost(rec, listHost);
    if (mode === 'buy') {
      const tabs = Array.isArray(shopEv.tabs) ? shopEv.tabs : [];
      const goods = [];
      for (const tabId of tabs) {
        const gList = this.wasm?.lookupGoodsListById?.(tabId);
        if (gList?.items) {
          for (const itemKey of gList.items) {
            const tpl = this.wasm?.lookupItemByName?.(itemKey);
            goods.push({ tabId, itemKey, tpl });
          }
        }
      }
      if (goods.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'cry-pak-empty';
        empty.textContent = 'Catalogo do vendedor carregando ou sem itens disponiveis.';
        listHost.appendChild(empty);
      } else {
        for (const entry of goods) {
          const itemId = Number(entry.tpl?.id || 0);
          const dispName = this._resolveItemDisplayName(itemId, entry.itemKey);
          const row = document.createElement('div');
          row.className = 'cry-pak-list-row';
          const iconBox = document.createElement('div');
          iconBox.className = 'cry-pak-itemview cry-pak-row-icon';
          renderItemViewSlot(this, iconBox, {
            filled: true,
            label: dispName,
            iconName: entry.tpl?.iconName || '',
            count: 1
          });
          const info = document.createElement('div');
          info.className = 'cry-pak-row-info';
          const nm = document.createElement('div');
          nm.className = 'cry-pak-row-title';
          nm.textContent = dispName;
          const price = Number(entry.tpl?.price || 0);
          const meta = document.createElement('div');
          meta.className = 'cry-pak-row-meta';
          meta.textContent = `${price.toLocaleString('pt-BR')} Kinah | Tab #${entry.tabId}`;
          info.appendChild(nm);
          info.appendChild(meta);
          const buyBtn = document.createElement('button');
          buyBtn.type = 'button';
          buyBtn.className = 'cry-pak-mini-btn cry-ui-mini-btn';
          buyBtn.textContent = 'Comprar';
          buyBtn.addEventListener('click', () => {
            if (itemId > 0) this.protocol?.sendBuyItemList?.(shopEv.targetObjectId, 0, [{ itemId, count: 1, tabId: entry.tabId }]);
          });
          row.appendChild(iconBox);
          row.appendChild(info);
          row.appendChild(buyBtn);
          listHost.appendChild(row);
        }
      }
    } else {
      const invItems = [...(this.protocol?.inventoryItems?.values?.() || [])]
        .filter((it) => Number(it.templateId) !== 182400001 && !it.soulBound);
      for (const it of invItems) {
        const tpl = this.wasm?.lookupItemById?.(it.templateId) || null;
        const dispName = this._resolveItemDisplayName(it.templateId);
        const row = document.createElement('div');
        row.className = 'cry-pak-list-row';
        const iconBox = document.createElement('div');
        iconBox.className = 'cry-pak-itemview cry-pak-row-icon';
        renderItemViewSlot(this, iconBox, {
          filled: true,
          label: dispName,
          iconName: tpl?.iconName || '',
          count: Number(it.count || 1),
          enchantLevel: Number(it.enchantLevel || 0)
        });
        const nm = document.createElement('div');
        nm.className = 'cry-pak-row-title';
        nm.textContent = `${dispName} x${it.count || 1}`;
        const sellBtn = document.createElement('button');
        sellBtn.type = 'button';
        sellBtn.className = 'cry-pak-mini-btn cry-ui-mini-btn';
        sellBtn.textContent = 'Vender';
        sellBtn.addEventListener('click', () => {
          this.protocol?.sendBuyItemList?.(shopEv.targetObjectId, 1, [{ objectId: it.objectId, count: it.count || 1, tabId: 0 }]);
        });
        row.appendChild(iconBox);
        row.appendChild(nm);
        row.appendChild(sellBtn);
        listHost.appendChild(row);
      }
    }
    this._setStaticWidgetText(rec.widgets, 'total_item_count', `Kinah: ${Number(this.protocol?.kinah || 0).toLocaleString('pt-BR')}`);
    if (rec.footer) rec.footer.textContent = `Kinah: ${Number(this.protocol?.kinah || 0).toLocaleString('pt-BR')} | Taxa: ${shopEv.buyPriceModifier || 100}%`;
    return rec.el;
  },

  dismissShopWindow() {
    this.closeGameplayWindow('cry-ui-shop-window');
  },

  // ---------- 8. Warehouse (ui/game/warehouse_dialog.xml) ----------
  handleWarehouseUpdate(whEv, mode = 'withdraw') {
    if (!whEv) return null;
    const isAlreadyOpen = Boolean(this._gameplayWindows?.has?.('cry-ui-warehouse-window'));
    // GameServer sends SM_WAREHOUSE_INFO silently during initial login sync; only open the UI on explicit request or refresh.
    if (!isAlreadyOpen && !whEv.explicitOpen && !this._warehouseOpenRequested) {
      return null;
    }
    this._warehouseOpenRequested = false;
    this._lastWarehouseEv = whEv;
    this._warehouseMode = mode === 'deposit' ? 'deposit' : 'withdraw';
    const whType = Number(whEv.warehouseType || 1);
    const rec = this._createPakDialogWindow(
      'cry-ui-warehouse-window',
      'warehouseDialog',
      'ui/game/warehouse_dialog.xml',
      this._cleanDisplayText(this.tr('STR_WAREHOUSE_DIALOG')) || `Armazem (#${whType})`,
      {
        fallbackWidth: 414,
        fallbackHeight: 421,
        tabs: [
          { key: 'withdraw', label: 'Retirar' },
          { key: 'deposit', label: 'Depositar' }
        ],
        activeTab: this._warehouseMode,
        onAsyncHydrated: () => this.handleWarehouseUpdate(this._lastWarehouseEv || whEv, this._warehouseMode),
        onTabChange: (nextTab) => this.handleWarehouseUpdate(this._lastWarehouseEv || whEv, nextTab === 'deposit' ? 'deposit' : 'withdraw')
      }
    );
    if (!rec) return null;
    const listHost = rec.widgets.get('personal_warehouse') || rec.bodyHost;
    this._clearDialogHost(rec, listHost);
    const whItems = [...(this.protocol?.warehouseItems?.get?.(whType)?.values?.() || whEv.items || [])];
    if (this._warehouseMode === 'deposit') {
      const invItems = [...(this.protocol?.inventoryItems?.values?.() || [])]
        .filter((it) => Number(it.templateId) !== 182400001 && !it.soulBound);
      if (invItems.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'cry-pak-empty';
        empty.textContent = 'Nenhum item disponivel no inventario para depositar.';
        listHost.appendChild(empty);
      } else {
        for (const it of invItems) {
          const tpl = this.wasm?.lookupItemById?.(it.templateId) || null;
          const dispName = this._resolveItemDisplayName(it.templateId);
          const row = document.createElement('div');
          row.className = 'cry-pak-list-row';
          const iconBox = document.createElement('div');
          iconBox.className = 'cry-pak-itemview cry-pak-row-icon';
          renderItemViewSlot(this, iconBox, {
            filled: true,
            label: dispName,
            iconName: tpl?.iconName || '',
            count: Number(it.count || 1),
            enchantLevel: Number(it.enchantLevel || 0)
          });
          const nm = document.createElement('div');
          nm.className = 'cry-pak-row-title';
          nm.textContent = `${dispName} x${it.count || 1}`;
          const depBtn = document.createElement('button');
          depBtn.type = 'button';
          depBtn.className = 'cry-pak-mini-btn cry-ui-mini-btn';
          depBtn.textContent = 'Depositar';
          depBtn.addEventListener('click', () => this.protocol?.sendMoveItem?.(it.objectId, 0, whType, -1));
          row.appendChild(iconBox);
          row.appendChild(nm);
          row.appendChild(depBtn);
          listHost.appendChild(row);
        }
      }
    } else if (whItems.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'cry-pak-empty';
      empty.textContent = 'Armazem vazio.';
      listHost.appendChild(empty);
    } else {
      for (const it of whItems) {
        const tpl = this.wasm?.lookupItemById?.(it.templateId) || null;
        const dispName = this._resolveItemDisplayName(it.templateId);
        const row = document.createElement('div');
        row.className = 'cry-pak-list-row';
        const iconBox = document.createElement('div');
        iconBox.className = 'cry-pak-itemview cry-pak-row-icon';
        renderItemViewSlot(this, iconBox, {
          filled: true,
          label: dispName,
          iconName: tpl?.iconName || '',
          count: Number(it.count || 1),
          enchantLevel: Number(it.enchantLevel || 0)
        });
        const nm = document.createElement('div');
        nm.className = 'cry-pak-row-title';
        nm.textContent = `${dispName} x${it.count || 1}`;
        const wdBtn = document.createElement('button');
        wdBtn.type = 'button';
        wdBtn.className = 'cry-pak-mini-btn cry-ui-mini-btn';
        wdBtn.textContent = 'Retirar';
        wdBtn.addEventListener('click', () => this.protocol?.sendMoveItem?.(it.objectId, whType, 0, -1));
        row.appendChild(iconBox);
        row.appendChild(nm);
        row.appendChild(wdBtn);
        listHost.appendChild(row);
      }
    }
    this._setStaticWidgetText(rec.widgets, 'money', Number(this.protocol?.kinah || 0).toLocaleString('pt-BR'));
    if (rec.footer) rec.footer.textContent = `Itens armazenados: ${whItems.length}`;
    return rec.el;
  }

  // ---------- 9. World Map ('M' -> ui/game/v3_map_dialog.xml) & Transparent Map ('N' -> ui/game/transparent_map_dialog.xml) ----------
};
