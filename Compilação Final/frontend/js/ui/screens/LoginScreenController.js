// frontend/js/ui/screens/LoginScreenController.js
// UI_Login.xml login screen, credential submission, credits modal, live XML reload & PAK message boxes.

export const loginScreenMethods = {
  async renderLoginScreen(screenTree, { targetContainer = null } = {}) {
    this._lastScreenTree = screenTree;
    this._lastScreenArgs = { screenTree, targetContainer };
    this._currentScreenMode = 'login';
    if (targetContainer) this.rootEl = targetContainer;
    if (!screenTree) return { ok: false, widgetCount: 0 };

    await this.prepareUiAssets(screenTree);
    // Pre-decode lobby XML screens & L10N catalogs quietly in background so transitions are instant (< 1s, QA-04)
    Promise.resolve().then(() => Promise.all([
      this.wasm?.ensureClientCatalogsAsync?.(),
      this._ensureDialogTree('lobbyOptionDialog', 'ui/game/lobby_option_dialog_select.xml')
        .then((t) => (t ? this.prepareUiAssets(t) : null)),
      this._ensureDialogTree('userAgreement', 'ui/ui_useragreement.xml')
        .then((t) => (t ? this.prepareUiAssets(t) : null)),
      this._ensureDialogTree('serverSelect', 'ui/ui_serverselect.xml')
        .then((t) => (t ? this.prepareUiAssets(t) : null)),
      this._ensureDialogTree('charSelect', 'ui/ui_select.xml')
        .then((t) => (t ? this.prepareUiAssets(t) : null)),
      this._ensureDialogTree('charCreate', 'ui/ui_create.xml')
        .then((t) => (t ? this.prepareUiAssets(t) : null)),
      this._ensureDialogTree('creditScreen', 'ui/ui_credit.xml')
        .then((t) => (t ? this.prepareUiAssets(t) : null))
    ])).catch(() => { });

    if (typeof document === 'undefined' || !this.rootEl) {
      const layout = this.resolveScreenLayout(screenTree, 1280, 720);
      return { ok: true, widgetCount: layout.length, headless: true };
    }

    this._mountLoginDom(screenTree);

    if (!this._resizeBound && typeof window !== 'undefined') {
      this._resizeBound = true;
      let resizeTimer = null;
      this._lastResizeHandler = () => {
        if (!this.rootEl || this.rootEl.style.display === 'none') return;
        if (resizeTimer) clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
          resizeTimer = null;
          if (!this.rootEl || this.rootEl.style.display === 'none') return;
          if (this._currentScreenMode === 'login' && this._lastScreenTree) {
            this._mountLoginDom(this._lastScreenTree, true);
          } else if (this._currentScreenMode === 'server_select' && Array.isArray(this._lastServers)) {
            this.renderServerSelectScreen(this._lastServers, this._lastServerMeta || {});
          } else if (this._currentScreenMode === 'char_select') {
            this.renderCharSelectScreen(this._lastCharacters || []);
          } else if (this._currentScreenMode === 'char_create' && this._createWizardState?.step) {
            this._renderCreateWizardStep(this._createWizardState.step);
          }
        }, 120);
      };
      window.addEventListener('resize', this._lastResizeHandler, { passive: true });
    }

    return { ok: true, widgetCount: this.rootEl.children.length };
  },

  _mountLoginDom(screenTree, preserveValues = false) {
    if (!this.rootEl || typeof document === 'undefined') return;
    this._currentScreenMode = 'login';
    const prevAccount = preserveValues && this._loginDialogEls?.accountInput ? this._loginDialogEls.accountInput.value : '';
    const prevPassword = preserveValues && this._loginDialogEls?.passwordInput ? this._loginDialogEls.passwordInput.value : '';

    const vw = window.innerWidth || document.documentElement?.clientWidth || 1280;
    const vh = window.innerHeight || document.documentElement?.clientHeight || 720;
    const items = this.resolveScreenLayout(screenTree, vw, vh);

    this.rootEl.innerHTML = '';
    this.rootEl.style.display = 'block';

    const fontStack = this.getUiFontStack?.() || `"${this.uiFontFamilyName || 'AionUiSans'}", "DejaVu Sans", "Segoe UI", sans-serif`;
    let accountInput = null;
    let passwordInput = null;

    // Symmetrically re-center the 4 remaining bottom lobby buttons when login_exit is omitted in Web Runtime
    const hasLoginExit = items.some((it) => it.name === 'login_exit' || it.action === 'Quit-Yes');
    const bottomBarNames = new Set(['login_new', 'login_password', 'lobby_option', 'lobby_credit']);
    const bottomBarItems = items.filter((it) => it.kind === 'button' && bottomBarNames.has(it.name));
    let bottomShiftX = 0;
    if (hasLoginExit && bottomBarItems.length >= 2) {
      const minX = Math.min(...bottomBarItems.map((b) => b.x));
      const maxX = Math.max(...bottomBarItems.map((b) => b.x + b.w));
      const rowCenter = (minX + maxX) * 0.5;
      bottomShiftX = Math.round((vw * 0.5) - rowCenter);
    }

    for (const item of items) {
      if (item.w <= 0 || item.h <= 0) continue;
      if (item.kind === 'container') continue;
      // Web runtime does not exit to desktop from Login screen
      if (item.name === 'login_exit' || item.action === 'Quit-Yes') continue;
      const drawX = (item.kind === 'button' && bottomBarNames.has(item.name)) ? (item.x + bottomShiftX) : item.x;

      if (item.kind === 'editbox' || item.kind === 'edit') {
        const input = document.createElement('input');
        input.type = item.flags.includes('password') ? 'password' : 'text';
        input.name = item.name || 'edit';
        input.id = item.name ? `cry-ui-${item.name}` : '';
        input.dataset.xmlWidget = item.name || '';
        input.dataset.xmlKind = item.kind;
        input.className = 'cry-ui-editbox';
        input.autocomplete = item.flags.includes('password') ? 'current-password' : 'username';
        input.spellcheck = false;
        input.style.left = `${Math.round(item.x)}px`;
        input.style.top = `${Math.round(item.y)}px`;
        input.style.width = `${Math.round(item.w)}px`;
        input.style.height = `${Math.round(item.h)}px`;
        input.style.color = item.textColor;
        input.style.fontSize = `${item.fontSize}px`;
        input.style.fontFamily = fontStack;
        if (item.name === 'account') {
          input.value = prevAccount;
          accountInput = input;
        } else if (item.name === 'password') {
          input.value = prevPassword;
          passwordInput = input;
        }
        input.addEventListener('keydown', (e) => {
          e.stopPropagation();
          if (e.key === 'Enter') {
            if (item.action === 'next_tabstop' && passwordInput) {
              passwordInput.focus();
            } else if (item.action === 'login_auth_server') {
              this._submitLoginCredentials();
            }
          }
        });
        this.rootEl.appendChild(input);
        continue;
      }

      if (item.kind === 'button') {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cry-ui-button';
        btn.id = item.name ? `cry-ui-${item.name}` : '';
        btn.dataset.xmlWidget = item.name || '';
        btn.dataset.xmlKind = item.kind;
        btn.textContent = item.text;
        btn.style.left = `${Math.round(drawX)}px`;
        btn.style.top = `${Math.round(item.y)}px`;
        btn.style.width = `${Math.round(item.w)}px`;
        btn.style.height = `${Math.round(item.h)}px`;
        btn.style.color = item.textColor;
        btn.style.fontSize = `${item.fontSize}px`;
        btn.style.fontFamily = fontStack;
        const isBottomBtn = bottomBarNames.has(item.name);
        if (isBottomBtn) {
          btn.style.whiteSpace = 'nowrap';
          btn.style.padding = '0 2px';
          const fitSize = (item.text || '').length > 9 ? Math.min(item.fontSize, 10) : Math.min(item.fontSize, 11);
          btn.style.fontSize = `${fitSize}px`;
        }

        const upSkin = this._resolvePresetSkin(item.preset, 'up') || item.skin;
        const overSkin = this._resolvePresetSkin(item.preset, 'over') || upSkin;
        const downSkin = this._resolvePresetSkin(item.preset, 'down') || overSkin;
        const upUrl = upSkin ? this.renderSkinDataUrl(upSkin, item.refW, item.refH) : null;
        const overUrl = overSkin ? this.renderSkinDataUrl(overSkin, item.refW, item.refH) : upUrl;
        const downUrl = downSkin ? this.renderSkinDataUrl(downSkin, item.refW, item.refH) : overUrl;

        if (upUrl) {
          btn.style.backgroundImage = `url("${upUrl}")`;
          btn.style.backgroundSize = '100% 100%';
          btn.style.border = 'none';
          btn.style.backgroundColor = 'transparent';
        }
        btn.addEventListener('mouseenter', () => {
          if (overUrl) btn.style.backgroundImage = `url("${overUrl}")`;
          btn.style.color = item.textOverColor;
          this._playUiHoverSound?.();
        });
        btn.addEventListener('mouseleave', () => {
          if (upUrl) btn.style.backgroundImage = `url("${upUrl}")`;
          btn.style.color = item.textColor;
        });
        btn.addEventListener('mousedown', () => {
          if (downUrl) btn.style.backgroundImage = `url("${downUrl}")`;
        });
        btn.addEventListener('mouseup', () => {
          if (overUrl || upUrl) btn.style.backgroundImage = `url("${overUrl || upUrl}")`;
        });
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          this._playUiClickSound();
          this._dispatchUiAction(item.action, item.name);
        });
        this.rootEl.appendChild(btn);
        continue;
      }

      if (item.kind === 'skin' || item.skin) {
        const div = document.createElement('div');
        div.className = 'cry-ui-skin';
        if (item.name) div.id = `cry-ui-${item.name}`;
        div.dataset.xmlWidget = item.name || '';
        div.dataset.xmlKind = item.kind;
        div.style.left = `${Math.round(item.x)}px`;
        div.style.top = `${Math.round(item.y)}px`;
        div.style.width = `${Math.round(item.w)}px`;
        div.style.height = `${Math.round(item.h)}px`;
        const spriteUrl = this.renderSkinDataUrl(item.skin, item.refW || item.w, item.refH || item.h);
        if (spriteUrl) {
          div.style.backgroundImage = `url("${spriteUrl}")`;
          div.style.backgroundSize = '100% 100%';
        }
        this.rootEl.appendChild(div);
      }

      if (item.text) {
        const lbl = document.createElement('div');
        lbl.className = 'cry-ui-label';
        if (item.name) lbl.dataset.xmlWidget = item.name;
        lbl.textContent = item.text;
        lbl.style.left = `${Math.round(item.x)}px`;
        lbl.style.top = `${Math.round(item.y)}px`;
        lbl.style.width = `${Math.round(item.w)}px`;
        lbl.style.height = `${Math.round(item.h)}px`;
        lbl.style.color = item.textColor;
        lbl.style.fontSize = `${item.fontSize}px`;
        lbl.style.fontFamily = fontStack;
        lbl.style.justifyContent =
          item.halign === 'right' ? 'flex-end' :
            item.halign === 'left' ? 'flex-start' : 'center';
        this.rootEl.appendChild(lbl);
      }
    }

    this._loginDialogEls = { accountInput, passwordInput };
  },


  async _dispatchUiAction(action, name) {
    if (action === 'login_auth_server' || name === 'ok') {
      await this._submitLoginCredentials();
      return;
    }
    if (action === 'option' || name === 'lobby_option') {
      if (typeof this.onOpenOptions === 'function') {
        this.onOpenOptions();
      } else {
        const m = document.getElementById('settings-modal');
        if (m) m.style.display = 'flex';
      }
      return;
    }
    if (action === 'credit' || name === 'lobby_credit') {
      await this._showCreditsModal();
      return;
    }
    if (action === 'new_account' || name === 'login_new' || name === 'login_password') {
      const label = name === 'login_password'
        ? this.tr('STR_LOBBY_LOGIN__CREATE_PASSWORD')
        : this.tr('STR_LOBBY_LOGIN__CREATE_ACCOUNT');
      this.showMessageBox({
        title: label || 'Conta',
        message: 'Autenticação gerida pelo LoginServer oficial configurado.'
      });
      return;
    }
    if (action === 'Quit-Yes' || name === 'login_exit') {
      if (this.protocol) this.protocol.disconnect();
      this.showMessageBox({
        title: this.tr('STR_LOBBY_LOGIN__QUIT') || 'Sair',
        message: 'Sessão encerrada com segurança.'
      });
    }
  },

  async _showCreditsModal() {
    if (typeof document === 'undefined') return null;
    this.dismissMessageBox();

    const rows = [];
    try {
      const creditNames = Array.isArray(this.uiDialect?.creditsHtml) && this.uiDialect.creditsHtml.length > 0
        ? this.uiDialect.creditsHtml
        : ['credit_ver_5_0.html', 'credit.html'];
      const entries = this.wasm?.listEntries('.html') || [];
      let creditEntry = null;
      for (const candidate of creditNames) {
        const clean = String(candidate || '').toLowerCase();
        creditEntry = entries.find((e) => e.toLowerCase().endsWith('/' + clean) || e.toLowerCase() === clean);
        if (creditEntry) break;
      }
      if (creditEntry) {
        const bytes = await this.wasm.readEntryBytesAsync(creditEntry);
        if (bytes && bytes.byteLength > 0) {
          const decoded = bytes[0] === 0xff && bytes[1] === 0xfe
            ? new TextDecoder('utf-16le').decode(bytes.subarray(2))
            : new TextDecoder('utf-8').decode(bytes);
          const fontRe = /<font\b([^>]*)>([\s\S]*?)<\/font>/gi;
          let m;
          while ((m = fontRe.exec(decoded)) !== null && rows.length < 400) {
            const attrs = m[1] || '';
            const txt = m[2].replace(/<[^>]+>/g, '').replace(/&nbsp;/gi, ' ').replace(/&amp;/g, '&').trim();
            if (!txt) continue;
            const kindMatch = /font_xml\s*=\s*"([^"]+)"/i.exec(attrs);
            const colMatch = /color\s*=\s*"([^"]+)"/i.exec(attrs);
            rows.push({
              kind: (kindMatch?.[1] || 'credit_name').toLowerCase(),
              color: colMatch?.[1] || '#e6edf4',
              text: txt
            });
          }
        }
      }
    } catch { }

    const parent = this.rootEl || document.body;
    const backdrop = document.createElement('div');
    backdrop.id = 'cry-ui-msgbox-backdrop';
    backdrop.className = 'cry-ui-msgbox-backdrop';

    const boxW = 600;
    const boxH = 470;
    const box = document.createElement('div');
    box.className = 'cry-ui-msgbox cry-ui-credits-box';
    box.style.width = `${boxW}px`;
    box.style.height = `${boxH}px`;
    box.style.fontFamily = this.getUiFontStack?.() || `"${this.uiFontFamilyName || 'AionUiSans'}", "DejaVu Sans", "Segoe UI", sans-serif`;
    const bgUrl = this.renderSkinDataUrl('v3_dialog02', boxW, boxH) || this.renderSkinDataUrl('lobby_dialog_frame', boxW, boxH);
    if (bgUrl) {
      box.style.backgroundImage = `url("${bgUrl}")`;
      box.style.backgroundSize = '100% 100%';
    }

    const titleEl = document.createElement('div');
    titleEl.className = 'cry-ui-msgbox-title';
    titleEl.textContent = this.tr('STR_LOBBY_LOGIN__CREDIT') || 'Créditos';

    const scroll = document.createElement('div');
    scroll.className = 'cry-ui-credits-scroll';
    if (rows.length === 0) {
      const p = document.createElement('div');
      p.className = 'cry-ui-credit-team';
      p.textContent = 'AION Classic 5.0 — AION WEB ENGINE';
      scroll.appendChild(p);
    } else {
      for (const r of rows) {
        const line = document.createElement('div');
        line.className = r.kind.includes('team')
          ? 'cry-ui-credit-team'
          : r.kind.includes('title')
            ? 'cry-ui-credit-role'
            : 'cry-ui-credit-name';
        line.style.color = r.color;
        line.textContent = r.text;
        scroll.appendChild(line);
      }
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cry-ui-msgbox-ok cry-ui-button';
    btn.textContent = this.tr('STR_LOBBY_LOGIN__OK') || 'OK';
    const btnBg = this.renderSkinDataUrl('lobby_button_default_up', 120, 28);
    if (btnBg) {
      btn.style.backgroundImage = `url("${btnBg}")`;
      btn.style.backgroundSize = '100% 100%';
    }
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      this._playUiClickSound();
      this.dismissMessageBox();
    });

    box.appendChild(titleEl);
    box.appendChild(scroll);
    box.appendChild(btn);
    backdrop.appendChild(box);
    parent.appendChild(backdrop);
    this._activeModalEl = backdrop;
    btn.focus();
    return backdrop;
  },

  async renderUserAgreementDialog({ onAccept = null, onReject = null } = {}) {
    if (typeof document === 'undefined') return null;
    this.dismissMessageBox();

    const uaTree = await this._ensureDialogTree('userAgreement', 'ui/ui_useragreement.xml');
    if (uaTree) await this.prepareUiAssets(uaTree);

    // Load authentic UserAgreement.html safely into structured DOM paragraphs
    let rawHtml = '';
    try {
      const entries = this.wasm?.listEntries('.html') || [];
      const uaEntry = entries.find((e) => /\/useragreement\.html$/i.test(e) || /^useragreement\.html$/i.test(e));
      if (uaEntry) {
        const bytes = await this.wasm.readEntryBytesAsync(uaEntry);
        if (bytes && bytes.byteLength > 0) {
          rawHtml = bytes[0] === 0xff && bytes[1] === 0xfe
            ? new TextDecoder('utf-16le').decode(bytes.subarray(2))
            : new TextDecoder('utf-8').decode(bytes);
        }
      }
    } catch { }

    const parent = this.rootEl || document.body;
    const backdrop = document.createElement('div');
    backdrop.id = 'cry-ui-user-agreement';
    backdrop.className = 'cry-ui-msgbox-backdrop';

    const vw = window.innerWidth || document.documentElement?.clientWidth || 1280;
    const vh = window.innerHeight || document.documentElement?.clientHeight || 720;
    const scale = Math.min(vw / 1280, vh / 720, 1.0);
    const boxW = Math.round(696 * scale);
    const boxH = Math.round(573 * scale);
    const fontStack = this.getUiFontStack?.() || `"${this.uiFontFamilyName || 'AionUiSans'}", "DejaVu Sans", "Segoe UI", sans-serif`;

    const box = document.createElement('div');
    box.className = 'cry-ui-eula-box';
    box.style.width = `${boxW}px`;
    box.style.height = `${boxH}px`;
    box.style.fontFamily = fontStack;
    const bgUrl = this.renderSkinDataUrl('v3_dialog02', 696, 573);
    if (bgUrl) {
      box.style.backgroundImage = `url("${bgUrl}")`;
      box.style.backgroundSize = '100% 100%';
    }

    const titleEl = document.createElement('div');
    titleEl.className = 'cry-ui-eula-title';
    titleEl.textContent = this.tr('STR_LOBBY_USER_AGREEMENT__TITLE') || 'Termos de Uso';

    const contentEl = document.createElement('div');
    contentEl.className = 'cry-ui-eula-content';
    const appendSafeHtmlLine = (parentNode, htmlFrag) => {
      const tokenRe = /<(u|a)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
      let last = 0;
      let m;
      while ((m = tokenRe.exec(htmlFrag)) !== null) {
        const plain = htmlFrag.slice(last, m.index).replace(/<[^>]+>/g, '').replace(/&nbsp;/gi, ' ').replace(/&amp;/g, '&');
        if (plain) parentNode.appendChild(document.createTextNode(plain));
        const tag = m[1].toLowerCase();
        const innerTxt = m[3].replace(/<[^>]+>/g, '').replace(/&nbsp;/gi, ' ').replace(/&amp;/g, '&').trim();
        if (tag === 'u') {
          const u = document.createElement('span');
          u.className = 'cry-ui-eula-heading';
          u.textContent = innerTxt;
          parentNode.appendChild(u);
        } else {
          const hrefMatch = /href\s*=\s*"([^"]+)"/i.exec(m[2] || '');
          const a = document.createElement('a');
          a.className = 'cry-ui-eula-link';
          a.textContent = innerTxt;
          if (hrefMatch?.[1] && /^https?:\/\//i.test(hrefMatch[1])) {
            a.href = hrefMatch[1];
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
          }
          parentNode.appendChild(a);
        }
        last = tokenRe.lastIndex;
      }
      const tail = htmlFrag.slice(last).replace(/<[^>]+>/g, '').replace(/&nbsp;/gi, ' ').replace(/&amp;/g, '&');
      if (tail.trim()) parentNode.appendChild(document.createTextNode(tail));
    };

    if (rawHtml) {
      const titleTag = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(rawHtml);
      if (titleTag?.[1]) {
        const pHead = document.createElement('p');
        appendSafeHtmlLine(pHead, titleTag[1]);
        contentEl.appendChild(pHead);
      }
      const bodyMatch = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(rawHtml);
      const bodySrc = bodyMatch ? bodyMatch[1] : rawHtml;
      const blocks = bodySrc.split(/<\/p>|<br\s*\/?>/i).map((b) => b.replace(/<p[^>]*>/gi, '').trim()).filter(Boolean);
      for (const blk of blocks) {
        const cleanedCheck = blk.replace(/<[^>]+>/g, '').replace(/&nbsp;/gi, '').trim();
        if (!cleanedCheck) continue;
        const p = document.createElement('p');
        appendSafeHtmlLine(p, blk);
        contentEl.appendChild(p);
      }
    } else {
      const p = document.createElement('p');
      p.textContent = 'Ao prosseguir, você concorda com os Termos de Uso e Política de Privacidade do servidor.';
      contentEl.appendChild(p);
    }

    const actionsRow = document.createElement('div');
    actionsRow.className = 'cry-ui-eula-actions';

    const mkUaBtn = (id, label, handler) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.id = id;
      b.className = 'cry-ui-button cry-ui-eula-btn';
      b.textContent = label;
      b.style.fontFamily = fontStack;
      const upSk = this._resolvePresetSkin('v3_button', 'up');
      const overSk = this._resolvePresetSkin('v3_button', 'over') || upSk;
      const upUrl = upSk ? this.renderSkinDataUrl(upSk, 320, 34) : null;
      const overUrl = overSk ? this.renderSkinDataUrl(overSk, 320, 34) : upUrl;
      if (upUrl) {
        b.style.backgroundImage = `url("${upUrl}")`;
        b.style.backgroundSize = '100% 100%';
        b.style.border = 'none';
        b.style.backgroundColor = 'transparent';
      }
      b.addEventListener('mouseenter', () => { if (overUrl) b.style.backgroundImage = `url("${overUrl}")`; b.style.color = '#f2ffe6'; });
      b.addEventListener('mouseleave', () => { if (upUrl) b.style.backgroundImage = `url("${upUrl}")`; b.style.color = '#a8b8b8'; });
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        this._playUiClickSound();
        this.dismissMessageBox();
        if (typeof handler === 'function') handler();
      });
      return b;
    };

    const yesBtn = mkUaBtn('cry-ui-agreement_yes', this.tr('STR_LOBBY_USER_AGREEMENT__YES') || 'Aceitar', onAccept);
    const noBtn = mkUaBtn('cry-ui-agreement_no', this.tr('STR_LOBBY_USER_AGREEMENT__NO') || 'Recusar', onReject);
    actionsRow.appendChild(yesBtn);
    actionsRow.appendChild(noBtn);

    box.appendChild(titleEl);
    box.appendChild(contentEl);
    box.appendChild(actionsRow);
    backdrop.appendChild(box);
    parent.appendChild(backdrop);
    this._activeModalEl = backdrop;
    yesBtn.focus();
    return backdrop;
  },

  async _submitLoginCredentials() {
    if (this._isSubmittingLogin) return;
    const username = this._loginDialogEls?.accountInput?.value?.trim() || '';
    const password = this._loginDialogEls?.passwordInput?.value || '';

    if (!username || !password) {
      this.showMessageBox({
        title: this.tr('STR_LOBBY_LOGIN__TITLE') || 'Conectar',
        message: `${this.tr('STR_LOBBY_LOGIN__ACCOUNT') || 'Conta'} / ${this.tr('STR_LOBBY_LOGIN__PASSWORD') || 'Senha'}: Preencha conta e senha.`
      });
      return;
    }

    if (!this.protocol) {
      this.showMessageBox({
        title: this.tr('STR_LOBBY_LOGIN__TITLE') || 'Conectar',
        message: this.tr('STR_LOGIN_ERROR_CONNECTION_FAIL') || 'Não é possível conectar-se ao servidor de login.'
      });
      return;
    }

    this._isSubmittingLogin = true;
    const netCfg = this.wasm?.clientConfig?.network || {};
    const cfgAddr = this.wasm?.clientConfig?.serverAddr || {};
    const resolvedLoginHost = netCfg.loginHost || (cfgAddr.port !== 10241 ? cfgAddr.host : null) || '127.0.0.1';
    const resolvedLoginPort = netCfg.loginPort || (cfgAddr.port && cfgAddr.port !== 10241 ? cfgAddr.port : 2106);
    const okBtn = typeof document !== 'undefined' ? document.getElementById('cry-ui-ok') : null;
    if (okBtn) okBtn.disabled = true;

    let errorHandled = false;
    const baseOnError = this._baseProtoOnError || (this._baseProtoOnError = this.protocol.onError);
    const baseOnServers = this._baseProtoOnServers || (this._baseProtoOnServers = this.protocol.onServers);

    const showConnError = (rawErr) => {
      if (errorHandled && this._currentScreenMode === 'login') return;
      errorHandled = true;
      this._isSubmittingLogin = false;
      if (okBtn) okBtn.disabled = false;
      for (const id of ['cry-ui-btn-server-enter', 'cry-ui-btn-enter-world', 'cry-create-confirm']) {
        const el = typeof document !== 'undefined' ? document.getElementById(id) : null;
        if (el) el.disabled = false;
      }
      const isConnErr = !rawErr || /WebSocket|ECONNREFUSED|Connection|Timeout|conectar|network|PROXY_ERROR/i.test(String(rawErr));
      const fallbackMsg = this.tr('STR_LOGIN_ERROR_CONNECTION_FAIL');
      const finalMsg = (this._currentScreenMode === 'login' && isConnErr && fallbackMsg && fallbackMsg !== 'STR_LOGIN_ERROR_CONNECTION_FAIL')
        ? fallbackMsg
        : (rawErr || 'Não é possível conectar-se ao servidor.');
      this.showMessageBox({
        title: this._currentScreenMode === 'login'
          ? (this.tr('STR_LOBBY_LOGIN__TITLE') || 'Conectar')
          : 'AION WEB PORT',
        message: finalMsg
      });
    };

    this.protocol.onError = (errMsg) => {
      showConnError(errMsg);
      baseOnError?.(errMsg);
    };
    this.protocol.onServers = (servers, meta) => {
      this._isSubmittingLogin = false;
      if (okBtn) okBtn.disabled = false;
      const proceedToServers = () => {
        this.renderServerSelectOverlay(servers, meta);
        baseOnServers?.(servers, meta);
      };
      if (!this._eulaAcceptedThisSession && typeof document !== 'undefined' && this.rootEl) {
        this.renderUserAgreementDialog({
          onAccept: () => {
            this._eulaAcceptedThisSession = true;
            // Immediately clear login widgets before transitioning to Server Select (QA-04: zero widget bleed)
            if (this.rootEl) this.rootEl.innerHTML = '';
            proceedToServers();
          },
          onReject: () => {
            this.protocol?.disconnect?.();
          }
        });
      } else {
        proceedToServers();
      }
    };

    try {
      await this.protocol.connectLogin({
        username,
        password,
        loginHost: resolvedLoginHost,
        loginPort: resolvedLoginPort
      });
    } catch (err) {
      showConnError(err?.message);
    } finally {
      setTimeout(() => {
        if (this._isSubmittingLogin && this.protocol.phase === 'DISCONNECTED') {
          this._isSubmittingLogin = false;
          if (okBtn) okBtn.disabled = false;
        }
      }, 2500);
    }
  },


  async reloadActiveUiXml(virtualPath) {
    if (!this.wasm?.reloadXmlFromClient || !virtualPath) {
      return { ok: false, mode: this._currentScreenMode, path: virtualPath, nodeCount: 0 };
    }
    const dec = await this.wasm.reloadXmlFromClient(virtualPath);
    if (!dec?.ok) {
      return { ok: false, mode: this._currentScreenMode, path: virtualPath, nodeCount: 0 };
    }
    this.spriteDataUrls.clear();
    const low = String(virtualPath).toLowerCase();
    if (low.includes('preload/') || low.includes('colortable') || low.includes('ui_preload')) {
      this.skins.clear();
      this.presets.clear();
      this.colorTable.clear();
      await this.loadSkinCatalog();
    }
    if (low.includes('ui_login.xml') && dec.tree) {
      this._lastScreenTree = dec.tree;
    }

    if (typeof document !== 'undefined' && this.rootEl) {
      if (this._currentScreenMode === 'login' && (this._lastScreenTree || dec.tree)) {
        await this.renderLoginScreen(this._lastScreenTree || dec.tree);
      } else if (this._currentScreenMode === 'server_select') {
        await this.renderServerSelectScreen(this._lastServers || []);
      } else if (this._currentScreenMode === 'char_select') {
        await this.renderCharSelectScreen(this._lastCharacters || []);
      } else if (this._currentScreenMode === 'char_create') {
        await this._renderCreateWizardStep(this._createWizardState?.step || 1);
      } else if (this._currentScreenMode === 'in_world') {
        await this.renderInWorldHud(this._lastScreenArgs?.spawnEv || null, this._lastStats || this._lastScreenArgs?.stats || null);
      }
    }
    return { ok: true, mode: this._currentScreenMode, path: virtualPath, nodeCount: dec.nodeCount || 0 };
  },

  showMessageBox({ title = 'AION', message = '', okText = null, cancelText = null, onConfirm = null } = {}) {
    if (typeof document === 'undefined') return null;
    this.dismissMessageBox();

    const parent = this.rootEl || document.body;
    const backdrop = document.createElement('div');
    backdrop.id = 'cry-ui-msgbox-backdrop';
    backdrop.className = 'cry-ui-msgbox-backdrop';

    const boxW = 384;
    const boxH = title ? 176 : 148;
    const box = document.createElement('div');
    box.className = 'cry-ui-msgbox';
    box.style.width = `${boxW}px`;
    box.style.minHeight = `${boxH}px`;
    box.style.fontFamily = this.getUiFontStack?.() || `"${this.uiFontFamilyName || 'AionUiSans'}", "DejaVu Sans", "Segoe UI", sans-serif`;

    const bgUrl = this.renderSkinDataUrl('lobby_dialog_frame', boxW, boxH);
    if (bgUrl) {
      box.style.backgroundImage = `url("${bgUrl}")`;
      box.style.backgroundSize = '100% 100%';
    }

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'cry-ui-msgbox-close';
    closeBtn.textContent = '×';
    closeBtn.setAttribute?.('aria-label', 'Close');
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this._playUiCloseSound?.();
      this.dismissMessageBox();
    });
    box.appendChild(closeBtn);

    if (title) {
      const titleEl = document.createElement('div');
      titleEl.className = 'cry-ui-msgbox-title';
      titleEl.textContent = title;
      box.appendChild(titleEl);
    }

    const msgEl = document.createElement('div');
    msgEl.className = 'cry-ui-msgbox-body';
    msgEl.textContent = message;

    const actionsRow = document.createElement('div');
    actionsRow.className = 'cry-ui-msgbox-actions';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cry-ui-msgbox-ok cry-ui-button';
    btn.textContent = okText || this.tr('STR_LOBBY_LOGIN__OK') || 'OK';
    const btnBg = this.renderSkinDataUrl('lobby_button_default_up', 84, 26);
    if (btnBg) {
      btn.style.backgroundImage = `url("${btnBg}")`;
      btn.style.backgroundSize = '100% 100%';
    }
    btn.addEventListener('mouseenter', () => { this._playUiHoverSound?.(); });
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      this._playUiCloseSound?.();
      this.dismissMessageBox();
      if (typeof onConfirm === 'function') onConfirm();
    });
    actionsRow.appendChild(btn);

    if (typeof onConfirm === 'function') {
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'cry-ui-msgbox-cancel cry-ui-button';
      cancelBtn.textContent = cancelText || this.tr('STR_LOBBY_LOGIN__CANCEL') || 'Cancel';
      cancelBtn.addEventListener('mouseenter', () => { this._playUiHoverSound?.(); });
      cancelBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this._playUiCloseSound?.();
        this.dismissMessageBox();
      });
      actionsRow.appendChild(cancelBtn);
    }

    this._playUiSound?.('info', 0.62);

    box.appendChild(msgEl);
    box.appendChild(actionsRow);
    backdrop.appendChild(box);
    parent.appendChild(backdrop);
    this._activeModalEl = backdrop;
    btn.focus();
    return backdrop;
  },

  dismissMessageBox() {
    if (this._activeModalEl && this._activeModalEl.parentNode) {
      this._activeModalEl.parentNode.removeChild(this._activeModalEl);
    }
    this._activeModalEl = null;
  }

};
