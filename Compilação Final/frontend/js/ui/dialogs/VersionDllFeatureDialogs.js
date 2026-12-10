// frontend/js/ui/dialogs/VersionDllFeatureDialogs.js
// Dedicated clean-room UI consumers for Version.dll custom protocol packets:
//   0x1E2 SM_AIONLOOK_SHOP_LIST  -> toggleAionLookShopWindow
//   0x1E3 SM_BR_TEMPLATE_SYNC    -> applyTemplateSyncOverrides
//   0x1E4 SM_BR_LOBBY_HUD        -> renderBrLobbyHudBanner
//   0x1E5 SM_DAEVAPASS_SYNC      -> toggleDaevaPassWindow (Standard-Only, zero Premium/monetization upsells)
//   0x1A2 SM_SIEL_HAMMER_RESULT  -> showSielHammerFeedback
// Plus dedicated Siel's Anvil / Highcraft panel so Start Bar / Game Menu never misroute to unrelated tabs.

import { resolveEffectivePtLang as isPortugueseLang } from './DefaultOptionsHelper.js';

function readLiveQunaBalance(cryUi) {
  const raw = cryUi?.protocol?.qunaBalance;
  const num = Number(raw && typeof raw === 'object' ? (raw.balance ?? raw.paidQuna ?? 0) : (raw ?? cryUi?.protocol?.playerStats?.quna ?? 0));
  return Number.isFinite(num) ? Math.max(0, num) : 0;
}

function createCenterNotice(text, color = '#ffffff', durationMs = 3200) {
  if (typeof document === 'undefined' || !text) return null;
  let el = document.getElementById('cry-ui-vdll-center-notice');
  if (!el) {
    el = document.createElement('div');
    el.id = 'cry-ui-vdll-center-notice';
    el.style.cssText = [
      'position:fixed', 'left:50%', 'top:28%', 'transform:translate(-50%,-50%)',
      'z-index:9600', 'padding:10px 22px', 'border-radius:6px',
      'background:rgba(10,16,28,0.86)', 'border:1px solid rgba(206,184,132,0.55)',
      'font-size:15px', 'font-weight:700', 'text-align:center', 'pointer-events:none',
      'text-shadow:0 2px 6px rgba(0,0,0,0.95)', 'transition:opacity 0.25s ease'
    ].join(';');
    document.body.appendChild(el);
  }
  el.textContent = String(text);
  el.style.color = color;
  el.style.opacity = '1';
  if (el._hideTimer) { clearTimeout(el._hideTimer); el._hideTimer = null; }
  if (el._removeTimer) { clearTimeout(el._removeTimer); el._removeTimer = null; }
  el._hideTimer = setTimeout(() => {
    el.style.opacity = '0';
    el._removeTimer = setTimeout(() => { if (el.style.opacity === '0') el.remove(); }, 280);
    el._removeTimer?.unref?.();
  }, durationMs);
  el._hideTimer?.unref?.();
  return el;
}

function formatCountdownMs(ms) {
  const sec = Math.max(0, Math.floor(Number(ms || 0) / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function toggleAionLookShopWindow(cryUi, forceOpen = false) {
  if (!cryUi || typeof document === 'undefined') return false;
  const winId = 'cry-ui-aionlook-shop-window';
  if (!forceOpen && cryUi._gameplayWindows?.has(winId)) {
    cryUi.closeGameplayWindow(winId);
    return false;
  }
  const isPt = isPortugueseLang(cryUi);
  const prevRec = cryUi._gameplayWindows?.get(winId);
  if (prevRec?._aionLookTimer) { clearInterval(prevRec._aionLookTimer); prevRec._aionLookTimer = null; }
  let rec = null;
  rec = cryUi._createPakDialogWindow(
    winId,
    'aionLookShopDialog',
    'ui/game/aionlook_dialog.xml',
    'Aion Look',
    {
      fallbackWidth: 520,
      fallbackHeight: 420,
      onAsyncHydrated: () => toggleAionLookShopWindow(cryUi, true),
      onClose: () => { if (rec?._aionLookTimer) { clearInterval(rec._aionLookTimer); rec._aionLookTimer = null; } }
    }
  );
  if (!rec) return false;
  if (!forceOpen && !(cryUi.protocol?.compat?.sessionState?.aionLookItems?.length > 0)) {
    cryUi.protocol?.sendAionLookShopRequest?.(isPt);
  }
  if (rec._aionLookTimer) { clearInterval(rec._aionLookTimer); rec._aionLookTimer = null; }
  const host = rec.bodyHost || rec.el;
  cryUi._clearDialogHost?.(rec, host);
  host.querySelector?.('.cry-pak-vdll-panel')?.remove?.();
  rec.el?.querySelector?.('.cry-pak-vdll-panel')?.remove?.();
  const ss = cryUi.protocol?.compat?.sessionState || null;
  const items = Array.isArray(ss?.aionLookItems) && ss.aionLookItems.length > 0
    ? ss.aionLookItems
    : (Array.isArray(cryUi.protocol?.aionLookItems) ? cryUi.protocol.aionLookItems : []);

  const wrap = document.createElement('div');
  wrap.className = 'cry-pak-vdll-panel';
  wrap.style.cssText = rec.isPakXml
    ? 'position:absolute;inset:38px 10px 10px 10px;z-index:30;display:flex;flex-direction:column;gap:8px;padding:12px;border-radius:4px;box-sizing:border-box;background:rgba(10,15,24,0.97);color:#e6eef7;font-size:12px;'
    : 'display:flex;flex-direction:column;gap:8px;padding:10px;height:100%;min-height:0;box-sizing:border-box;background:rgba(10,15,24,0.96);color:#e6eef7;font-size:12px;';

  const topBar = document.createElement('div');
  topBar.style.cssText = 'display:flex;justify-content:space-between;align-items:center;padding-bottom:6px;border-bottom:1px solid rgba(206,184,132,0.3);';
  const qunaLbl = document.createElement('span');
  const syncQunaLabel = () => {
    const q = readLiveQunaBalance(cryUi);
    qunaLbl.textContent = `Quna: ${q.toLocaleString(isPt ? 'pt-BR' : 'en-US')}`;
    return q;
  };
  syncQunaLabel();
  qunaLbl.style.cssText = 'color:#ffd96e;font-weight:700;';
  const cdLbl = document.createElement('span');
  let timerMounted = false;
  const updateCd = () => {
    if (timerMounted && cdLbl.isConnected === false) {
      if (rec?._aionLookTimer) { clearInterval(rec._aionLookTimer); rec._aionLookTimer = null; }
      return;
    }
    syncQunaLabel();
    const rem = ss?.getAionLookRemainingMs?.() ?? 0;
    cdLbl.textContent = rem > 0 ? `${isPt ? 'Renova em' : 'Resets in'}: ${formatCountdownMs(rem)}` : (isPt ? 'Ciclo 12h ativo' : '12h rotation');
  };
  updateCd();
  rec._aionLookTimer = setInterval(updateCd, 1000);
  rec._aionLookTimer?.unref?.();
  const reqBtn = document.createElement('button');
  reqBtn.type = 'button';
  reqBtn.className = 'cry-pak-action-btn';
  reqBtn.textContent = isPt ? 'Sincronizar' : 'Refresh';
  reqBtn.addEventListener('click', () => {
    cryUi.protocol?.sendAionLookShopRequest?.(isPt);
  });
  topBar.append(qunaLbl, cdLbl, reqBtn);
  wrap.appendChild(topBar);

  const list = document.createElement('div');
  list.style.cssText = 'flex:1;overflow-y:auto;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;';
  if (items.length === 0) {
    const empty = document.createElement('div');
    empty.style.cssText = 'grid-column:1/-1;padding:24px;text-align:center;color:#aebfd2;';
    empty.textContent = isPt
      ? 'Nenhum item disponível no momento. Clique em Sincronizar para atualizar.'
      : 'No items available yet. Click Refresh to update.';
    list.appendChild(empty);
  } else {
    for (const it of items) {
      const card = document.createElement('div');
      card.className = 'cry-pak-list-row';
      card.style.cssText = 'display:flex;flex-direction:column;gap:4px;padding:8px;border:1px solid rgba(170,192,220,0.22);border-radius:4px;background:rgba(16,24,40,0.72);';
      const itemId = Number(it.itemId || it.templateId || 0);
      const itemTpl = itemId > 0 ? (cryUi.wasm?.lookupItemById?.(itemId) || null) : null;
      const itemName = it.name || cryUi._resolveItemDisplayName?.(itemId) || `Item #${it.goodsId || itemId || 0}`;
      const price = Math.max(0, Number(it.price || it.qunaPrice || 0));
      const headRow = document.createElement('div');
      headRow.style.cssText = 'display:flex;align-items:center;gap:8px;min-width:0;';
      if (itemTpl?.iconName && typeof cryUi.resolveIconDataUrlAsync === 'function') {
        const ico = document.createElement('span');
        ico.style.cssText = 'width:28px;height:28px;flex:0 0 28px;border-radius:4px;background:rgba(24,36,56,0.9) center/cover no-repeat;';
        cryUi.resolveIconDataUrlAsync(itemTpl.iconName).then((u) => { if (u) ico.style.backgroundImage = `url("${u}")`; }).catch(() => {});
        headRow.appendChild(ico);
      }
      const titleEl = document.createElement('div');
      titleEl.style.cssText = 'font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;text-align:left;';
      titleEl.textContent = itemName;
      headRow.appendChild(titleEl);
      const foot = document.createElement('div');
      foot.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-top:4px;';
      const pSpan = document.createElement('span');
      pSpan.style.color = '#ffd96e';
      pSpan.textContent = `${price.toLocaleString(isPt ? 'pt-BR' : 'en-US')} Quna`;
      const buyBtn = document.createElement('button');
      buyBtn.type = 'button';
      buyBtn.className = 'cry-pak-action-btn';
      buyBtn.textContent = isPt ? 'Comprar' : 'Buy';
      const goodsId = Math.max(0, Number(it.goodsId || it.itemId || 0) | 0);
      buyBtn.disabled = goodsId <= 0;
      buyBtn.addEventListener('click', () => {
        if (buyBtn.disabled || goodsId <= 0) return;
        const liveQuna = syncQunaLabel();
        if (price > liveQuna) {
          createCenterNotice(isPt ? 'Quna insuficiente.' : 'Not enough Quna.', '#ffffff', 3000);
          return;
        }
        buyBtn.disabled = true;
        const unlock = setTimeout(() => { buyBtn.disabled = false; }, 1200);
        unlock?.unref?.();
        cryUi.protocol?.sendAionLookShopBuy?.([{ goodsId, quantity: 1 }]);
      });
      foot.append(pSpan, buyBtn);
      card.append(headRow, foot);
      list.appendChild(card);
    }
  }
  wrap.appendChild(list);
  host.appendChild(wrap);
  timerMounted = Boolean(cdLbl.isConnected);
  return true;
}

function hasDaevaPassEntries(dp) {
  return Boolean(dp && (
    (Array.isArray(dp.seasons) && dp.seasons.length > 0) ||
    (Array.isArray(dp.missions) && dp.missions.length > 0) ||
    (Array.isArray(dp.rewards) && dp.rewards.length > 0)
  ));
}

export function toggleDaevaPassWindow(cryUi, forceOpen = false) {
  if (!cryUi || typeof document === 'undefined') return false;
  const winId = 'cry-ui-daevapass-window';
  if (!forceOpen && cryUi._gameplayWindows?.has(winId)) {
    cryUi.closeGameplayWindow(winId);
    return false;
  }
  const isPt = isPortugueseLang(cryUi);
  const rec = cryUi._createPakDialogWindow(
    winId,
    'daevaPassDialog',
    'ui/game/battle_pass_dialog.xml',
    isPt ? 'Passe Daeva (Padrão)' : 'Daeva Pass (Standard)',
    { fallbackWidth: 540, fallbackHeight: 420, onAsyncHydrated: () => toggleDaevaPassWindow(cryUi, true) }
  );
  if (!rec) return false;
  const host = rec.bodyHost || rec.el;
  cryUi._clearDialogHost?.(rec, host);
  const ssDp = cryUi.protocol?.compat?.sessionState?.daevaPass;
  const protoDp = cryUi.protocol?.devaPassState;
  const dp = hasDaevaPassEntries(ssDp) ? ssDp : (hasDaevaPassEntries(protoDp) ? protoDp : { seasons: [], missions: [], rewards: [] });

  const wrap = document.createElement('div');
  wrap.className = 'cry-pak-vdll-panel';
  wrap.style.cssText = 'display:flex;flex-direction:column;gap:8px;padding:10px;height:100%;min-height:0;box-sizing:border-box;background:rgba(10,15,24,0.96);color:#e6eef7;font-size:12px;';

  const season = Array.isArray(dp.seasons) && dp.seasons.length > 0 ? dp.seasons[0] : null;
  const hdr = document.createElement('div');
  hdr.style.cssText = 'padding-bottom:6px;border-bottom:1px solid rgba(206,184,132,0.3);display:flex;justify-content:space-between;';
  hdr.innerHTML = '';
  const sTitle = document.createElement('strong');
  sTitle.style.color = '#f2dfb4';
  sTitle.textContent = season
    ? `${isPt ? 'Temporada' : 'Season'} #${season.id ?? season.seasonId ?? 1} (${isPt ? 'Nível' : 'Lv.'} ${season.level ?? 1})`
    : (isPt ? 'Trilha Padrão — Sem temporada ativa' : 'Standard Track — No active season');
  const sTag = document.createElement('span');
  sTag.style.color = '#8fd8a8';
  sTag.textContent = isPt ? 'Somente Padrão' : 'Standard Only';
  hdr.append(sTitle, sTag);
  wrap.appendChild(hdr);

  const body = document.createElement('div');
  body.style.cssText = 'flex:1;overflow-y:auto;display:flex;flex-direction:column;gap:6px;';
  const missions = Array.isArray(dp.missions) ? dp.missions : [];
  const rewards = (Array.isArray(dp.rewards) ? dp.rewards : [])
    .filter((rw) => rw && !rw.isPremium && !rw.premium && !/^premium$/i.test(String(rw.track || '')));

  if (missions.length === 0 && rewards.length === 0) {
    const empty = document.createElement('div');
    empty.style.cssText = 'padding:22px;text-align:center;color:#aebfd2;';
    empty.textContent = isPt
      ? 'Nenhuma missão ou recompensa ativa sincronizada pelo servidor nesta sessão.'
      : 'No active Daeva Pass missions or rewards synced by the server in this session.';
    body.appendChild(empty);
  }
  if (missions.length > 0) {
    const mh = document.createElement('div');
    mh.className = 'cry-pak-stat-group-hdr';
    mh.textContent = isPt ? `Missões (${missions.length})` : `Missions (${missions.length})`;
    body.appendChild(mh);
    for (const m of missions) {
      const row = document.createElement('div');
      row.className = 'cry-pak-list-row';
      row.style.cssText = 'display:flex;justify-content:space-between;padding:5px 8px;';
      const lbl = document.createElement('span');
      const mId = m.eventId ?? m.id ?? m.missionId ?? 0;
      const mTitle = String(m.title || m.name || '').trim();
      const expTag = Number(m.completeExp) > 0 ? ` (+${Number(m.completeExp)} EXP)` : '';
      lbl.textContent = `${mTitle || `${isPt ? 'Missão' : 'Mission'} #${mId}`}${expTag}`;
      if (m.description) lbl.title = String(m.description);
      const prog = document.createElement('span');
      prog.style.color = '#ffd96e';
      prog.style.whiteSpace = 'nowrap';
      prog.textContent = `${Number(m.progress || 0)} / ${Math.max(1, Number(m.targetCount ?? m.target ?? m.maxProgress ?? 1))}`;
      row.append(lbl, prog);
      body.appendChild(row);
    }
  }
  if (rewards.length > 0) {
    const rh = document.createElement('div');
    rh.className = 'cry-pak-stat-group-hdr';
    rh.textContent = isPt ? `Recompensas Padrão (${rewards.length})` : `Standard Rewards (${rewards.length})`;
    body.appendChild(rh);
    for (const rw of rewards) {
      const row = document.createElement('div');
      row.className = 'cry-pak-list-row';
      row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;padding:5px 8px;';
      const lbl = document.createElement('span');
      const rwLv = rw.passLevel ?? rw.level ?? 1;
      const rwItemId = Number(rw.basicItem1 ?? rw.itemId ?? 0);
      const rwCount = Math.max(1, Number(rw.basicCount1 ?? rw.count ?? 1));
      const rwItem2 = Number(rw.basicItem2 ?? 0);
      const rwCount2 = Math.max(1, Number(rw.basicCount2 ?? 1));
      const itemNm = cryUi._resolveItemDisplayName?.(rwItemId) || `Item #${rwItemId || rw.rewardId || rw.id || 0}`;
      const extraNm = rwItem2 > 0 ? ` + ${cryUi._resolveItemDisplayName?.(rwItem2) || `Item #${rwItem2}`} x${rwCount2}` : '';
      lbl.textContent = `${isPt ? 'Nível' : 'Lv.'} ${rwLv} — ${itemNm} x${rwCount}${extraNm}`;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cry-pak-action-btn';
      const seasonLv = Number(season?.level ?? Infinity);
      const lockedByLevel = Number.isFinite(Number(rwLv)) && Number(rwLv) > seasonLv;
      btn.disabled = Boolean(rw.claimed || lockedByLevel);
      btn.textContent = rw.claimed ? (isPt ? 'Resgatado' : 'Claimed') : (isPt ? 'Resgatar' : 'Claim');
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        btn.disabled = true;
        const unlock = setTimeout(() => { if (!rw.claimed) btn.disabled = false; }, 1200);
        unlock?.unref?.();
        cryUi.protocol?.sendClaimDaevaPassReward?.(rw.rewardId ?? rw.id ?? rwLv);
      });
      row.append(lbl, btn);
      body.appendChild(row);
    }
  }
  wrap.appendChild(body);
  host.appendChild(wrap);
  return true;
}

export function renderBrLobbyHudBanner(cryUi, hudState = null) {
  if (typeof document === 'undefined') return null;
  const id = 'cry-ui-br-lobby-hud';
  const existing = document.getElementById(id);
  const hasPayload = Boolean(hudState && (hudState.phase || hudState.playerCount || hudState.countdownSec));
  if (!hudState || hudState.visible === false || (hudState.visible !== true && !hasPayload)) {
    existing?.remove();
    return null;
  }
  const el = existing || document.createElement('div');
  el.id = id;
  el.style.cssText = [
    'position:fixed', 'top:76px', 'left:50%', 'transform:translateX(-50%)',
    'z-index:3450', 'padding:6px 16px', 'border-radius:6px', 'pointer-events:none',
    'background:rgba(12,18,32,0.88)', 'border:1px solid rgba(226,184,96,0.65)',
    'color:#f4ead2', 'font-size:12.5px', 'font-weight:700', 'display:flex', 'gap:14px', 'align-items:center'
  ].join(';');
  const isPt = isPortugueseLang(cryUi);
  const phaseLabel = String(hudState.phase || (isPt ? 'Fila Battle Royale' : 'Battle Royale Queue'));
  const players = `${Number(hudState.playerCount || 0)}/${Number(hudState.maxPlayers || 60)}`;
  const timer = Number(hudState.countdownSec || 0) > 0 ? ` | ${hudState.countdownSec}s` : '';
  el.textContent = `${phaseLabel}  ·  ${isPt ? 'Jogadores' : 'Players'}: ${players}${timer}`;
  if (!el.parentNode) document.body.appendChild(el);
  return el;
}

export function applyTemplateSyncOverrides(cryUi, ev) {
  if (!cryUi?.protocol || !ev) return 0;
  if (!(cryUi.protocol.templateOverrides instanceof Map)) {
    cryUi.protocol.templateOverrides = new Map();
  }
  const map = cryUi.protocol.templateOverrides;
  let applied = 0;
  for (const entry of (ev.entries || ev.items || [])) {
    const id = Number(entry?.itemId ?? entry?.templateId ?? entry?.id ?? 0);
    if (id > 0) {
      if (!map.has(id) && map.size >= 20000) {
        const oldest = map.keys().next().value;
        if (oldest !== undefined) map.delete(oldest);
      }
      const prev = map.get(id);
      map.set(id, prev ? { ...prev, ...entry } : { ...entry });
      applied++;
    }
  }
  if (applied > 0) {
    for (const kind of ['inventory', 'profile', 'aionlook', 'daevapass', 'broker']) {
      cryUi.refreshOpenGameplayWindows?.(kind);
    }
  }
  return applied;
}

export function showSielHammerFeedback(cryUi, ev) {
  const isPt = isPortugueseLang(cryUi);
  if (ev?.ok) {
    createCenterNotice(isPt ? 'Martelo de Siel concluído.' : "Siel's Hammer completed.", '#ffe28a', 2600);
  } else if (!ev?.suppressLocalStopNotice) {
    createCenterNotice(isPt ? `Martelo de Siel interrompido (código ${ev?.status ?? 1}).` : `Siel's Hammer failed (code ${ev?.status ?? 1}).`, '#ffb0a0', 2800);
  }
}

export function toggleHighcraftWindow(cryUi, forceOpen = false) {
  if (!cryUi || typeof document === 'undefined') return false;
  const winId = 'cry-ui-highcraft-window';
  if (!forceOpen && cryUi._gameplayWindows?.has(winId)) {
    cryUi.closeGameplayWindow(winId);
    return false;
  }
  const isPt = isPortugueseLang(cryUi);
  const rec = cryUi._createPakDialogWindow(
    winId,
    'highcraftDialog',
    'ui/game/specialcraft_dialog.xml',
    isPt ? 'Bigorna de Siel / Criação Especial' : "Siel's Anvil / Special Craft",
    { fallbackWidth: 420, fallbackHeight: 240, onAsyncHydrated: () => toggleHighcraftWindow(cryUi, true) }
  );
  if (!rec) return false;
  const host = rec.bodyHost || rec.el;
  cryUi._clearDialogHost?.(rec, host);
  const box = document.createElement('div');
  box.style.cssText = 'padding:14px;display:flex;flex-direction:column;gap:10px;color:#dce8f6;font-size:12px;';
  const desc = document.createElement('div');
  desc.textContent = isPt
    ? 'Consulte receitas de criação, combine materiais no Inventário ou busque componentes no Leilão Global.'
    : 'Inspect crafting recipes, combine materials in Inventory, or browse components in the Global Broker.';
  const row = document.createElement('div');
  row.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;';
  const makeBtn = (label, fn) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cry-pak-action-btn';
    b.textContent = label;
    b.addEventListener('click', () => { cryUi.closeGameplayWindow(winId); fn(); });
    return b;
  };
  row.append(
    makeBtn(isPt ? 'Receitas [K]' : 'Recipes [K]', () => cryUi.toggleSkillbookWindow?.('craft')),
    makeBtn(isPt ? 'Inventário [I]' : 'Inventory [I]', () => cryUi.toggleInventoryWindow?.()),
    makeBtn(isPt ? 'Leilão Global' : 'Global Broker', () => cryUi.toggleBrokerWindow?.())
  );
  box.append(desc, row);
  host.appendChild(box);
  return true;
}
