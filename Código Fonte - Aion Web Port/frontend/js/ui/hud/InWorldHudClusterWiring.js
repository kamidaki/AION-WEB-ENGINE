// frontend/js/ui/hud/InWorldHudClusterWiring.js
// Native Aion Classic 5.0 HUD cluster wiring (Basic Status, Radar + Circular Fly Gauge + Day/Night Sun/Moon,
// Target Info conditional markers, and Native chat_input_dialog.xml docking).

import { resolveEffectivePtLang } from '../dialogs/DefaultOptionsHelper.js';

export function wireNativeBasicStatusCluster(renderer, basicRes, { ch = {}, stats = null } = {}) {
  const basicW = basicRes?.widgets || new Map();
  const hudPortraitHost = basicW.get('portrait') || null;
  let hudPortraitCanvas = null;
  if (hudPortraitHost && typeof document !== 'undefined') {
    hudPortraitHost.style.borderRadius = '50%';
    hudPortraitHost.style.overflow = 'hidden';
    hudPortraitHost.style.background = 'radial-gradient(circle at 50% 42%, #243448 0%, #111a26 68%, #090e15 100%)';
    hudPortraitCanvas = document.createElement('canvas');
    hudPortraitCanvas.className = 'cry-pak-3dview-canvas';
    hudPortraitCanvas.style.borderRadius = '50%';
    hudPortraitCanvas.width = 84;
    hudPortraitCanvas.height = 84;
    hudPortraitHost.appendChild(hudPortraitCanvas);
    renderer.scene?.captureCharacterPortraitTo2D?.(hudPortraitCanvas);
  }

  // Hide combat boost_marker (v3_combat_marker blue arrow) when out of combat so the ornate gold diamond shines cleanly
  const boostMarkerEl = basicW.get('boost_marker') || null;
  if (boostMarkerEl) {
    const inCombat = Boolean(renderer.scene?.inCombat || renderer.protocol?.inCombat);
    boostMarkerEl.style.display = inCombat ? '' : 'none';
  }

  for (const dpKey of ['dp_gauge_1', 'dp_gauge_2', 'dp_gauge_3']) {
    const dpEl = basicW.get(dpKey);
    if (dpEl) renderer.setGaugeValue?.(dpEl, 0, null);
  }

  const lvlEl = basicW.get('level') || null;
  if (lvlEl) {
    const txtNode = lvlEl.querySelector?.('.cry-ui-widget-text');
    const lvStr = String(stats?.level || ch.level || 1);
    const uiFont = renderer.getUiFontStack?.() || '"AionUiSans", "Segoe UI", sans-serif';
    if (txtNode) {
      txtNode.textContent = lvStr;
      txtNode.style.justifyContent = 'center';
      txtNode.style.color = '#f6e7b8';
      txtNode.style.fontWeight = '700';
      txtNode.style.fontFamily = uiFont;
    } else {
      lvlEl.textContent = lvStr;
      lvlEl.style.display = 'flex';
      lvlEl.style.alignItems = 'center';
      lvlEl.style.justifyContent = 'center';
      lvlEl.style.color = '#f6e7b8';
      lvlEl.style.fontWeight = '700';
      lvlEl.style.fontFamily = uiFont;
    }
  }

  return { lvlEl, hudPortraitCanvas, boostMarkerEl };
}

export function wireNativeRadarCluster(renderer, hud, radarRes, { worldId = 0, zoneName = '' } = {}) {
  const rw = radarRes?.widgets || new Map();

  // Authentic Classic 5.0 layer stacking inside radar_dialog.xml:
  // 1: radar_bg (v3_hud_radar 326x331 ornate brass bezel)
  // 2: radarcontainer (45,43,238,238 circular minimap canvas clipped cleanly)
  // 3: fly_gauge_bg (39,37,250,250 translucent ring track)
  // 4: radar_wnd (45,43,238,238 single thin gold ring + single 'N' shield)
  // 5: fly_gauge01 (39,37,250,250 green/amber/red circular conic flight ring)
  // 7: btn_zoom / btn_scale / fly_btn
  // 8: subzone_name strip (bgimage, time_notice sun/moon, subzone_text, time_text)
  const radarBgEl = rw.get('radar_bg') || null;
  if (radarBgEl) {
    radarBgEl.style.zIndex = '1';
    radarBgEl.style.pointerEvents = 'none';
  }

  const radarContainerEl = rw.get('radarcontainer') || null;
  if (radarContainerEl) {
    radarContainerEl.style.zIndex = '2';
    radarContainerEl.style.borderRadius = '50%';
    radarContainerEl.style.overflow = 'hidden';
    radarContainerEl.style.pointerEvents = 'none';
  }

  // Hide static sight/cover/line masks (MapRadarWidget paints live yaw-rotated camera vision cone directly onto canvas)
  for (const maskKey of ['radar_sight', 'radar_cover', 'radar_line_left', 'radar_line_right']) {
    const mEl = rw.get(maskKey);
    if (mEl) mEl.style.display = 'none';
  }

  const radarWndEl = rw.get('radar_wnd') || null;
  if (radarWndEl) {
    radarWndEl.style.zIndex = '4';
    radarWndEl.style.pointerEvents = 'none';
  }

  const flyGaugeBgEl = rw.get('fly_gauge_bg') || null;
  if (flyGaugeBgEl) {
    flyGaugeBgEl.style.zIndex = '3';
    flyGaugeBgEl.style.pointerEvents = 'none';
  }

  const flyGaugeEl = rw.get('fly_gauge01') || null;
  if (flyGaugeEl) {
    flyGaugeEl.style.zIndex = '5';
    flyGaugeEl.style.pointerEvents = 'none';
    flyGaugeEl.dataset.gaugeAlign = 'circle';
    renderer.setWidgetSkinState?.(flyGaugeEl, 'fly_time', {
      tintCss: '#56d136',
      fallbackSkin: 'v3_fly_gauge_fly_time01'
    });
  }

  const flyGauge2El = rw.get('fly_gauge02') || null;
  if (flyGauge2El) {
    flyGauge2El.style.zIndex = '5';
    flyGauge2El.style.pointerEvents = 'none';
    flyGauge2El.style.display = 'none';
    renderer.setGaugeValue?.(flyGauge2El, 0, null);
  }

  const radarArrowEl = rw.get('radar_arrow') || null;
  if (radarArrowEl) {
    radarArrowEl.style.zIndex = '5';
    radarArrowEl.style.pointerEvents = 'none';
    // Hidden by default until an active quest waypoint angle is explicitly assigned
    radarArrowEl.style.display = 'none';
  }

  for (const topBtn of ['btn_zoom', 'btn_scale', 'fly_btn']) {
    const b = rw.get(topBtn);
    if (b) {
      b.style.zIndex = '7';
      b.style.pointerEvents = 'auto';
    }
  }

  for (const subKey of ['bgimage', 'time_notice', 'subzone_text', 'time_text']) {
    const el = rw.get(subKey);
    if (el) el.style.zIndex = '8';
  }

  // Mount live minimap canvas strictly inside radarcontainer (below radar_wnd N-ring!)
  const radarCanvasHost = radarContainerEl || radarWndEl || radarBgEl || rw.get('radar') || null;
  let radarHostEl = radarCanvasHost || radarRes?.wrap || null;
  if (!radarHostEl && typeof document !== 'undefined') {
    const fallbackRadar = document.createElement('div');
    fallbackRadar.className = 'cry-ui-radar-host';
    fallbackRadar.style.position = 'fixed';
    fallbackRadar.style.top = '14px';
    fallbackRadar.style.right = '14px';
    fallbackRadar.style.width = '132px';
    fallbackRadar.style.height = '132px';
    hud.appendChild(fallbackRadar);
    radarHostEl = fallbackRadar;
  }
  if (radarHostEl && typeof document !== 'undefined') {
    const radar = renderer._getMapRadar();
    radar.setSkinRenderer?.(renderer);
    radar.currentWorldId = Number(worldId) || 0;
    radar.currentZoneName = zoneName || '';
    radar.attachToRadarContainer(radarRes?.wrap || radarHostEl, radarCanvasHost || radarHostEl);
    if (worldId > 0) {
      Promise.resolve(renderer.wasm?.resolveWorldLevelName?.(worldId))
        .then((lvl) => radar.ensureZoneMapLoadedAsync(worldId, lvl || ''))
        .catch(() => {});
    }
  }

  const uiFont = renderer.getUiFontStack?.() || '"AionUiSans", "Segoe UI", sans-serif';
  const subzoneEl = rw.get('subzone_text') || null;
  if (subzoneEl) {
    subzoneEl.style.overflow = 'hidden';
    subzoneEl.style.boxSizing = 'border-box';
    const tEl = subzoneEl.querySelector?.('.cry-ui-widget-text');
    if (tEl) {
      tEl.textContent = zoneName;
      tEl.style.display = 'block';
      tEl.style.textAlign = 'left';
      tEl.style.whiteSpace = 'nowrap';
      tEl.style.overflow = 'hidden';
      tEl.style.textOverflow = 'ellipsis';
      tEl.style.width = '100%';
      tEl.style.fontSize = '11.5px';
      tEl.style.fontFamily = uiFont;
    } else {
      subzoneEl.textContent = zoneName;
      subzoneEl.style.display = 'flex';
      subzoneEl.style.alignItems = 'center';
      subzoneEl.style.whiteSpace = 'nowrap';
      subzoneEl.style.textOverflow = 'ellipsis';
      subzoneEl.style.color = '#f3eedc';
      subzoneEl.style.fontSize = '11.5px';
      subzoneEl.style.fontFamily = uiFont;
    }
  }

  const timeTextEl = rw.get('time_text') || null;
  if (timeTextEl) {
    timeTextEl.style.display = 'flex';
    timeTextEl.style.alignItems = 'center';
    timeTextEl.style.justifyContent = 'flex-end';
    timeTextEl.style.paddingRight = '2px';
    timeTextEl.style.whiteSpace = 'nowrap';
    timeTextEl.style.fontSize = '11px';
    timeTextEl.style.fontFamily = uiFont;
  }

  const timeNoticeEl = rw.get('time_notice') || null;
  const timeSlotEl = rw.get('time_slot') || null;

  return {
    timeNoticeEl,
    timeSlotEl,
    radarArrowEl,
    flyGaugeEl,
    flyGauge2El,
    flyBtnEl: rw.get('fly_btn') || null,
    subzoneEl,
    timeTextEl
  };
}

export function wireNativeTargetCluster(renderer, targetRes) {
  const tw = targetRes?.widgets || new Map();
  if (targetRes?.wrap) {
    targetRes.wrap.id = 'cry-ui-target-dialog';
    targetRes.wrap.style.display = 'none';
  }
  const readContainer = (key, visibleDefault) => {
    const root = tw.get(key) || targetRes?.wrap?.querySelector?.(`[data-xml-widget="${key}"]`) || null;
    if (!root) return null;
    root.style.display = visibleDefault ? '' : 'none';
    const q = (nm) => root.querySelector?.(`[data-xml-widget="${nm}"]`) || null;
    const execEl = q('execution_mark');
    const boostEl = q('boost_marker');
    const timerEl = q('timer');
    if (execEl) execEl.style.display = 'none';
    if (boostEl) boostEl.style.display = 'none';
    if (timerEl) timerEl.style.display = 'none';
    return {
      root,
      emblemEl: q('emblem'),
      nameEl: q('name'),
      levelEl: q('level'),
      hpGaugeEl: q('hp_gauge'),
      boostMarkerEl: boostEl,
      execMarkEl: execEl,
      timerEl
    };
  };
  const containers = {
    normal: readContainer('container1', true),
    elite: readContainer('container2', false),
    hero: readContainer('container3', false),
    legend: readContainer('container4', false)
  };
  const c1 = containers.normal;
  const targetHeightEl = tw.get('target_height') || null;
  if (targetHeightEl) {
    renderer.setWidgetSkinState?.(targetHeightEl, '0', {
      mainState: '0',
      fallbackSkin: 'v4_target_same'
    });
  }
  return {
    targetWrap: targetRes?.wrap || null,
    targetNameEl: c1?.nameEl || tw.get('name') || null,
    targetLvlEl: c1?.levelEl || tw.get('level') || null,
    targetHpGaugeEl: c1?.hpGaugeEl || tw.get('hp_gauge') || null,
    targetEmblemEl: c1?.emblemEl || tw.get('emblem') || null,
    targetDistEl: tw.get('target_dist') || null,
    targetHeightEl,
    targetBoostMarkerEl: c1?.boostMarkerEl || tw.get('boost_marker') || null,
    targetExecMarkEl: c1?.execMarkEl || tw.get('execution_mark') || null,
    containers
  };
}

export function wireNativeChatCluster(renderer, chatRes, chatInputRes, { getActiveChannel, setActiveChannel } = {}) {
  const isPtLang = resolveEffectivePtLang(renderer);
  const uiFont = renderer.getUiFontStack?.() || '"AionUiSans", "Segoe UI", sans-serif';
  const cw = chatRes?.widgets || new Map();

  const chatTab0 = cw.get('ch_tab_0');
  const chatTab1 = cw.get('ch_tab_1');
  if (chatTab0) {
    const allStr = renderer._cleanDisplayText(renderer.tr('STR_CHAT_DIALOG__CHAT_TABFRAME_CH_TAB_0'));
    chatTab0.textContent = (allStr && !/^STR_/i.test(allStr)) ? allStr : (isPtLang ? 'Todos' : 'All');
    chatTab0.style.width = '54px';
  }
  if (chatTab1) {
    const combatRaw = renderer._cleanDisplayText(renderer.tr('STR_CHAT_GROUP_COMBAT'));
    const combatLbl = (combatRaw && !/^STR_/i.test(combatRaw)) ? combatRaw : (isPtLang ? 'Combate' : 'Combat');
    chatTab1.textContent = combatLbl;
    const tab0Left = parseFloat(chatTab0?.style?.left || '52') || 52;
    chatTab1.style.left = `${Math.round(tab0Left + 56)}px`;
    chatTab1.style.width = '68px';
  }

  // Keep move_trigger handle subtly visible at top-left (Aion0006.jpg parity)
  const moveTrig = cw.get('move_trigger');
  if (moveTrig) {
    moveTrig.classList?.add?.('cry-ui-chat-move-trigger');
  }

  let chatLog = null;
  let chatInput = null;
  const chatInputDialogEl = chatInputRes?.wrap || null;

  if (chatRes?.wrap && typeof document !== 'undefined') {
    const tabPageEl = cw.get('ch_tabpage_0') || chatRes.wrap;
    const chatHost = document.createElement('div');
    chatHost.className = 'cry-ui-chat-host';
    chatHost.style.position = 'absolute';
    const origTop = parseFloat(tabPageEl.style?.top) || 28;
    const origH = parseFloat(tabPageEl.style?.height) || 126;
    const desiredH = Math.max(origH, 146);
    if (desiredH > origH) {
      const growH = desiredH - origH;
      const curNativeH = parseFloat(chatRes.wrap.dataset?.nativeH) || parseFloat(chatRes.wrap.style?.height) || 154;
      chatRes.wrap.dataset.nativeH = String(Math.round(curNativeH + growH));
      chatRes.wrap.style.height = `${Math.round(curNativeH + growH)}px`;
      if (tabPageEl !== chatRes.wrap) tabPageEl.style.height = `${Math.round(desiredH)}px`;
    }
    chatHost.style.left = tabPageEl.style?.left || '2px';
    chatHost.style.top = `${Math.round(origTop)}px`;
    chatHost.style.width = `${Math.max(parseFloat(tabPageEl.style?.width) || 388, 388)}px`;
    chatHost.style.height = `${Math.round(desiredH)}px`;
    chatHost.style.pointerEvents = 'auto';

    const logHost = document.createElement('div');
    logHost.id = 'cry-ui-chat-log';
    logHost.className = 'cry-ui-chat-log cry-ui-xml-chat-log';
    logHost.style.fontFamily = uiFont;
    if (chatInputDialogEl) {
      logHost.style.bottom = '4px';
    }
    chatHost.appendChild(logHost);
    chatLog = logHost;

    // Prefer authentic native ui/game/chat_input_dialog.xml editbox; fall back only in headless mocks
    const xmlInput = chatInputRes?.widgets?.get('chat_input') || null;
    if (xmlInput && chatInputDialogEl) {
      xmlInput.id = 'cry-ui-chat-input';
      xmlInput.classList.add('cry-ui-native-chat-input');
      xmlInput.placeholder = isPtLang ? 'Digite uma mensagem...' : 'Enter chat message...';
      xmlInput.style.fontFamily = uiFont;
      chatInput = xmlInput;
      chatInputDialogEl.classList.add('cry-ui-chat-input-dialog');

      const channels = isPtLang
        ? ['[Geral]', '[Grupo]', '[Legiao]', '[Grito]']
        : ['[Say]', '[Group]', '[Legion]', '[Shout]'];
      const promptEl = chatInputRes.widgets.get('prompt');
      const syncPrompt = () => {
        const chIdx = Number(getActiveChannel?.() || 0) % channels.length;
        const label = channels[chIdx];
        if (promptEl) {
          const inner = promptEl.querySelector?.('.cry-ui-widget-text') || promptEl;
          inner.textContent = label;
          inner.style.color = '#f2e09d';
          inner.style.fontSize = '11px';
          inner.style.fontFamily = uiFont;
        }
        // Offset input start cleanly after prompt prefix without overflowing frame width
        xmlInput.style.boxSizing = 'border-box';
        xmlInput.style.paddingLeft = '56px';
        xmlInput.style.paddingRight = '8px';
      };
      syncPrompt();

      const whisperBtn = chatInputRes.widgets.get('chat_whisper');
      if (whisperBtn) {
        whisperBtn.title = isPtLang ? 'Alternar canal de chat' : 'Switch chat channel';
        whisperBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          const next = ((Number(getActiveChannel?.() || 0) + 1) % channels.length);
          setActiveChannel?.(next);
          syncPrompt();
          xmlInput.focus();
        });
      }
      const imeBtn = chatInputRes.widgets.get('chat_ime');
      if (imeBtn) {
        imeBtn.title = isPtLang ? 'Idioma: PT-BR' : 'Language: EN';
      }
      const emoBtn = chatInputRes.widgets.get('chat_emotion');
      if (emoBtn) {
        emoBtn.title = isPtLang ? 'Expressões (/wave)' : 'Emotes (/wave)';
        emoBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          xmlInput.value = xmlInput.value ? `${xmlInput.value} /wave` : '/wave';
          xmlInput.focus();
        });
      }
    } else {
      const fallbackInput = document.createElement('input');
      fallbackInput.id = 'cry-ui-chat-input';
      fallbackInput.type = 'text';
      fallbackInput.className = 'cry-ui-chat-input';
      fallbackInput.placeholder = renderer.tr('STR_CHAT_DIALOG__CHAT_TABFRAME_CH_TAB_0') || 'Chat';
      fallbackInput.style.fontFamily = uiFont;
      chatHost.appendChild(fallbackInput);
      chatInput = fallbackInput;
    }

    const setTyping = (active) => {
      chatRes.wrap?.classList?.toggle?.('chat-typing', active);
      chatInputDialogEl?.classList?.toggle?.('chat-typing', active);
    };
    chatInput.addEventListener('focus', () => setTyping(true));
    chatInput.addEventListener('blur', () => setTyping(false));
    chatInput.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        chatInput.blur();
        renderer.scene?.canvas?.focus?.();
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        const msg = chatInput.value.trim();
        if (msg) {
          if (/^\/(invite|convidar)\s+(.+)$/i.test(msg)) {
            const nm = msg.replace(/^\/(invite|convidar)\s+/i, '').trim();
            renderer.protocol?.sendInviteToGroup?.(nm, 0);
          } else if (/^\/(alliance|alianca)\s+(.+)$/i.test(msg)) {
            const nm = msg.replace(/^\/(alliance|alianca)\s+/i, '').trim();
            renderer.protocol?.sendInviteToGroup?.(nm, 12);
          } else if (/^\/(friend|amigo)\s+(.+)$/i.test(msg)) {
            const nm = msg.replace(/^\/(friend|amigo)\s+/i, '').trim();
            renderer.protocol?.sendFriendAdd?.(nm, '');
          } else if (/^\/(channel|trade|lfg)\s+(.+)$/i.test(msg) && renderer.protocol?.chatChannels?.size > 0) {
            const body = msg.replace(/^\/(channel|trade|lfg)\s+/i, '').trim();
            const firstChan = renderer.protocol.chatChannels.keys().next().value;
            renderer.protocol.sendChannelChatMessage?.(firstChan, body);
          } else {
            renderer.protocol?.sendChat?.(msg, Number(getActiveChannel?.() || 0));
            const myName = renderer.protocol?.selectedChar?.name || 'Daeva';
            if (renderer._pendingLocalChatEcho?.timer) clearTimeout(renderer._pendingLocalChatEcho.timer);
            renderer._pendingLocalChatEcho = {
              msg,
              timer: setTimeout(() => {
                if (renderer._pendingLocalChatEcho?.msg === msg) {
                  renderer._pendingLocalChatEcho = null;
                  renderer.appendChatMessage?.({ senderName: myName, message: msg, kind: 'say' });
                }
              }, 380)
            };
          }
          chatInput.value = '';
        }
        chatInput.blur();
        renderer.scene?.canvas?.focus?.();
      }
    });

    chatRes.wrap.appendChild(chatHost);
    renderer._chatInputEl = chatInput;
    renderer._chatWrapEl = chatRes.wrap;
    renderer._chatInputDialogEl = chatInputDialogEl;
  }

  return {
    chatLog,
    chatWrap: chatRes?.wrap || null,
    chatInput,
    chatInputDialogEl
  };
}
