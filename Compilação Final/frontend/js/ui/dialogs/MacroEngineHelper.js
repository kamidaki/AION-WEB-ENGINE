// frontend/js/ui/dialogs/MacroEngineHelper.js
// Native Aion Classic 5.0 <macro> XML codec, cancellable command executor (/skill, /attack, /select,
// /use, /delay, /say, /p, /g, /loot, /sit), and interactive Macro [U] dialog renderer.

const MAX_MACRO_SLOTS = 12;

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function unescapeXml(str) {
  return String(str || '')
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}

export function parseMacroXml(xml, fallbackSlot = 1) {
  const raw = String(xml || '');
  const tag = (name) => {
    const m = raw.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)<\\/${name}>`, 'i'));
    return m ? unescapeXml(m[1]).trim() : '';
  };
  const title = tag('title') || tag('name') || `Macro ${fallbackSlot}`;
  const description = tag('description') || tag('desc') || '';
  const commands = tag('cmd') || tag('command') || tag('commands') || (!raw.includes('<') ? raw.trim() : '');
  return { slot: Number(fallbackSlot) || 1, title, description, commands, xml: raw };
}

export function serializeMacroXml({ title = 'Macro', description = '', commands = '' } = {}) {
  return `<macro><title>${escapeXml(String(title || 'Macro').slice(0, 32))}</title><description>${escapeXml(String(description || '').slice(0, 64))}</description><cmd>${escapeXml(String(commands || '').slice(0, 1200))}</cmd></macro>`;
}

export function cancelActiveMacro(cryUi) {
  if (!cryUi) return false;
  const had = Boolean(cryUi._activeMacroRun?.running);
  if (cryUi._activeMacroRun) {
    cryUi._activeMacroRun.cancelled = true;
    cryUi._activeMacroRun.running = false;
    if (cryUi._activeMacroRun.timer) {
      clearTimeout(cryUi._activeMacroRun.timer);
      cryUi._activeMacroRun.timer = null;
    }
  }
  return had;
}

function findLearnedSkillByQuery(cryUi, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return null;
  const numericId = /^\d+$/.test(q) ? Number(q) : 0;
  for (const row of (cryUi?._quickbars || [])) {
    for (const s of (row || [])) {
      if (!s || s.type !== 'skill') continue;
      if (numericId && Number(s.skillId) === numericId) return s;
      if (String(s.label || '').toLowerCase().includes(q)) return s;
    }
  }
  const learnedList = cryUi?.protocol?.learnedSkills?.values
    ? [...cryUi.protocol.learnedSkills.values()]
    : (cryUi?.protocol?.skillList || []);
  for (const sk of learnedList) {
    const sid = Number(sk?.skillId || 0);
    if (!sid) continue;
    const tpl = cryUi?.wasm?.lookupSkillById?.(sid) || null;
    const rawName = (tpl?.desc && cryUi?.wasm?.lookupString?.(tpl.desc)) || tpl?.name || '';
    const clean = (cryUi?._cleanDisplayText?.(rawName) || rawName).toLowerCase();
    if ((numericId && sid === numericId) || (clean && clean.includes(q)) || String(tpl?.name || '').toLowerCase().includes(q)) {
      return {
        type: 'skill',
        skillId: sid,
        level: Number(sk.level || 1),
        label: clean || tpl?.name || `Skill ${sid}`,
        firstTarget: String(tpl?.firstTarget || ''),
        firstTargetDist: Number(tpl?.firstTargetDist || tpl?.firstTargetValidDistance || 0),
        subType: String(tpl?.subType || ''),
        targetType: /point/i.test(String(tpl?.firstTarget || '')) ? 1 : 0
      };
    }
  }
  return null;
}

function findInventoryItemByQuery(cryUi, query) {
  const q = String(query || '').trim().toLowerCase();
  const inv = cryUi?.protocol?.inventoryItems;
  if (!q || !inv || typeof inv.values !== 'function') return null;
  const numericId = /^\d+$/.test(q) ? Number(q) : 0;
  for (const it of inv.values()) {
    if (!it || Number(it.count || 0) <= 0) continue;
    if (numericId && Number(it.templateId) === numericId) return it;
    const tpl = cryUi?.wasm?.lookupItemById?.(it.templateId) || null;
    const rawNm = (tpl?.desc && cryUi?.wasm?.lookupString?.(tpl.desc)) || tpl?.name || it.name || '';
    const clean = (cryUi?._cleanDisplayText?.(rawNm) || rawNm).toLowerCase();
    if (clean.includes(q) || String(tpl?.name || '').toLowerCase().includes(q)) return it;
  }
  return null;
}

function findWorldEntityByQuery(cryUi, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return null;
  const ents = cryUi?.scene?._lastRemoteEntities || cryUi?.wasm?.getWorldEntities?.()?.entities || [];
  let best = null;
  let bestDistSq = Infinity;
  const px = Number(cryUi?.scene?.charPos?.[0]) || 0;
  const pz = Number(cryUi?.scene?.charPos?.[2]) || 0;
  for (const ent of ents) {
    if (!ent || !ent.objectId) continue;
    const disp = (cryUi?.wasm?.resolveNpcDisplayName?.(ent) || ent.name || '').toLowerCase();
    if (!disp.includes(q)) continue;
    const dx = (Number(ent.x) || 0) - px;
    const dz = -(Number(ent.y) || 0) - pz;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) { bestDistSq = dSq; best = ent; }
  }
  return best;
}

export async function executeMacroScript(cryUi, scriptText, { maxDelaySec = 30 } = {}) {
  if (!cryUi || !scriptText) return { ok: false, executed: 0 };
  cancelActiveMacro(cryUi);
  const run = { running: true, cancelled: false, timer: null };
  cryUi._activeMacroRun = run;
  const lines = String(scriptText).split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 32);
  let executed = 0;

  for (const line of lines) {
    if (run.cancelled) break;
    const m = line.match(/^\/([a-zA-Z0-9_]+)(?:\s+(.*))?$/);
    if (!m) {
      cryUi.protocol?.sendChatMessage?.(line, 0);
      executed++;
      continue;
    }
    const cmd = m[1].toLowerCase();
    const arg = (m[2] || '').trim();
    if (cmd === 'delay' || cmd === 'wait' || cmd === 'esperar') {
      const sec = Math.max(0.05, Math.min(maxDelaySec, Number(arg) || 0.5));
      await new Promise((resolve) => {
        run.timer = setTimeout(() => { run.timer = null; resolve(); }, Math.round(sec * 1000));
      });
      if (run.cancelled) break;
      executed++;
    } else if (cmd === 'skill' || cmd === 'habilidade' || cmd === 'cast') {
      const sk = findLearnedSkillByQuery(cryUi, arg);
      if (sk) {
        const selfId = Number(cryUi.protocol?.selectedChar?.objectId || cryUi.scene?.localPlayerObjectId || 0);
        const tgtId = Number(cryUi.protocol?.selectedTarget?.objectId || cryUi.scene?.selectedTargetObjectId || 0);
        const isSelf = /^me$/i.test(sk.firstTarget || '') || (!tgtId && /heal|buff/i.test(sk.subType || ''));
        cryUi.protocol?.sendCastSpell?.({
          spellId: sk.skillId,
          level: sk.level || 1,
          targetType: sk.targetType || 0,
          targetObjectId: isSelf ? selfId : (tgtId || selfId)
        });
        executed++;
      }
    } else if (cmd === 'attack' || cmd === 'atacar' || cmd === 'attacktarget') {
      cryUi.triggerQuickbarSlot?.(0, 0);
      executed++;
    } else if (cmd === 'select' || cmd === 'target' || cmd === 'selecionar') {
      const ent = findWorldEntityByQuery(cryUi, arg);
      if (ent?.objectId) {
        cryUi.protocol?.sendTargetSelect?.(Number(ent.objectId), false);
        executed++;
      }
    } else if (cmd === 'use' || cmd === 'usar') {
      const item = findInventoryItemByQuery(cryUi, arg);
      if (item?.objectId) {
        cryUi.protocol?.sendUseItem?.(item.objectId, 0, 0, 0);
        executed++;
      }
    } else if (cmd === 'loot' || cmd === 'saquear') {
      cryUi._triggerNearestOrTargetLoot?.();
      executed++;
    } else if (cmd === 'sit' || cmd === 'rest' || cmd === 'descansar') {
      cryUi._toggleRestStance?.();
      executed++;
    } else if (cmd === 'p' || cmd === 'party' || cmd === 'grupo') {
      if (arg) cryUi.protocol?.sendChatMessage?.(arg, 1);
      executed++;
    } else if (cmd === 'g' || cmd === 'legion' || cmd === 'legiao') {
      if (arg) cryUi.protocol?.sendChatMessage?.(arg, 2);
      executed++;
    } else if (cmd === 'y' || cmd === 'shout' || cmd === 'gritar') {
      if (arg) cryUi.protocol?.sendChatMessage?.(arg, 3);
      executed++;
    } else if (cmd === 's' || cmd === 'say' || cmd === 'falar') {
      if (arg) cryUi.protocol?.sendChatMessage?.(arg, 0);
      executed++;
    } else {
      cryUi.protocol?.sendChatMessage?.(line, 0);
      executed++;
    }
  }
  run.running = false;
  return { ok: !run.cancelled, executed, cancelled: run.cancelled };
}

export function assignMacroToFirstFreeQuickbarSlot(cryUi, macro) {
  if (!cryUi || !macro) return false;
  cryUi._initQuickbarsState?.();
  const entry = {
    type: 'macro',
    slot: Number(macro.slot) || 1,
    label: macro.title || `Macro ${macro.slot}`,
    shortLabel: String(macro.title || `M${macro.slot}`).slice(0, 6),
    commands: macro.commands || '',
    iconName: 'icon_action_macro'
  };
  for (let b = 0; b < 3; b++) {
    for (let s = 0; s < 12; s++) {
      if (!cryUi._quickbars?.[b]?.[s]) {
        cryUi._quickbars[b][s] = entry;
        cryUi._refreshQuickbarSlots?.();
        cryUi.saveQuickbarsToServer?.();
        return true;
      }
    }
  }
  return false;
}

export function renderMacroDialogContent(cryUi, rec) {
  const listHost = rec.widgets.get('macro_list') || rec.bodyHost;
  cryUi._clearDialogHost(rec, listHost);
  if (!cryUi.protocol.playerMacros) cryUi.protocol.playerMacros = new Map();
  const macros = [...cryUi.protocol.playerMacros.values()].sort((a, b) => a.slot - b.slot);

  const editor = document.createElement('div');
  editor.className = 'cry-pak-list-stack';
  editor.style.cssText = 'gap:6px;padding:6px;background:rgba(10,16,26,0.72);border:1px solid rgba(154,138,96,0.35);border-radius:3px;margin-bottom:8px;';
  const nextFreeSlot = (() => {
    for (let s = 1; s <= MAX_MACRO_SLOTS; s++) if (!cryUi.protocol.playerMacros.has(s)) return s;
    return 1;
  })();
  const editState = cryUi._macroEditorDraft || { slot: nextFreeSlot, title: '', commands: '' };

  const topRow = document.createElement('div');
  topRow.style.cssText = 'display:flex;gap:6px;';
  const slotSel = document.createElement('select');
  slotSel.style.cssText = 'width:68px;background:#111927;color:#e8dfc5;border:1px solid #594f3a;padding:3px;font-size:11px;';
  for (let s = 1; s <= MAX_MACRO_SLOTS; s++) {
    const opt = document.createElement('option');
    opt.value = String(s);
    opt.textContent = `#${s}`;
    if (s === Number(editState.slot)) opt.selected = true;
    slotSel.appendChild(opt);
  }
  const titleInp = document.createElement('input');
  titleInp.type = 'text';
  titleInp.placeholder = 'Nome da macro...';
  titleInp.value = editState.title || '';
  titleInp.style.cssText = 'flex:1;background:#111927;color:#eef3fa;border:1px solid #594f3a;padding:3px 6px;font-size:11px;';
  topRow.appendChild(slotSel);
  topRow.appendChild(titleInp);

  const cmdArea = document.createElement('textarea');
  cmdArea.rows = 3;
  cmdArea.placeholder = '/select Alvo\n/skill Golpe\n/delay 1.2\n/attack';
  cmdArea.value = editState.commands || '';
  cmdArea.style.cssText = 'width:100%;box-sizing:border-box;background:#0d1420;color:#dce8f5;border:1px solid #594f3a;padding:4px 6px;font-size:11px;resize:vertical;';

  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.className = 'cry-pak-mini-btn cry-ui-mini-btn';
  saveBtn.textContent = 'Salvar Macro';
  saveBtn.addEventListener('click', () => {
    const slot = Math.max(1, Math.min(MAX_MACRO_SLOTS, Number(slotSel.value) || 1));
    const title = titleInp.value.trim() || `Macro ${slot}`;
    const commands = cmdArea.value.trim();
    if (!commands) return;
    const xml = serializeMacroXml({ title, commands });
    cryUi.protocol.playerMacros.set(slot, { slot, title, description: '', commands, xml });
    cryUi.protocol?.sendMacroCreate?.(slot, xml);
    cryUi._macroEditorDraft = null;
    cryUi.toggleMacroWindow?.(true);
  });

  editor.appendChild(topRow);
  editor.appendChild(cmdArea);
  editor.appendChild(saveBtn);
  listHost.appendChild(editor);

  if (macros.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'cry-pak-empty';
    empty.textContent = 'Nenhuma macro registrada. Crie acima e arraste para a barra.';
    listHost.appendChild(empty);
  } else {
    for (const mc of macros) {
      const row = document.createElement('div');
      row.className = 'cry-pak-list-row';
      row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:6px;';
      const lbl = document.createElement('div');
      lbl.className = 'cry-pak-row-title';
      lbl.textContent = `[#${mc.slot}] ${mc.title}`;
      const acts = document.createElement('div');
      acts.style.cssText = 'display:flex;gap:4px;';
      const mkBtn = (text, fn) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'cry-pak-mini-btn cry-ui-mini-btn';
        b.textContent = text;
        b.addEventListener('click', fn);
        return b;
      };
      acts.appendChild(mkBtn('Executar', () => executeMacroScript(cryUi, mc.commands)));
      acts.appendChild(mkBtn('+ Barra', () => assignMacroToFirstFreeQuickbarSlot(cryUi, mc)));
      acts.appendChild(mkBtn('Editar', () => {
        cryUi._macroEditorDraft = { slot: mc.slot, title: mc.title, commands: mc.commands };
        cryUi.toggleMacroWindow?.(true);
      }));
      acts.appendChild(mkBtn('Excluir', () => {
        cryUi.protocol.playerMacros.delete(mc.slot);
        cryUi.protocol?.sendMacroDelete?.(mc.slot);
        cryUi.toggleMacroWindow?.(true);
      }));
      row.appendChild(lbl);
      row.appendChild(acts);
      listHost.appendChild(row);
    }
  }
}
