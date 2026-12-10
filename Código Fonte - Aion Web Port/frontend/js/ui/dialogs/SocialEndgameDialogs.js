// frontend/js/ui/dialogs/SocialEndgameDialogs.js
// Authentic PAK XML windows for Question Prompts, Party, Alliance, Legion, Friends, LFG, Macros, Mail, Broker & Siege.

import { buildXmlDialogWindow } from '../CryPakDialogChrome.js';
import { renderMacroDialogContent } from './MacroEngineHelper.js';

export const socialEndgameDialogMethods = {
  showQuestionModal(q = {}) {
    if (typeof document === 'undefined') return null;
    this.dismissQuestionModal();
    const dlgNode = this._getCachedDialogNode('commonAlertDialog');
    const vw = typeof window !== 'undefined' ? (window.innerWidth || 1280) : 1280;
    const vh = typeof window !== 'undefined' ? (window.innerHeight || 720) : 720;
    const rec = buildXmlDialogWindow(this, {
      id: 'cry-ui-question-modal',
      dialogNode: dlgNode,
      titleText: 'Confirmação',
      fallbackWidth: 380,
      fallbackHeight: 200,
      viewportW: vw,
      viewportH: vh,
      zIndex: 3650,
      onClose: () => {
        this.protocol?.sendQuestionResponse?.(q.code || 0, false, q.senderId || 0);
        this.dismissQuestionModal();
      },
      onButtonClick: (item) => {
        if (item.name === 'cancel') {
          this.protocol?.sendQuestionResponse?.(q.code || 0, false, q.senderId || 0);
          this.dismissQuestionModal();
        }
      }
    });
    const host = rec.widgets.get('msg_head') || rec.bodyHost;
    const msg = document.createElement('div');
    msg.className = 'cry-pak-prose';
    msg.textContent = (q.params || []).filter(Boolean).join(' ') || `Confirmar ação (#${q.code || 0})?`;
    const acts = document.createElement('div');
    acts.className = 'cry-pak-question-actions';
    const yesBtn = document.createElement('button');
    yesBtn.type = 'button';
    yesBtn.className = 'cry-pak-mini-btn cry-ui-mini-btn';
    yesBtn.textContent = 'Aceitar';
    yesBtn.addEventListener('click', () => {
      this.protocol?.sendQuestionResponse?.(q.code || 0, true, q.senderId || 0);
      this.dismissQuestionModal();
    });
    const noBtn = document.createElement('button');
    noBtn.type = 'button';
    noBtn.className = 'cry-pak-mini-btn cry-ui-mini-btn';
    noBtn.textContent = 'Recusar';
    noBtn.addEventListener('click', () => {
      this.protocol?.sendQuestionResponse?.(q.code || 0, false, q.senderId || 0);
      this.dismissQuestionModal();
    });
    acts.appendChild(yesBtn);
    acts.appendChild(noBtn);
    host.appendChild(msg);
    host.appendChild(acts);
    document.body.appendChild(rec.el);
    this._questionModalEl = rec.el;
    return rec.el;
  },

  dismissQuestionModal() {
    if (this._questionModalEl?.parentNode) {
      this._questionModalEl.parentNode.removeChild(this._questionModalEl);
    }
    this._questionModalEl = null;
  },

  // ---------- Party (';' -> ui/game/party_dialog.xml) & Alliance ('L' -> ui/game/force_dialog.xml) ----------
  togglePartyWindow() {
    if (this._partyPanelEl?.parentNode) {
      this._partyPanelEl.parentNode.removeChild(this._partyPanelEl);
      this._partyPanelEl = null;
      return false;
    }
    return Boolean(this.updateGroupPartyPanel({
      info: this.protocol?.groupInfo || { name: 'Grupo' },
      members: this.protocol?.groupMembers || new Map(),
      forceShow: true
    }));
  },

  updateGroupPartyPanel({ info = null, members = null, forceShow = false } = {}) {
    if (typeof document === 'undefined') return null;
    const list = members ? [...members.values()] : [];
    if (!forceShow && !info && list.length === 0) {
      if (this._partyPanelEl?.parentNode) this._partyPanelEl.parentNode.removeChild(this._partyPanelEl);
      this._partyPanelEl = null;
      return null;
    }
    if (this._partyPanelEl?.parentNode) {
      this._partyPanelEl.parentNode.removeChild(this._partyPanelEl);
    }
    const dlgNode = this._getCachedDialogNode('partyDialog');
    const vw = typeof window !== 'undefined' ? (window.innerWidth || 1280) : 1280;
    const vh = typeof window !== 'undefined' ? (window.innerHeight || 720) : 720;
    const rec = buildXmlDialogWindow(this, {
      id: 'cry-ui-party-panel',
      dialogNode: dlgNode,
      titleText: info?.name ? `Grupo: ${info.name}` : `Grupo (${list.length})`,
      fallbackWidth: 226,
      fallbackHeight: 360,
      viewportW: vw,
      viewportH: vh,
      draggable: true,
      zIndex: 3115,
      extraClass: 'cry-pak-party-panel',
      onClose: () => {
        if (this._partyPanelEl?.parentNode) this._partyPanelEl.parentNode.removeChild(this._partyPanelEl);
        this._partyPanelEl = null;
      }
    });
    if (rec.isPakXml) {
      for (let i = 1; i <= 6; i++) {
        const slot = rec.widgets.get(`ctn_member${i}`);
        const m = list[i - 1] || null;
        if (!slot) continue;
        if (!m) {
          slot.style.display = 'none';
          continue;
        }
        slot.style.display = '';
        const nameEl = slot.querySelector?.('[data-xml-widget="title"]') || slot;
        const hpEl = slot.querySelector?.('[data-xml-widget="hp"]');
        const mpEl = slot.querySelector?.('[data-xml-widget="mp"]');
        const lvEl = slot.querySelector?.('[data-xml-widget="level"]');
        if (nameEl) nameEl.textContent = m.name || `#${m.objectId}`;
        if (lvEl) lvEl.textContent = String(m.level || 1);
        if (hpEl) this.setGaugeValue(hpEl, (m.hp || 0) / Math.max(1, m.maxHp || 1), null);
        if (mpEl) this.setGaugeValue(mpEl, (m.mp || 0) / Math.max(1, m.maxMp || 1), null);
      }
      if (list.length === 0 && forceShow) {
        rec.el.style.display = 'block';
        rec.el.style.minHeight = '108px';
        rec.el.style.zIndex = '3350';
        const emptyBox = document.createElement('div');
        emptyBox.className = 'cry-pak-party-empty-card';
        emptyBox.style.cssText = 'position:absolute;left:6px;top:24px;right:6px;padding:12px 10px;background:rgba(12,18,28,0.92);border:1px solid rgba(154,138,96,0.55);border-radius:3px;display:flex;flex-direction:column;gap:8px;align-items:center;text-align:center;color:#dce6f2;font-size:11.5px;z-index:10;pointer-events:auto;';
        const msg = document.createElement('div');
        msg.textContent = 'Você não está em um grupo.';
        const lfgBtn = document.createElement('button');
        lfgBtn.type = 'button';
        lfgBtn.className = 'cry-pak-mini-btn cry-ui-mini-btn';
        lfgBtn.textContent = 'Procurar Grupo';
        lfgBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.toggleLfgWindow?.(true);
        });
        emptyBox.appendChild(msg);
        emptyBox.appendChild(lfgBtn);
        rec.el.appendChild(emptyBox);
      }
    } else {
      for (const m of list.slice(0, 6)) {
        const row = document.createElement('div');
        row.className = 'cry-pak-list-row';
        row.textContent = `${m.name || `#${m.objectId}`} (Nv.${m.level || 1}) — HP ${m.hp || 0}/${m.maxHp || 1}`;
        rec.bodyHost.appendChild(row);
      }
      if (list.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'cry-pak-empty';
        empty.textContent = 'Você não está em um grupo.';
        rec.bodyHost.appendChild(empty);
      }
    }
    if (!rec.el.classList?.contains?.('aion-mob-sheet')) {
      rec.el.style.left = '12px';
      rec.el.style.top = '124px';
    }
    (this._hudWidgets?.hud || document.body).appendChild(rec.el);
    this._partyPanelEl = rec.el;
    return this._partyPanelEl;
  },

  updateAlliancePanel(aln = {}) {
    const members = aln?.members instanceof Map ? aln.members : new Map();
    if (members.size > 0 || aln?.info) {
      if (this._gameplayWindows?.has('cry-ui-alliance-window')) {
        this.renderAllianceWindow();
      }
      return this.updateGroupPartyPanel({ info: { name: `Aliança (${members.size})` }, members });
    }
    return null;
  },

  toggleAllianceWindow() {
    if (this._gameplayWindows?.has('cry-ui-alliance-window')) {
      this.closeGameplayWindow('cry-ui-alliance-window');
      return false;
    }
    return Boolean(this.renderAllianceWindow());
  },

  renderAllianceWindow() {
    const rec = this._createPakDialogWindow(
      'cry-ui-alliance-window',
      'forceDialog',
      'ui/game/force_dialog.xml',
      this._cleanDisplayText(this.tr('STR_FORCE_DIALOG')) || 'Aliança',
      {
        fallbackWidth: 458,
        fallbackHeight: 484,
        onAsyncHydrated: () => this.renderAllianceWindow()
      }
    );
    if (!rec) return null;
    const members = [...(this.protocol?.allianceMembers?.values?.() || [])];
    if (rec.isPakXml) {
      for (let g = 1; g <= 4; g++) {
        const gEl = rec.widgets.get(`group${g}`);
        if (!gEl) continue;
        for (let mIdx = 1; mIdx <= 6; mIdx++) {
          const m = members[(g - 1) * 6 + (mIdx - 1)] || null;
          const mEl = gEl.querySelector?.(`[data-xml-widget="member${mIdx}"]`);
          if (mEl) {
            mEl.textContent = m ? `${m.name || `#${m.objectId}`} (Nv.${m.level || 1})` : '';
          }
        }
      }
    } else if (members.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'cry-pak-empty';
      empty.textContent = 'Você não está em uma Aliança.';
      rec.bodyHost.appendChild(empty);
    } else {
      for (const m of members) {
        const row = document.createElement('div');
        row.className = 'cry-pak-list-row';
        row.textContent = `${m.name || `#${m.objectId}`} (Nv.${m.level || 1})`;
        rec.bodyHost.appendChild(row);
      }
    }
    return rec.el;
  },

  // ---------- Legion ('G' -> ui/game/guild_info_dialog.xml) & Search Legion ('Shift+G' -> ui/game/search_guild_dialog.xml) ----------
  toggleLegionWindow() {
    if (this._gameplayWindows?.has('cry-ui-legion-window')) {
      this.closeGameplayWindow('cry-ui-legion-window');
      return false;
    }
    this.protocol?.sendLegionAction?.(0x08, 0, '', '');
    return Boolean(this.renderLegionWindow());
  },

  renderLegionWindow() {
    const rec = this._createPakDialogWindow(
      'cry-ui-legion-window',
      'guildInfoDialog',
      'ui/game/guild_info_dialog.xml',
      this._cleanDisplayText(this.tr('STR_DLG_GUILD_INFO')) || 'Legião',
      {
        fallbackWidth: 1300,
        fallbackHeight: 648,
        onAsyncHydrated: () => this.renderLegionWindow()
      }
    );
    if (!rec) return null;
    const leg = this.protocol?.legionInfo;
    const members = [...(this.protocol?.legionMembers?.values?.() || [])];

    if (rec.isPakXml) {
      this._setStaticWidgetText(rec.widgets, 'guild_name', leg?.name || 'Sem Legião');
      this._setStaticWidgetText(rec.widgets, 'guild_level', leg ? `Nv.${leg.level}` : '-');
      this._setStaticWidgetText(rec.widgets, 'guild_point', String(leg?.contributionPoints || 0));
      this._setStaticWidgetText(rec.widgets, 'guild_member_count', `${members.length}`);
      this._setStaticWidgetText(rec.widgets, 'guild_notice', leg?.announcement || 'Nenhum aviso da legião.');
    }
    const listHost = rec.widgets.get('member_list') || rec.widgets.get('guild_member_list') || rec.widgets.get('main_page_guild') || rec.bodyHost;
    if (rec.widgets.get('member_list')) listHost.innerHTML = '';
    const listWrap = document.createElement('div');
    listWrap.className = 'cry-pak-list-stack cry-pak-legion-list';
    if (!leg && members.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'cry-pak-empty';
      empty.textContent = 'Você não pertence a nenhuma Legião no momento.';
      listWrap.appendChild(empty);
    } else {
      for (const m of members) {
        const row = document.createElement('div');
        row.className = 'cry-pak-list-row';
        row.textContent = `${m.name} (Nv.${m.level}) — ${m.online ? 'Online' : 'Offline'} | Cargo #${m.rank}`;
        listWrap.appendChild(row);
      }
    }
    listHost.appendChild(listWrap);
    if (rec.footer) rec.footer.textContent = `Membros: ${members.length}`;
    return rec.el;
  },

  toggleSearchLegionWindow(forceOpen = false) {
    if (!forceOpen && this._gameplayWindows?.has('cry-ui-search-legion-window')) {
      this.closeGameplayWindow('cry-ui-search-legion-window');
      return false;
    }
    const rec = this._createPakDialogWindow(
      'cry-ui-search-legion-window',
      'searchGuildDialog',
      'ui/game/search_guild_dialog.xml',
      this._cleanDisplayText(this.tr('STR_SEARCH_GUILD_DIALOG__TITLE')) || 'Buscar Legião',
      { fallbackWidth: 910, fallbackHeight: 498, onAsyncHydrated: () => this.toggleSearchLegionWindow(true) }
    );
    if (!rec) return false;
    const listHost = rec.widgets.get('search_list') || rec.bodyHost;
    this._clearDialogHost(rec, listHost);
    const empty = document.createElement('div');
    empty.className = 'cry-pak-empty';
    empty.textContent = 'Digite o nome da legião para buscar recrutamento.';
    listHost.appendChild(empty);
    return true;
  },

  // ---------- Friends / Community ('V' -> ui/game/who_dialog.xml) & LFG ('Shift+V' -> ui/game/party_match_dialog.xml) ----------
  toggleFriendsWindow() {
    if (this._gameplayWindows?.has('cry-ui-friends-window')) {
      this.closeGameplayWindow('cry-ui-friends-window');
      return false;
    }
    return Boolean(this.renderFriendsWindow());
  },

  renderFriendsWindow() {
    const rec = this._createPakDialogWindow(
      'cry-ui-friends-window',
      'whoDialog',
      'ui/game/who_dialog.xml',
      this._cleanDisplayText(this.tr('STR_WHO_DIALOG')) || 'Lista de Amigos',
      {
        fallbackWidth: 672,
        fallbackHeight: 534,
        onButtonClick: (item) => {
          if (item.name === 'add_buddy') {
            const nm = rec.widgets.get('today_words')?.value?.trim() || '';
            if (nm) this.protocol?.sendFriendAdd?.(nm, '');
          }
        },
        onAsyncHydrated: () => this.renderFriendsWindow()
      }
    );
    if (!rec) return null;

    const listHost = rec.widgets.get('buddy_list') || rec.bodyHost;
    this._clearDialogHost(rec, listHost);
    if (!rec.isPakXml) {
      const addBar = document.createElement('div');
      addBar.className = 'cry-pak-inline-bar';
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.placeholder = 'Nome do jogador...';
      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'cry-pak-mini-btn cry-ui-mini-btn';
      addBtn.textContent = 'Adicionar';
      addBtn.addEventListener('click', () => {
        const nm = inp.value.trim();
        if (nm) this.protocol?.sendFriendAdd?.(nm, '');
      });
      addBar.appendChild(inp);
      addBar.appendChild(addBtn);
      listHost.appendChild(addBar);
    }

    const friends = [...(this.protocol?.friends?.values?.() || [])];
    if (friends.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'cry-pak-empty';
      empty.textContent = 'Nenhum amigo na lista.';
      listHost.appendChild(empty);
    } else {
      for (const f of friends) {
        const row = document.createElement('div');
        row.className = 'cry-pak-list-row';
        const info = document.createElement('div');
        info.className = 'cry-pak-row-title';
        info.textContent = `${f.name} (Nv.${f.level}) — ${f.online ? 'Online' : 'Offline'}${f.note ? ` [${f.note}]` : ''}`;
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'cry-pak-mini-btn cry-ui-mini-btn';
        delBtn.textContent = 'Remover';
        delBtn.addEventListener('click', () => this.protocol?.sendFriendDel?.(f.name));
        row.appendChild(info);
        row.appendChild(delBtn);
        listHost.appendChild(row);
      }
    }
    if (rec.footer) rec.footer.textContent = `Amigos: ${friends.length}`;
    return rec.el;
  },

  toggleLfgWindow(forceOpen = false) {
    if (!forceOpen && this._gameplayWindows?.has('cry-ui-lfg-window')) {
      this.closeGameplayWindow('cry-ui-lfg-window');
      return false;
    }
    const rec = this._createPakDialogWindow(
      'cry-ui-lfg-window',
      'partyMatchDialog',
      'ui/game/party_match_dialog.xml',
      this._cleanDisplayText(this.tr('STR_PARTY_MATCH_DIALOG')) || 'Procurar Grupo',
      { fallbackWidth: 641, fallbackHeight: 450, onAsyncHydrated: () => this.toggleLfgWindow(true) }
    );
    if (!rec) return false;
    const offerHost = rec.widgets.get('offer_list') || rec.bodyHost;
    this._clearDialogHost(rec, offerHost);
    const empty = document.createElement('div');
    empty.className = 'cry-pak-empty';
    empty.textContent = 'Nenhum anúncio de grupo ativo no momento.';
    offerHost.appendChild(empty);
    return true;
  },

  // ---------- Macros ('U' -> ui/game/macro_dialog.xml) ----------
  toggleMacroWindow(forceOpen = false) {
    if (!forceOpen && this._gameplayWindows?.has('cry-ui-macro-window')) {
      this.closeGameplayWindow('cry-ui-macro-window');
      return false;
    }
    const rec = this._createPakDialogWindow(
      'cry-ui-macro-window',
      'macroDialog',
      'ui/game/macro_dialog.xml',
      this._cleanDisplayText(this.tr('STR_MACRO_DIALOG')) || 'Macros',
      { fallbackWidth: 406, fallbackHeight: 538, onAsyncHydrated: () => this.toggleMacroWindow(true) }
    );
    if (!rec) return false;
    renderMacroDialogContent(this, rec);
    return true;
  },

  // ---------- Mail (ui/game/mailbox_dialog.xml) ----------
  toggleMailWindow() {
    if (this._gameplayWindows?.has('cry-ui-mail-window')) {
      this.closeGameplayWindow('cry-ui-mail-window');
      return false;
    }
    this.protocol?.sendCheckMailList?.(false);
    return Boolean(this.renderMailWindow(this._mailTab || 'inbox'));
  },

  renderMailWindow(tab = 'inbox') {
    this._mailTab = tab;
    const rec = this._createPakDialogWindow(
      'cry-ui-mail-window',
      'mailboxDialog',
      'ui/game/mailbox_dialog.xml',
      this._cleanDisplayText(this.tr('STR_MAILBOX_DIALOG')) || 'Correio',
      {
        fallbackWidth: 420,
        fallbackHeight: 594,
        tabs: [
          { key: 'inbox', label: 'Entrada' },
          { key: 'compose', label: 'Escrever' }
        ],
        activeTab: tab,
        onTabChange: (nextTab) => this.renderMailWindow(nextTab === 'compose' ? 'compose' : 'inbox'),
        onButtonClick: (item) => {
          if (item.name === 'btn_send_mail') {
            const to = rec.widgets.get('input_recipient')?.value?.trim() || '';
            const title = rec.widgets.get('input_title')?.value?.trim() || '';
            const message = rec.widgets.get('input_content')?.value?.trim() || '';
            if (to) this.protocol?.sendSendMail?.({ to, title, message, kinah: 0 });
          }
        },
        onAsyncHydrated: () => this.renderMailWindow(this._mailTab || 'inbox')
      }
    );
    if (!rec) return null;

    const listHost = rec.widgets.get('mail_list') || rec.bodyHost;
    this._clearDialogHost(rec, listHost);
    if (tab === 'compose') {
      const form = document.createElement('div');
      form.className = 'cry-pak-list-stack';
      form.style.cssText = 'gap:6px;padding:8px;';
      const mkIn = (ph, type = 'text') => {
        const el = document.createElement('input');
        el.type = type;
        el.placeholder = ph;
        el.style.cssText = 'width:100%;box-sizing:border-box;background:#101826;color:#eef3fa;border:1px solid #594f3a;padding:5px 7px;font-size:11.5px;';
        return el;
      };
      const toIn = mkIn('Destinatário...');
      const titleIn = mkIn('Assunto...');
      const kinahIn = mkIn('Kinah anexo (0)', 'number');
      const bodyIn = document.createElement('textarea');
      bodyIn.rows = 5;
      bodyIn.placeholder = 'Mensagem da carta...';
      bodyIn.style.cssText = 'width:100%;box-sizing:border-box;background:#101826;color:#eef3fa;border:1px solid #594f3a;padding:5px 7px;font-size:11.5px;';
      const sendBtn = document.createElement('button');
      sendBtn.type = 'button';
      sendBtn.className = 'cry-pak-mini-btn cry-ui-mini-btn';
      sendBtn.textContent = 'Enviar Carta';
      sendBtn.addEventListener('click', () => {
        const to = toIn.value.trim();
        if (!to) return;
        this.protocol?.sendSendMail?.({
          to,
          title: titleIn.value.trim() || '(Sem assunto)',
          message: bodyIn.value.trim(),
          kinah: Math.max(0, Number(kinahIn.value) || 0)
        });
        this.renderMailWindow('inbox');
      });
      form.appendChild(toIn);
      form.appendChild(titleIn);
      form.appendChild(kinahIn);
      form.appendChild(bodyIn);
      form.appendChild(sendBtn);
      listHost.appendChild(form);
    } else {
      const letters = [...(this.protocol?.mailboxLetters?.values?.() || [])];
      if (letters.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'cry-pak-empty';
        empty.textContent = 'Caixa de entrada vazia.';
        listHost.appendChild(empty);
      } else {
        for (const l of letters) {
          const row = document.createElement('div');
          row.className = 'cry-pak-list-row';
          const txt = document.createElement('div');
          txt.className = 'cry-pak-row-title';
          txt.textContent = `${l.read ? '' : '[NOVA] '}${l.title || '(Sem título)'} — ${l.sender || '?'}${l.attachedKinah ? ` (+${l.attachedKinah} Kinah)` : ''}`;
          const readBtn = document.createElement('button');
          readBtn.type = 'button';
          readBtn.className = 'cry-pak-mini-btn cry-ui-mini-btn';
          readBtn.textContent = 'Abrir';
          readBtn.addEventListener('click', () => this.protocol?.sendReadMail?.(l.objectId));
          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'cry-pak-mini-btn cry-ui-mini-btn';
          delBtn.textContent = 'Excluir';
          delBtn.addEventListener('click', () => this.protocol?.sendDeleteMail?.(l.objectId));
          row.appendChild(txt);
          row.appendChild(readBtn);
          row.appendChild(delBtn);
          listHost.appendChild(row);
        }
      }
      if (this.protocol?.activeLetter) {
        const al = this.protocol.activeLetter;
        const preview = document.createElement('div');
        preview.className = 'cry-pak-prose';
        preview.textContent = `${al.sender}: ${al.title}\n${al.message || ''}`;
        if (al.attachedItemId) {
          const claimItem = document.createElement('button');
          claimItem.type = 'button';
          claimItem.className = 'cry-pak-mini-btn cry-ui-mini-btn';
          claimItem.textContent = 'Pegar Item';
          claimItem.addEventListener('click', () => this.protocol?.sendGetMailAttachment?.(al.objectId, 0));
          preview.appendChild(claimItem);
        }
        if (al.attachedKinah > 0) {
          const claimKinah = document.createElement('button');
          claimKinah.type = 'button';
          claimKinah.className = 'cry-pak-mini-btn cry-ui-mini-btn';
          claimKinah.textContent = `Pegar ${al.attachedKinah} Kinah`;
          claimKinah.addEventListener('click', () => this.protocol?.sendGetMailAttachment?.(al.objectId, 1));
          preview.appendChild(claimKinah);
        }
        const delActive = document.createElement('button');
        delActive.type = 'button';
        delActive.className = 'cry-pak-mini-btn cry-ui-mini-btn';
        delActive.textContent = 'Excluir Carta';
        delActive.addEventListener('click', () => this.protocol?.sendDeleteMail?.(al.objectId));
        preview.appendChild(delActive);
        listHost.appendChild(preview);
      }
    }
    const letters = [...(this.protocol?.mailboxLetters?.values?.() || [])];
    const st = this.protocol?.mailboxState || {};
    this._setStaticWidgetText(rec.widgets, 'mail_count', `${st.totalCount || letters.length}`);
    if (rec.footer) rec.footer.textContent = `Cartas: ${st.totalCount || letters.length} | Não lidas: ${st.unreadCount || 0}`;
    return rec.el;
  },

  // ---------- Trade Broker (ui/game/vendor_world_dialog.xml) ----------
  toggleBrokerWindow() {
    if (this._gameplayWindows?.has('cry-ui-broker-window')) {
      this.closeGameplayWindow('cry-ui-broker-window');
      return false;
    }
    const tgtId = Number(this.protocol?.selectedTarget?.objectId || 0);
    if (tgtId) this.protocol?.sendBrokerList?.(tgtId, 1, 0, 0);
    return Boolean(this.renderBrokerWindow(this._brokerTab || 'search'));
  },

  renderBrokerWindow(tab = 'search') {
    this._brokerTab = tab;
    const brokerObjId = Number(this.protocol?.selectedTarget?.objectId || 0);
    const rec = this._createPakDialogWindow(
      'cry-ui-broker-window',
      'vendorWorldDialog',
      'ui/game/vendor_world_dialog.xml',
      this._cleanDisplayText(this.tr('STR_VENDOR_WORLD_DIALOG__TITLE')) || 'Leilão Global',
      {
        fallbackWidth: 900,
        fallbackHeight: 630,
        tabs: [
          { key: 'search', label: 'Mercado' },
          { key: 'registered', label: 'Meus Anúncios' },
          { key: 'register', label: 'Registrar' },
          { key: 'settle', label: 'Vendas' }
        ],
        activeTab: tab,
        onTabChange: (nextTab) => {
          const norm = nextTab === 'register_item_btn' ? 'registered' : nextTab;
          if (brokerObjId) {
            if (norm === 'registered') this.protocol?.sendBrokerRegistered?.(brokerObjId);
            else if (norm === 'settle') this.protocol?.sendBrokerSettleList?.(brokerObjId, 0);
            else if (norm === 'search') this.protocol?.sendBrokerList?.(brokerObjId, 1, 0, 0);
          }
          this.renderBrokerWindow(norm);
        },
        onAsyncHydrated: () => this.renderBrokerWindow(this._brokerTab || 'search')
      }
    );
    if (!rec) return null;
    const listHost = rec.widgets.get('qina_list_view') || rec.widgets.get('total_sell_list') || rec.bodyHost;
    this._clearDialogHost(rec, listHost);

    if (tab === 'register') {
      const form = document.createElement('div');
      form.className = 'cry-pak-list-stack';
      form.style.cssText = 'gap:6px;padding:8px;';
      const invItems = [...(this.protocol?.inventoryItems?.values?.() || [])].filter((it) => Number(it?.count || 0) > 0);
      const itemSel = document.createElement('select');
      itemSel.style.cssText = 'background:#101826;color:#eef3fa;border:1px solid #594f3a;padding:5px;font-size:11.5px;';
      for (const it of invItems) {
        const opt = document.createElement('option');
        opt.value = String(it.objectId);
        opt.textContent = `${this._resolveItemDisplayName(it.templateId)} (x${it.count})`;
        itemSel.appendChild(opt);
      }
      const priceIn = document.createElement('input');
      priceIn.type = 'number';
      priceIn.placeholder = 'Preço total em Kinah...';
      priceIn.value = '1000';
      priceIn.style.cssText = 'background:#101826;color:#eef3fa;border:1px solid #594f3a;padding:5px;font-size:11.5px;';
      const countIn = document.createElement('input');
      countIn.type = 'number';
      countIn.placeholder = 'Quantidade...';
      countIn.value = '1';
      countIn.style.cssText = 'background:#101826;color:#eef3fa;border:1px solid #594f3a;padding:5px;font-size:11.5px;';
      const regBtn = document.createElement('button');
      regBtn.type = 'button';
      regBtn.className = 'cry-pak-mini-btn cry-ui-mini-btn';
      regBtn.textContent = 'Registrar no Leilão';
      regBtn.addEventListener('click', () => {
        const uid = Number(itemSel.value || 0);
        const price = Math.max(1, Number(priceIn.value) || 1);
        const cnt = Math.max(1, Number(countIn.value) || 1);
        if (uid > 0) this.protocol?.sendBrokerRegisterItem?.(brokerObjId, uid, price, cnt, false);
      });
      form.appendChild(itemSel);
      form.appendChild(priceIn);
      form.appendChild(countIn);
      form.appendChild(regBtn);
      listHost.appendChild(form);
    } else if (tab === 'settle') {
      const box = document.createElement('div');
      box.className = 'cry-pak-list-stack';
      box.style.cssText = 'gap:8px;padding:8px;';
      const msg = document.createElement('div');
      msg.className = 'cry-pak-prose';
      msg.textContent = 'Resgate o Kinah de itens vendidos no Leilão Global.';
      const settleBtn = document.createElement('button');
      settleBtn.type = 'button';
      settleBtn.className = 'cry-pak-mini-btn cry-ui-mini-btn';
      settleBtn.textContent = 'Resgatar Kinah de Vendas';
      settleBtn.addEventListener('click', () => this.protocol?.sendBrokerSettleAccount?.(brokerObjId));
      box.appendChild(msg);
      box.appendChild(settleBtn);
      listHost.appendChild(box);
    } else {
      const bar = document.createElement('div');
      bar.style.cssText = 'display:flex;gap:6px;padding:4px 0 8px;';
      const filterIn = document.createElement('input');
      filterIn.type = 'text';
      filterIn.placeholder = 'Filtrar por nome do item...';
      filterIn.value = this._brokerSearchQuery || '';
      filterIn.style.cssText = 'flex:1;background:#101826;color:#eef3fa;border:1px solid #594f3a;padding:4px 7px;font-size:11.5px;';
      const refreshBtn = document.createElement('button');
      refreshBtn.type = 'button';
      refreshBtn.className = 'cry-pak-mini-btn cry-ui-mini-btn';
      refreshBtn.textContent = 'Atualizar';
      refreshBtn.addEventListener('click', () => {
        this._brokerSearchQuery = filterIn.value.trim();
        if (brokerObjId) {
          if (tab === 'registered') this.protocol?.sendBrokerRegistered?.(brokerObjId);
          else this.protocol?.sendBrokerList?.(brokerObjId, 1, 0, 0);
        }
        this.renderBrokerWindow(tab);
      });
      bar.appendChild(filterIn);
      bar.appendChild(refreshBtn);
      listHost.appendChild(bar);

      const q = (this._brokerSearchQuery || '').toLowerCase();
      const rawList = tab === 'registered'
        ? (this.protocol?.brokerRegisteredItems || [])
        : (this.protocol?.brokerSearchItems || []);
      const list = q ? rawList.filter((it) => this._resolveItemDisplayName(it.itemId).toLowerCase().includes(q)) : rawList;
      if (list.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'cry-pak-empty';
        empty.textContent = 'Nenhum item listado.';
        listHost.appendChild(empty);
      } else {
        for (const it of list) {
          const row = document.createElement('div');
          row.className = 'cry-pak-list-row';
          const nm = document.createElement('div');
          nm.className = 'cry-pak-row-title';
          nm.textContent = `${this._resolveItemDisplayName(it.itemId)} x${it.count || 1} — ${Number(it.price || 0).toLocaleString('pt-BR')} Kinah`;
          const act = document.createElement('button');
          act.type = 'button';
          act.className = 'cry-pak-mini-btn cry-ui-mini-btn';
          act.textContent = tab === 'registered' ? 'Cancelar' : 'Comprar';
          act.addEventListener('click', () => {
            if (tab === 'registered') this.protocol?.sendBrokerCancel?.(brokerObjId, it.objectId);
            else this.protocol?.sendBrokerBuyItem?.(brokerObjId, it.objectId, it.count || 1);
          });
          row.appendChild(nm);
          row.appendChild(act);
          listHost.appendChild(row);
        }
      }
    }
    if (rec.footer) rec.footer.textContent = `Kinah: ${Number(this.protocol?.kinah || 0).toLocaleString('pt-BR')}`;
    return rec.el;
  },

  // ---------- Siege / World Influence (ui/game/world_influence_dialog.xml) ----------
  toggleSiegeWindow() {
    if (this._gameplayWindows?.has('cry-ui-siege-window')) {
      this.closeGameplayWindow('cry-ui-siege-window');
      return false;
    }
    return Boolean(this.renderSiegeWindow());
  },

  renderSiegeWindow() {
    const rec = this._createPakDialogWindow(
      'cry-ui-siege-window',
      'worldInfluenceDialog',
      'ui/game/world_influence_dialog.xml',
      this._cleanDisplayText(this.tr('STR_WORLD_INFLUENCE_DIALOG')) || 'Influência / Fortalezas',
      {
        fallbackWidth: 422,
        fallbackHeight: 484,
        onAsyncHydrated: () => this.renderSiegeWindow()
      }
    );
    if (!rec) return null;
    const raceName = (r) => (Number(r) === 0 ? 'Elyos' : (Number(r) === 1 ? 'Asmodians' : 'Balaur'));
    const locs = [...(this.protocol?.siegeLocations?.values?.() || [])];

    let lightCnt = 0, darkCnt = 0, balaurCnt = 0;
    for (const l of locs) {
      if (Number(l.race) === 0) lightCnt++;
      else if (Number(l.race) === 1) darkCnt++;
      else balaurCnt++;
    }
    const tot = Math.max(1, lightCnt + darkCnt + balaurCnt);
    if (rec.widgets.get('gauge_light')) this.setGaugeValue(rec.widgets.get('gauge_light'), lightCnt / tot, null);
    if (rec.widgets.get('gauge_dark')) this.setGaugeValue(rec.widgets.get('gauge_dark'), darkCnt / tot, null);
    if (rec.widgets.get('gauge_dragon')) this.setGaugeValue(rec.widgets.get('gauge_dragon'), balaurCnt / tot, null);
    this._setStaticWidgetText(rec.widgets, 'ratio_light', `${Math.round((lightCnt / tot) * 100)}%`);
    this._setStaticWidgetText(rec.widgets, 'ratio_dark', `${Math.round((darkCnt / tot) * 100)}%`);
    this._setStaticWidgetText(rec.widgets, 'ratio_dragon', `${Math.round((balaurCnt / tot) * 100)}%`);

    const listWrap = document.createElement('div');
    listWrap.className = 'cry-pak-list-stack cry-pak-siege-list';
    if (locs.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'cry-pak-empty';
      empty.textContent = 'Aguardando status de fortalezas do servidor...';
      listWrap.appendChild(empty);
    } else {
      for (const l of locs.slice(0, 40)) {
        const row = document.createElement('div');
        row.className = 'cry-pak-list-row';
        const stTxt = Number(l.state) === 3 ? 'VULNERÁVEL' : 'Protegida';
        row.textContent = `Loc #${l.locationId ?? l.id ?? 0} — ${raceName(l.race)} (${stTxt})${l.legionId ? ` | Legião #${l.legionId}` : ''}`;
        listWrap.appendChild(row);
      }
    }
    rec.bodyHost.appendChild(listWrap);
    if (rec.footer) rec.footer.textContent = `Locais monitorados: ${locs.length}`;
    return rec.el;
  }

};
