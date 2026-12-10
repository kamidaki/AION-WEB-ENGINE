// public/js/ui/DialogHtmlEngine.js
// Clean-room replacement for ScriptDLL64.dll:
// Decodes AION 0x81 encrypted dialog/quest HTML from PAK VFS via CryEngine WASM,
// resolves game macros ([%username], [%dic:...], [%quest_summary:...]),
// and maps <Act href="HACTION_..."> / <a> selections to CM_DIALOG_SELECT IDs.

export const DIALOG_ACTIONS = Object.freeze({
  USE_OBJECT: -1,
  NULL: 1,
  BUY: 2,
  SELL: 3,
  OPEN_STIGMA_WINDOW: 4,
  CREATE_LEGION: 5,
  DISPERSE_LEGION: 6,
  RECREATE_LEGION: 7,
  SELECTED_QUEST_REWARD1: 8,
  SELECTED_QUEST_REWARD2: 9,
  SELECTED_QUEST_REWARD3: 10,
  SELECTED_QUEST_REWARD4: 11,
  SELECTED_QUEST_REWARD5: 12,
  SELECTED_QUEST_REWARD6: 13,
  SELECTED_QUEST_REWARD7: 14,
  SELECTED_QUEST_REWARD8: 15,
  SELECTED_QUEST_REWARD9: 16,
  SELECTED_QUEST_REWARD10: 17,
  SELECTED_QUEST_REWARD11: 18,
  SELECTED_QUEST_REWARD12: 19,
  SELECTED_QUEST_REWARD13: 20,
  SELECTED_QUEST_REWARD14: 21,
  SELECTED_QUEST_REWARD15: 22,
  SELECTED_QUEST_NOREWARD: 23,
  RESURRECT_PET: 24,
  RETRIEVE_CHAR_WAREHOUSE: 25,
  DEPOSIT_CHAR_WAREHOUSE: 26,
  RETRIEVE_ACCOUNT_WAREHOUSE: 27,
  DEPOSIT_ACCOUNT_WAREHOUSE: 28,
  QUEST_ACCEPT: 29,
  QUEST_REFUSE: 30,
  QUEST_SELECT: 31,
  OPEN_QUEST_WINDOW: 32,
  OPEN_VENDOR: 33,
  RESURRECT_BIND: 34,
  RECOVERY: 35,
  RECOVERY_WITH_HEAL: 128,
  ENTER_PVP: 36,
  LEAVE_PVP: 37,
  OPEN_POSTBOX: 38,
  CHECK_USER_HAS_QUEST_ITEM: 39,
  DIC: 40,
  GIVE_ITEM_PROC: 41,
  REMOVE_ITEM_OPTION: 42,
  CHANGE_ITEM_SKIN: 43,
  AIRLINE_SERVICE: 44,
  GATHER_SKILL_LEVELUP: 45,
  COMBINE_SKILL_LEVELUP: 46,
  EXTEND_INVENTORY: 47,
  EXTEND_CHAR_WAREHOUSE: 48,
  EXTEND_ACCOUNT_WAREHOUSE: 49,
  LEGION_LEVELUP: 50,
  LEGION_CREATE_EMBLEM: 51,
  LEGION_CHANGE_EMBLEM: 52,
  OPEN_LEGION_WAREHOUSE: 53,
  OPEN_PERSONAL_WAREHOUSE: 54,
  BUY_BY_AP: 55,
  CLOSE_LEGION_WAREHOUSE: 56,
  PASS_DOORMAN: 57,
  COMBINE_TASK: 58,
  EXCHANGE_COIN: 59,
  SHOW_CUTSCENE: 60,
  EDIT_CHARACTER_ALL: 61,
  EDIT_CHARACTER_GENDER: 62,
  MATCH_MAKER: 63,
  MAKE_MERCENARY: 64,
  INSTANCE_ENTRY: 65,
  COMPOUND_WEAPON: 66,
  DECOMPOUND_WEAPON: 67,
  FACTION_JOIN: 68,
  FACTION_SEPARATE: 69,
  BUY_AGAIN: 70,
  TRADE_IN: 78,
  AP_SELL: 101,
  TELEPORT_SIMPLE: 104,
  OPEN_INSTANCE_RECRUIT: 105,
  MOVE_ITEM_SKIN: 106,
  TRADE_IN_UPGRADE: 107,
  SELECTED_QUEST_AUTO_REWARD: 108,
  ITEM_UPGRADE: 109,
  OPEN_STIGMA_ENCHANT: 125,
  CUSTOM1: 1000,
  CUSTOM2: 1001,
  QUEST_ACCEPT_1: 1002,
  QUEST_REFUSE_1: 1003,
  QUEST_REFUSE_2: 1004,
  QUEST_REFUSE_3: 1005,
  QUEST_REFUSE_4: 1006,
  ASK_QUEST_ACCEPT: 1007,
  FINISH_DIALOG: 1008,
  SELECT_QUEST_REWARD: 1009,
  SELECT1: 1011,
  SELECT1_1: 1012,
  SELECT1_1_1: 1013,
  SELECT1_1_1_1: 1014,
  SELECT1_1_1_1_1: 1015,
  SELECT1_1_1_1_2: 1016,
  SELECT1_1_1_1_3: 1017,
  SELECT1_1_1_1_4: 1018,
  SELECT1_1_2: 1034,
  SELECT1_2: 1097,
  SET_SUCCEED: 10255,
  TRADE_SELL_LIST: 10256,
  QUEST_ACCEPT_SIMPLE: 20000,
  QUEST_REFUSE_SIMPLE: 20001,
  CHECK_USER_HAS_QUEST_ITEM_SIMPLE: 20002,
  SETPRO_NEXT: 20003,
  CHECK_AP: 20004,
  CHECK_GOLD: 20005
});

const DIALOG_PAGE_ID_HINTS = new Map([
  [10, ['select1', 'select_1', 'initial', 'main', 'quest_select_1']],
  [1011, ['select1_1', 'select_1_1', 'select2']],
  [1012, ['select1_1_1', 'select_1_1_1', 'select3']],
  [1013, ['select1_1_1_1']],
  [1014, ['select1_1_1_1_1']],
  [5, ['select_quest_reward1', 'select_quest_reward', 'quest_reward']],
  [1009, ['select_quest_reward', 'select_quest_reward1', 'quest_reward']],
  [10255, ['select_success', 'select_quest_reward1', 'set_succeed', 'quest_complete']],
  [1002, ['quest_accept_1', 'quest_accept', 'select_quest_accept']],
  [29, ['quest_accept', 'quest_accept_1']],
  [20000, ['quest_accept_simple', 'quest_accept', 'select_1']],
  [1003, ['quest_refuse_1', 'quest_refuse']],
  [30, ['quest_refuse', 'quest_refuse_1']],
  [1008, ['finish_dialog', 'select_1']]
]);

/**
 * Resolves AION href/action token (e.g. "HACTION_QUEST_ACCEPT_1", "HACTION_SETPRO3", "HACTION_BUY;...")
 * into numeric DialogAction ID and optional parameters.
 */
export function parseDialogHref(hrefRaw) {
  const raw = String(hrefRaw || '').trim();
  if (!raw) return { actionId: 1, actionName: 'NULL', params: {} };

  const [head, ...rest] = raw.split(/[;?&]/);
  const params = {};
  for (const part of rest) {
    const eq = part.indexOf('=');
    if (eq > 0) {
      params[part.slice(0, eq).trim().toLowerCase()] = part.slice(eq + 1).trim();
    }
  }

  let token = head.trim();
  if (/^HACTION_/i.test(token)) token = token.slice(8);
  const upper = token.toUpperCase();

  if (/^-?\d+$/.test(upper)) {
    return { actionId: parseInt(upper, 10), actionName: upper, params };
  }
  if (Object.prototype.hasOwnProperty.call(DIALOG_ACTIONS, upper)) {
    return { actionId: DIALOG_ACTIONS[upper], actionName: upper, params };
  }

  const setProMatch = /^SETPRO(\d+)$/.exec(upper);
  if (setProMatch) {
    const n = Math.max(1, Math.min(255, parseInt(setProMatch[1], 10)));
    return { actionId: 10000 + (n - 1), actionName: upper, params };
  }

  const rewardMatch = /^SELECTED_QUEST_REWARD(\d+)$/.exec(upper);
  if (rewardMatch) {
    const n = Math.max(1, Math.min(15, parseInt(rewardMatch[1], 10)));
    return { actionId: 7 + n, actionName: upper, params };
  }

  const autoRewardMatch = /^SELECTED_QUEST_AUTO_REWARD(\d+)$/.exec(upper);
  if (autoRewardMatch) {
    const n = Math.max(1, Math.min(15, parseInt(autoRewardMatch[1], 10)));
    return { actionId: 109 + n, actionName: upper, params };
  }

  return { actionId: 1000, actionName: upper, params };
}

function decodeXmlEntities(text) {
  return String(text || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, '\'')
    .replace(/&amp;/g, '&');
}

function parseXmlAttributes(attrStr) {
  const attrs = {};
  const re = /([a-zA-Z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(attrStr || '')) !== null) {
    attrs[m[1].toLowerCase()] = decodeXmlEntities(m[2] !== undefined ? m[2] : (m[3] || ''));
  }
  return attrs;
}

function stripTagsSafe(htmlFragment) {
  return decodeXmlEntities(
    String(htmlFragment || '')
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<key\b[^>]*map[^>]*\/?>/gi, '[M]')
      .replace(/<key\b[^>]*name\s*=\s*["']([^"']+)["'][^>]*\/?>/gi, '[$1]')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n')
      .replace(/<[^>]+>/g, '')
  ).replace(/\r\n/g, '\n').replace(/\bpress\s{2,}to open the map/gi, 'press [M] to open the map').replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+\n/g, '\n').trim();
}

/**
 * Pure JS parser for AION <HtmlPages><HtmlPage name="...">...</HtmlPage></HtmlPages>.
 * Safe under Node.js (tests) and Browser without evaluating scripts.
 */
export function parseHtmlPagesXml(xmlStr) {
  const pages = new Map();
  const order = [];
  const raw = String(xmlStr || '');
  if (!raw.trim()) return { pages, order };

  const pageRe = /<HtmlPage\b([^>]*)>([\s\S]*?)<\/HtmlPage>/gi;
  let pm;
  while ((pm = pageRe.exec(raw)) !== null) {
    const pageAttrs = parseXmlAttributes(pm[1]);
    const pageBody = pm[2] || '';
    const name = pageAttrs.name || `page_${order.length}`;

    let title = '';
    const titleMatch = /<Title\b[^>]*>([\s\S]*?)<\/Title>/i.exec(pageBody);
    if (titleMatch) title = stripTagsSafe(titleMatch[1]);

    const contentsMatch = /<Contents\b[^>]*>([\s\S]*?)<\/Contents>/i.exec(pageBody)
      || /<Body\b[^>]*>([\s\S]*?)<\/Body>/i.exec(pageBody);
    const contentSource = contentsMatch ? contentsMatch[1] : pageBody;

    const actions = [];
    const extractActs = (src) => {
      const actRe = /<(Act|Select|a)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
      let am;
      while ((am = actRe.exec(src)) !== null) {
        const attrs = parseXmlAttributes(am[2]);
        const href = attrs.href || attrs.action || attrs.on || '';
        const label = stripTagsSafe(am[3]) || href;
        if (!href && !label) continue;
        const parsedHref = parseDialogHref(href || label);
        const rewardIdx = Number.isFinite(Number(attrs.rewardindex))
          ? Number(attrs.rewardindex)
          : (parsedHref.actionId >= 8 && parsedHref.actionId <= 22 ? parsedHref.actionId - 8 : 0);
        actions.push({
          tag: am[1].toLowerCase(),
          label,
          href,
          actionId: parsedHref.actionId,
          actionName: parsedHref.actionName,
          params: parsedHref.params,
          rewardIndex: rewardIdx,
          isQuestFinish: parsedHref.actionId === 10255 || (parsedHref.actionId >= 8 && parsedHref.actionId <= 23)
        });
      }
    };

    const selectsMatch = /<Selects\b[^>]*>([\s\S]*?)<\/Selects>/i.exec(pageBody);
    if (selectsMatch) extractActs(selectsMatch[1]);
    if (actions.length === 0) extractActs(pageBody);

    // Strip explicit Selects section from narrative body so actions aren't duplicated as plain text
    const bodyWithoutSelects = contentSource
      .replace(/<Selects\b[\s\S]*?<\/Selects>/gi, '')
      .replace(/<(Act|Select)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
    const bodyText = stripTagsSafe(bodyWithoutSelects);

    const pageObj = {
      name,
      lowerName: name.toLowerCase(),
      attrs: pageAttrs,
      title,
      bodyText,
      actions
    };
    pages.set(pageObj.lowerName, pageObj);
    order.push(pageObj);
  }

  return { pages, order };
}

export class DialogHtmlEngine {
  constructor(wasmClient, options = {}) {
    this.wasm = wasmClient || null;
    this.tr = typeof options.tr === 'function' ? options.tr : ((k) => k);
    this._docCache = new Map();
    this._htmlEntryCache = null;
  }

  clearCache() {
    this._docCache.clear();
    this._htmlEntryCache = null;
  }

  _findDialogHtmlPath({ questId = 0, npcName = '' } = {}) {
    if (!this.wasm || typeof this.wasm.listEntries !== 'function') return null;
    if (!this._htmlEntryCache) {
      this._htmlEntryCache = (this.wasm.listEntries('.html') || [])
        .map((p) => String(p || '').replace(/\\/g, '/'));
    }
    const entries = this._htmlEntryCache;
    if (entries.length === 0) return null;

    if (questId > 0) {
      const qTarget = `quest_q${Number(questId)}.html`;
      const qAlt = `q${Number(questId)}.html`;
      const exact = entries.find((e) => {
        const lower = e.toLowerCase();
        return lower.endsWith(`/${qTarget}`) || lower === qTarget || lower.endsWith(`/${qAlt}`);
      });
      if (exact) return exact;
    }

    const cleanNpc = String(npcName || '').trim().toLowerCase();
    if (cleanNpc) {
      const cands = [
        `${cleanNpc}.html`,
        `npc_${cleanNpc}.html`,
        `${cleanNpc}_dialog.html`
      ];
      const match = entries.find((e) => {
        const lower = e.toLowerCase();
        return cands.some((c) => lower.endsWith(`/${c}`) || lower === c);
      });
      if (match) return match;
    }

    return null;
  }

  async loadDialogDocumentAsync({ questId = 0, templateId = 0, npcName = '' } = {}) {
    const npc = (!npcName && templateId > 0 && this.wasm?.lookupNpcById)
      ? this.wasm.lookupNpcById(templateId)
      : null;
    const resolvedNpcName = npcName || npc?.name || '';
    const cacheKey = `${Number(questId) || 0}:${resolvedNpcName.toLowerCase()}`;
    if (this._docCache.has(cacheKey)) {
      return this._docCache.get(cacheKey);
    }

    let vpath = this._findDialogHtmlPath({ questId, npcName: resolvedNpcName });
    if (!vpath && this.wasm?.locateAndMountMissingPaks) {
      const candidates = [];
      if (questId > 0) candidates.push(`dialogs/quest_q${Number(questId)}.html`);
      if (resolvedNpcName) candidates.push(`dialogs/${resolvedNpcName.toLowerCase()}.html`);
      if (candidates.length > 0) {
        try {
          await this.wasm.locateAndMountMissingPaks(candidates);
          this._htmlEntryCache = null;
          vpath = this._findDialogHtmlPath({ questId, npcName: resolvedNpcName });
        } catch {}
      }
    }

    let doc = { found: false, path: vpath || '', pages: new Map(), order: [] };
    if (vpath && this.wasm?.decodeDialogHtmlFromPakAsync) {
      try {
        const res = await this.wasm.decodeDialogHtmlFromPakAsync(vpath);
        if (res?.ok && res.html) {
          const parsed = parseHtmlPagesXml(res.html);
          doc = { found: parsed.order.length > 0, path: vpath, pages: parsed.pages, order: parsed.order };
        }
      } catch {}
    }

    if (doc.found) {
      this._docCache.set(cacheKey, doc);
    }
    return doc;
  }

  selectPageFromDocument(doc, dialogPageId = 10, questId = 0) {
    if (!doc?.order?.length) return null;
    const pid = Number(dialogPageId);
    const directCands = [
      ...(DIALOG_PAGE_ID_HINTS.get(pid) || []),
      `select_${pid}`,
      `select${pid}`,
      `page_${pid}`,
      String(pid)
    ];
    for (const cname of directCands) {
      const hit = doc.pages.get(cname.toLowerCase());
      if (hit) return hit;
    }
    if (questId > 0) {
      const qHit = doc.order.find((p) => p.lowerName.includes('quest') && (p.actions.length > 0 || p.bodyText.length > 0));
      if (qHit) return qHit;
    }
    return doc.pages.get('select_1') || doc.order[0] || null;
  }

  resolveMacros(rawText, context = {}) {
    let text = String(rawText || '');
    if (!text) return '';

    const playerName = String(context.playerName || 'Daeva');
    const playerClass = String(context.playerClass || '');
    const playerRace = String(context.playerRace || '');

    text = text.replace(/\[%username\]/gi, playerName);
    if (playerClass) text = text.replace(/\[%class\]/gi, playerClass);
    if (playerRace) text = text.replace(/\[%race\]/gi, playerRace);

    text = text.replace(/\[%(?:dic|str):([^\]]+)\]/gi, (_m, key) => {
      const cleanKey = String(key || '').trim();
      const wasmStr = this.wasm?.lookupString?.(cleanKey);
      if (wasmStr && wasmStr !== cleanKey) return stripTagsSafe(wasmStr);
      const trStr = this.tr(cleanKey);
      if (trStr && trStr !== cleanKey) return stripTagsSafe(trStr);
      return cleanKey;
    });

    text = text.replace(/\[%quest_summary:(\d+)\]/gi, (_m, qidStr) => {
      const qInfo = this.wasm?.lookupQuestById?.(Number(qidStr));
      if (!qInfo) return `Quest #${qidStr}`;
      const rawDesc = qInfo.desc ? (this.wasm?.lookupString?.(qInfo.desc) || this.tr(qInfo.desc) || qInfo.desc) : '';
      return stripTagsSafe(rawDesc || qInfo.name || `Quest #${qidStr}`);
    });

    // Replace any remaining [%unknown] cleanly without breaking text
    return text.replace(/\[%([a-zA-Z0-9_]+)\]/g, (_m, token) => token);
  }

  /**
   * Builds a clean, XSS-free dialog view model for CryUiRenderer.
   */
  async buildDialogViewModel(dialogEv, context = {}) {
    if (!dialogEv || Number(dialogEv.dialogPageId) === 0) return null;
    const targetObjectId = Number(dialogEv.targetObjectId || 0);
    const dialogPageId = Number(dialogEv.dialogPageId || 10);
    const questId = Number(dialogEv.questId || 0);
    const entity = context.entity || null;
    const npcInfo = entity?.templateId && this.wasm?.lookupNpcById
      ? this.wasm.lookupNpcById(entity.templateId)
      : null;

    const npcTitle = context.npcDisplayName
      || (entity && this.wasm?.resolveNpcDisplayName?.(entity))
      || npcInfo?.desc
      || npcInfo?.name
      || `NPC #${targetObjectId}`;

    const doc = await this.loadDialogDocumentAsync({
      questId,
      templateId: Number(entity?.templateId || 0),
      npcName: npcInfo?.name || ''
    });

    const page = this.selectPageFromDocument(doc, dialogPageId, questId);
    const questMeta = questId > 0 ? this.wasm?.lookupQuestById?.(questId) : null;
    const questTitle = questMeta?.desc
      ? stripTagsSafe(this.wasm?.lookupString?.(questMeta.desc) || questMeta.name || `Quest #${questId}`)
      : (questMeta?.name || (questId > 0 ? `Quest #${questId}` : ''));

    let bodyText = '';
    let actions = [];
    if (page) {
      bodyText = this.resolveMacros(page.bodyText, { ...context, questId, npcName: npcTitle });
      actions = page.actions.map((a) => ({
        label: this.resolveMacros(a.label, { ...context, questId, npcName: npcTitle }),
        href: a.href,
        actionId: a.actionId,
        actionName: a.actionName,
        rewardIndex: a.rewardIndex || 0,
        questId
      }));
    }

    if (!bodyText) {
      if (questId > 0) {
        bodyText = questTitle ? `${questTitle}\n\nDeseja prosseguir com esta missão?` : `Diálogo da missão #${questId}.`;
      } else {
        bodyText = `Saudações, ${context.playerName || 'Daeva'}. Em que posso ajudar?`;
      }
    }

    if (actions.length === 0) {
      if (questId > 0) {
        if (dialogPageId === 5 || dialogPageId === 1009 || dialogPageId === 10255) {
          actions.push({ label: 'Concluir Missão e Receber Recompensa', actionId: DIALOG_ACTIONS.SELECTED_QUEST_REWARD1, rewardIndex: 0, questId });
        } else if (dialogPageId === 29 || dialogPageId === 1002 || dialogPageId === 4) {
          actions.push({ label: 'Aceitar Missão', actionId: DIALOG_ACTIONS.QUEST_ACCEPT_1, rewardIndex: 0, questId });
          actions.push({ label: 'Recusar', actionId: DIALOG_ACTIONS.QUEST_REFUSE_1, rewardIndex: 0, questId });
        } else {
          actions.push({ label: 'Continuar Missão', actionId: DIALOG_ACTIONS.SETPRO1, rewardIndex: 0, questId });
        }
      } else {
        const uiType = String(npcInfo?.uiType || '').toLowerCase();
        if (uiType.includes('shop') || uiType.includes('trade') || uiType.includes('merchant') || uiType.includes('goods')) {
          actions.push({ label: 'Abrir Loja', actionId: DIALOG_ACTIONS.BUY, rewardIndex: 0, questId: 0 });
        }
        if (uiType.includes('warehouse')) {
          actions.push({ label: 'Abrir Armazém', actionId: DIALOG_ACTIONS.OPEN_PERSONAL_WAREHOUSE, rewardIndex: 0, questId: 0 });
        }
        if (uiType.includes('healer') || uiType.includes('bind') || uiType.includes('obelisk')) {
          actions.push({ label: 'Recuperar Experiência (Soul Healing)', actionId: DIALOG_ACTIONS.RECOVERY, rewardIndex: 0, questId: 0 });
        }
        const nearby = context.nearbyQuests instanceof Map ? [...context.nearbyQuests.values()] : [];
        if (nearby.length > 0) {
          actions.push({ label: 'Missões Disponíveis', actionId: DIALOG_ACTIONS.OPEN_QUEST_WINDOW, rewardIndex: 0, questId: 0 });
        }
        actions.push({ label: 'Continuar', actionId: DIALOG_ACTIONS.SELECT1, rewardIndex: 0, questId: 0 });
      }
    }

    return {
      targetObjectId,
      dialogPageId,
      questId,
      npcTitle,
      questTitle,
      pageName: page?.name || `page_${dialogPageId}`,
      htmlPath: doc.path || '',
      bodyText,
      actions
    };
  }
}
