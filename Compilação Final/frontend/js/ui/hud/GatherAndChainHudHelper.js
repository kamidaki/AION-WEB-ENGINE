// frontend/js/ui/hud/GatherAndChainHudHelper.js
// Native-parity Gathering dual-bar extraction gauge (SM_GATHER_UPDATE actions 0..8) with PAK SFX/VFX
// and rich Desktop Chain Skill icon popup with live countdown timer bar.

import { AnimState } from '../../scene/AnimationController.js';

function resolveGatherSoundKind(itemName = '', skillId = 0) {
  const txt = String(itemName || '').toLowerCase();
  if (/ore|iron|copper|titanium|orichalcum|adamantium|gem|diamond|ruby|sapphire|crystal|silver|gold|min[eé]rio|pedra/.test(txt)) return 'mine';
  if (/wood|log|tree|timber|madeira|tronco/.test(txt)) return 'axe';
  if (Number(skillId) === 30003 || /aether|[eé]ter|vortex/.test(txt)) return 'aether';
  return 'herb';
}

export function dismissGatherGaugeUi(cryUi) {
  if (cryUi?._gatherHideTimer) {
    clearTimeout(cryUi._gatherHideTimer);
    cryUi._gatherHideTimer = null;
  }
  if (cryUi?._gatherBarEl?.parentNode) {
    cryUi._gatherBarEl.parentNode.removeChild(cryUi._gatherBarEl);
  }
  if (cryUi) cryUi._gatherBarEl = null;
}

export function updateGatherProgressUi(cryUi, ev) {
  if (!cryUi || !ev) return false;
  const action = Number(ev.action ?? 0);
  const success = Math.max(0, Math.min(100, Number(ev.success ?? 0)));
  const failure = Math.max(0, Math.min(100, Number(ev.failure ?? 0)));
  const tpl = ev.itemId ? (cryUi.wasm?.lookupItemById?.(ev.itemId) || null) : null;
  const rawName = (tpl?.desc && cryUi.wasm?.lookupString?.(tpl.desc)) || tpl?.name || `Coleta #${ev.itemId || 0}`;
  const itemName = cryUi._cleanDisplayText?.(rawName) || rawName;
  const kind = resolveGatherSoundKind(itemName, ev.skillId);
  const gender = Number(cryUi.protocol?.selectedChar?.gender ?? 1);
  const isFinished = action === 5 || action === 6 || action === 7 || action === 8;

  if (cryUi._gatherHideTimer) {
    clearTimeout(cryUi._gatherHideTimer);
    cryUi._gatherHideTimer = null;
  }

  if (!isFinished) {
    cryUi.scene?.animationController?.setState?.(AnimState.INTERACT);
    cryUi.scene?.soundBridge?.playGatherSfx?.(action === 0 ? 'start' : 'tick', kind, gender);
  } else {
    cryUi.scene?.animationController?.setState?.(AnimState.IDLE);
    if (action === 6) {
      cryUi.scene?.soundBridge?.playGatherSfx?.('success', kind, gender);
      if (cryUi.scene?.charPos) {
        cryUi.scene.vfxSystem?.spawnBurst?.({
          pos: [cryUi.scene.charPos[0], cryUi.scene.charPos[1] + 1.1, cryUi.scene.charPos[2]],
          count: 16,
          color: [0.42, 0.95, 0.68],
          speed: 2.0,
          life: 0.75,
          size: 0.45,
          additive: true
        });
      }
    } else if (action === 7) {
      cryUi.scene?.soundBridge?.playGatherSfx?.('fail', kind, gender);
    }
  }

  if (typeof document === 'undefined') return true;
  if (action === 5 || action === 8) {
    dismissGatherGaugeUi(cryUi);
    return true;
  }

  let wrap = cryUi._gatherBarEl;
  if (!wrap || !wrap.parentNode) {
    wrap = document.createElement('div');
    wrap.id = 'cry-ui-gather-bar';
    wrap.style.cssText = 'position:fixed;left:50%;bottom:215px;transform:translateX(-50%);width:308px;padding:8px 10px;background:rgba(10,16,26,0.92);border:1px solid rgba(196,170,112,0.72);border-radius:4px;box-shadow:0 6px 20px rgba(0,0,0,0.65);z-index:3520;pointer-events:auto;color:#f0ead6;font-family:inherit;';
    wrap.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;font-size:11.5px;font-weight:700;">
        <span data-gather-title style="color:#f4e3ae;text-shadow:0 1px 2px #000;"></span>
        <button type="button" data-gather-cancel style="background:rgba(90,28,28,0.85);color:#ffd7d2;border:1px solid rgba(210,110,100,0.55);border-radius:2px;font-size:10px;padding:1px 6px;cursor:pointer;">Cancelar</button>
      </div>
      <div style="height:10px;background:rgba(6,12,20,0.9);border:1px solid rgba(90,150,210,0.5);border-radius:2px;overflow:hidden;margin-bottom:4px;position:relative;">
        <div data-gather-succ style="height:100%;width:0%;background:linear-gradient(90deg,#2478d8,#58d4ff);transition:width 140ms linear;"></div>
      </div>
      <div style="height:7px;background:rgba(18,8,10,0.9);border:1px solid rgba(195,84,84,0.45);border-radius:2px;overflow:hidden;">
        <div data-gather-fail style="height:100%;width:0%;background:linear-gradient(90deg,#a62424,#f0584a);transition:width 140ms linear;"></div>
      </div>
    `;
    const cancelBtn = wrap.querySelector('[data-gather-cancel]');
    cancelBtn?.addEventListener('click', () => {
      cryUi.protocol?.sendGather?.(-1);
      dismissGatherGaugeUi(cryUi);
    });
    (cryUi._hudWidgets?.hud || document.body).appendChild(wrap);
    cryUi._gatherBarEl = wrap;
  }

  const titleEl = wrap.querySelector('[data-gather-title]');
  const succEl = wrap.querySelector('[data-gather-succ]');
  const failEl = wrap.querySelector('[data-gather-fail]');
  const statusTag = action === 6 ? ' (Sucesso!)' : (action === 7 ? ' (Falhou)' : (action === 3 ? ' (Critico!)' : ''));
  if (titleEl) titleEl.textContent = `${itemName}${statusTag}`;
  if (succEl) {
    succEl.style.width = `${action === 6 ? 100 : success}%`;
    succEl.style.background = action === 3
      ? 'linear-gradient(90deg,#7c3aed,#d98aff)'
      : 'linear-gradient(90deg,#2478d8,#58d4ff)';
  }
  if (failEl) failEl.style.width = `${action === 7 ? 100 : failure}%`;

  if (action === 6 || action === 7) {
    cryUi._gatherHideTimer = setTimeout(() => dismissGatherGaugeUi(cryUi), 1100);
  }
  return true;
}

export function renderRichChainSkillPopup(cryUi, chains = [], timeWindowMs = 5000) {
  const box = cryUi?._combatHud?.chainPopup;
  if (!box || typeof document === 'undefined') return false;
  box.innerHTML = '';
  const list = Array.isArray(chains) ? chains.slice(0, 3) : [];
  if (list.length === 0) {
    box.style.display = 'none';
    return false;
  }
  const dur = Math.max(1000, Number(timeWindowMs) || 5000);
  cryUi._chainProcDurationMs = dur;
  box.style.display = 'flex';
  box.style.gap = '6px';
  box.style.alignItems = 'center';

  list.forEach((ch, idx) => {
    const sid = Number(ch.skillId || 0);
    const tpl = sid ? (cryUi.wasm?.lookupSkillById?.(sid) || null) : null;
    const rawLbl = (tpl?.desc && cryUi.wasm?.lookupString?.(tpl.desc)) || ch.name || tpl?.name || `Chain #${sid}`;
    const lbl = cryUi._cleanDisplayText?.(rawLbl) || rawLbl;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cry-ui-chain-btn';
    btn.title = idx === 0 ? `${lbl} [Q]` : lbl;
    btn.style.cssText = 'position:relative;display:flex;align-items:center;gap:6px;padding:4px 8px 6px 4px;background:rgba(12,18,30,0.92);border:1.5px solid #f0c965;border-radius:4px;box-shadow:0 0 12px rgba(244,200,88,0.55);color:#fff6d6;cursor:pointer;overflow:hidden;';

    const iconBox = document.createElement('div');
    iconBox.style.cssText = 'width:32px;height:32px;border-radius:3px;border:1px solid rgba(255,220,130,0.7);background:rgba(28,38,56,0.9) center/100% 100% no-repeat;flex-shrink:0;position:relative;';
    if (idx === 0) {
      const kb = document.createElement('span');
      kb.textContent = 'Q';
      kb.style.cssText = 'position:absolute;left:2px;top:1px;font-size:9px;font-weight:800;color:#ffe680;text-shadow:0 1px 2px #000;';
      iconBox.appendChild(kb);
    }
    const iconName = ch.iconName || tpl?.iconName || '';
    if (iconName && typeof cryUi.resolveIconDataUrlAsync === 'function') {
      cryUi.resolveIconDataUrlAsync(iconName).then((url) => {
        if (url) iconBox.style.backgroundImage = `url("${url}")`;
      }).catch(() => {});
    }

    const txtCol = document.createElement('div');
    txtCol.style.cssText = 'display:flex;flex-direction:column;align-items:flex-start;line-height:1.15;font-size:11px;font-weight:700;text-shadow:0 1px 2px #000;';
    const nmEl = document.createElement('span');
    nmEl.textContent = lbl.slice(0, 20);
    const remEl = document.createElement('span');
    remEl.dataset.chainRemText = '1';
    remEl.textContent = `${(dur / 1000).toFixed(1)}s`;
    remEl.style.cssText = 'font-size:9.5px;color:#ffd978;font-weight:600;';
    txtCol.appendChild(nmEl);
    txtCol.appendChild(remEl);

    const timerTrack = document.createElement('div');
    timerTrack.style.cssText = 'position:absolute;left:0;right:0;bottom:0;height:3px;background:rgba(0,0,0,0.55);';
    const timerFill = document.createElement('div');
    timerFill.dataset.chainTimerFill = '1';
    timerFill.style.cssText = 'height:100%;width:100%;background:linear-gradient(90deg,#f5b942,#fff099);';
    timerTrack.appendChild(timerFill);

    btn.appendChild(iconBox);
    btn.appendChild(txtCol);
    btn.appendChild(timerTrack);
    btn.addEventListener('click', () => cryUi.triggerChainProc(idx));
    box.appendChild(btn);
    cryUi.xmlUi?.triggerUiEffect?.('chainReady', btn);
  });
  return true;
}

export function tickChainSkillCountdown(cryUi, nowMs) {
  const box = cryUi?._combatHud?.chainPopup;
  if (!box || !cryUi?._activeChainProcs?.length || !cryUi._chainProcExpiresAt) return;
  const remMs = Math.max(0, cryUi._chainProcExpiresAt - nowMs);
  const totalMs = Math.max(1000, Number(cryUi._chainProcDurationMs) || 5000);
  const pct = Math.max(0, Math.min(100, (remMs / totalMs) * 100));
  const remStr = `${(remMs / 1000).toFixed(1)}s`;
  box.querySelectorAll?.('[data-chain-timer-fill]')?.forEach?.((el) => { el.style.width = `${pct.toFixed(1)}%`; });
  box.querySelectorAll?.('[data-chain-rem-text]')?.forEach?.((el) => { el.textContent = remStr; });
}
