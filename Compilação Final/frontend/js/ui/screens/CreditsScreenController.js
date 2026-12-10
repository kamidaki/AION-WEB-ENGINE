// frontend/js/ui/screens/CreditsScreenController.js
// Authentic fullscreen animated Credits screen (UI_Credit.xml) with Lost Academy Group top billing (QA-07).

export const LOST_ACADEMY_TOP_CREDITS = Object.freeze([
  { role: 'Aion Web Engine Developer', name: 'Lost Academy Group' },
  { role: 'Aion Classic Emulator Developer', name: 'Lost Academy Group' },
  { role: 'Revision & QA', name: 'Lost Academy Group' },
  { role: 'Client Customization', name: 'Lost Academy Group' },
  { role: 'Translation for Brazilian Language', name: 'Lost Academy Group' },
  { role: 'Supervising Web Engine', name: 'Lost Academy Group' }
]);

export const CREDIT_VERSION_TABS = Object.freeze([
  { key: '5_0', labelKey: 'STR_LOBBY_LOGIN__CREDIT_SHOW_VER_5_0', fallbackLabel: '5.0', files: ['credit_ver_5_0.html', 'credit.html'] },
  { key: '4_5', labelKey: 'STR_LOBBY_LOGIN__CREDIT_SHOW_VER_4_5', fallbackLabel: '4.5', files: ['credit_ver_4_5.html'] },
  { key: '4_0', labelKey: 'STR_LOBBY_LOGIN__CREDIT_SHOW_VER_4_0', fallbackLabel: '4.0', files: ['credit_ver_4_0.html'] },
  { key: '3_0', labelKey: 'STR_LOBBY_LOGIN__CREDIT_SHOW_VER_3_0', fallbackLabel: '3.0', files: ['credit_ver_3_0.html'] },
  { key: '2_7', labelKey: 'STR_LOBBY_LOGIN__CREDIT_SHOW_VER_2_7', fallbackLabel: '2.7', files: ['credit_ver_2_7.html'] },
  { key: '2_0', labelKey: 'STR_LOBBY_LOGIN__CREDIT_SHOW_VER_2_0', fallbackLabel: '2.0', files: ['credit_ver_2_0.html'] },
  { key: '1_0', labelKey: 'STR_LOBBY_LOGIN__CREDIT_SHOW_VER_1_0', fallbackLabel: '1.0', files: ['credit.html'] }
]);

async function parseCreditHtmlRows(wasm, candidateFiles = ['credit_ver_5_0.html', 'credit.html']) {
  const rows = [];
  if (!wasm) return rows;
  try {
    const entries = wasm.listEntries?.('.html') || [];
    let creditEntry = null;
    for (const cand of candidateFiles) {
      const clean = String(cand || '').toLowerCase();
      creditEntry = entries.find((e) => e.toLowerCase().endsWith('/' + clean) || e.toLowerCase() === clean);
      if (creditEntry) break;
    }
    if (!creditEntry) return rows;
    const bytes = await wasm.readEntryBytesAsync?.(creditEntry);
    if (!bytes || bytes.byteLength === 0) return rows;
    const decoded = bytes[0] === 0xff && bytes[1] === 0xfe
      ? new TextDecoder('utf-16le').decode(bytes.subarray(2))
      : new TextDecoder('utf-8').decode(bytes);
    const fontRe = /<font\b([^>]*)>([\s\S]*?)<\/font>/gi;
    let m;
    while ((m = fontRe.exec(decoded)) !== null && rows.length < 900) {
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
  } catch {}
  return rows;
}

export const creditsScreenMethods = {
  dismissCreditsScreen() {
    if (this._creditsRafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this._creditsRafId);
    }
    this._creditsRafId = null;
    if (this._creditsKeyHandler && typeof window !== 'undefined') {
      window.removeEventListener('keydown', this._creditsKeyHandler, true);
    }
    this._creditsKeyHandler = null;
    if (this._creditsScreenEl && this._creditsScreenEl.parentNode) {
      this._creditsScreenEl.parentNode.removeChild(this._creditsScreenEl);
    }
    this._creditsScreenEl = null;
    if (this.rootEl && this._creditsHiddenRootChildren) {
      for (const el of this._creditsHiddenRootChildren) {
        if (el && el.style) el.style.visibility = '';
      }
    }
    this._creditsHiddenRootChildren = null;
  },

  async _showCreditsModal(versionKey = '5_0') {
    if (typeof document === 'undefined') return null;
    this.dismissMessageBox?.();
    this.dismissCreditsScreen();

    // Ensure UI_Credit.xml & skins are ready
    try {
      const creditTree = await this._ensureDialogTree?.('creditScreen', 'ui/ui_credit.xml');
      if (creditTree) await this.prepareUiAssets?.(creditTree);
    } catch {}

    // Hide underlying lobby controls cleanly while fullscreen Credits screen plays
    if (this.rootEl) {
      const hidden = [];
      for (const ch of Array.from(this.rootEl.children || [])) {
        if (ch && ch.style && ch.style.visibility !== 'hidden') {
          ch.style.visibility = 'hidden';
          hidden.push(ch);
        }
      }
      this._creditsHiddenRootChildren = hidden;
    }

    const fontStack = this.getUiFontStack?.() || `"${this.uiFontFamilyName || 'AionUiSans'}", "DejaVu Sans", "Segoe UI", sans-serif`;
    const screen = document.createElement('div');
    screen.id = 'cry-ui-credits-screen';
    screen.className = 'cry-credits-fullscreen';
    screen.style.fontFamily = fontStack;

    const topFade = document.createElement('div');
    topFade.className = 'cry-credits-fade-top';
    const botFade = document.createElement('div');
    botFade.className = 'cry-credits-fade-bottom';

    const stage = document.createElement('div');
    stage.className = 'cry-credits-stage';

    const roll = document.createElement('div');
    roll.className = 'cry-credits-roll';
    stage.appendChild(roll);

    let scrollY = 0;
    let paused = false;
    let lastTs = 0;
    const scrollSpeedPxPerSec = 52;

    const buildRollContent = async (vKey) => {
      const tabDef = CREDIT_VERSION_TABS.find((t) => t.key === vKey) || CREDIT_VERSION_TABS[0];
      const rows = await parseCreditHtmlRows(this.wasm, tabDef.files);
      roll.innerHTML = '';

      // 1. Official Lost Academy Group top header & exact 6 required credit entries above ALL original credits
      const laSection = document.createElement('div');
      laSection.className = 'cry-credits-lost-academy-block';

      const laHeader = document.createElement('div');
      laHeader.className = 'cry-credits-hero-title';
      laHeader.textContent = 'AION CLASSIC 5.0 — AION WEB ENGINE';
      laSection.appendChild(laHeader);

      const laSub = document.createElement('div');
      laSub.className = 'cry-credits-hero-sub';
      laSub.textContent = 'LOST ACADEMY GROUP';
      laSection.appendChild(laSub);

      for (const entry of LOST_ACADEMY_TOP_CREDITS) {
        const itemEl = document.createElement('div');
        itemEl.className = 'cry-credits-la-row';
        itemEl.textContent = `${entry.role}: ${entry.name}`;
        laSection.appendChild(itemEl);
      }

      const divider = document.createElement('div');
      divider.className = 'cry-credits-divider';
      laSection.appendChild(divider);
      roll.appendChild(laSection);

      // 2. Original NCSoft / AION Classic credits underneath
      const ncSection = document.createElement('div');
      ncSection.className = 'cry-credits-original-block';
      if (rows.length === 0) {
        const p = document.createElement('div');
        p.className = 'cry-credit-team-line';
        p.textContent = 'AION Classic 5.0 — NCSOFT';
        ncSection.appendChild(p);
      } else {
        for (const r of rows) {
          const line = document.createElement('div');
          line.className = r.kind.includes('team')
            ? 'cry-credit-team-line'
            : r.kind.includes('title')
              ? 'cry-credit-role-line'
              : 'cry-credit-name-line';
          if (r.color && /^#?[0-9a-f]{6}$/i.test(r.color)) {
            line.style.color = r.color.startsWith('#') ? r.color : `#${r.color}`;
          }
          line.textContent = r.text;
          ncSection.appendChild(line);
        }
      }
      roll.appendChild(ncSection);

      const vh = stage.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 720);
      scrollY = Math.round(vh * 0.72);
      roll.style.transform = `translate3d(0, ${scrollY}px, 0)`;
    };

    // Footer bar matching ui/ui_credit.xml (version switcher buttons + Close button)
    const footer = document.createElement('div');
    footer.className = 'cry-credits-footer-bar';

    const tabStrip = document.createElement('div');
    tabStrip.className = 'cry-credits-version-tabs';
    const upSkin = this._resolvePresetSkin?.('v3_button3', 'up') || this._resolvePresetSkin?.('v3_button', 'up') || 'lobby_button_default_up';
    const overSkin = this._resolvePresetSkin?.('v3_button3', 'over') || this._resolvePresetSkin?.('v3_button', 'over') || upSkin;
    const btnUpUrl = upSkin ? this.renderSkinDataUrl?.(upSkin, 160, 34) : null;
    const btnOverUrl = overSkin ? this.renderSkinDataUrl?.(overSkin, 160, 34) : btnUpUrl;

    const styleBtn = (b) => {
      b.style.fontFamily = fontStack;
      if (btnUpUrl) {
        b.style.backgroundImage = `url("${btnUpUrl}")`;
        b.style.backgroundSize = '100% 100%';
      }
      b.addEventListener('mouseenter', () => {
        if (btnOverUrl) b.style.backgroundImage = `url("${btnOverUrl}")`;
        this._playUiHoverSound?.();
      });
      b.addEventListener('mouseleave', () => {
        if (btnUpUrl) b.style.backgroundImage = `url("${btnUpUrl}")`;
      });
    };

    const tabBtns = [];
    for (const tab of CREDIT_VERSION_TABS) {
      const tb = document.createElement('button');
      tb.type = 'button';
      tb.className = `cry-credits-tab-btn${tab.key === versionKey ? ' active' : ''}`;
      tb.textContent = `AION ${tab.fallbackLabel}`;
      styleBtn(tb);
      tb.addEventListener('click', (e) => {
        e.stopPropagation();
        this._playUiClickSound?.();
        tabBtns.forEach((x) => x.classList.remove('active'));
        tb.classList.add('active');
        buildRollContent(tab.key);
      });
      tabBtns.push(tb);
      tabStrip.appendChild(tb);
    }

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.id = 'cry-ui-credits-close';
    closeBtn.className = 'cry-credits-close-btn';
    const closeLoc = this._cleanDisplayText?.(this.tr?.('STR_COMMON__CLOSE'));
    closeBtn.textContent = (closeLoc && !/^STR_/i.test(closeLoc)) ? closeLoc : 'Fechar';
    styleBtn(closeBtn);
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this._playUiCloseSound?.();
      this.dismissCreditsScreen();
    });

    footer.appendChild(tabStrip);
    footer.appendChild(closeBtn);

    stage.addEventListener('mouseenter', () => { paused = true; });
    stage.addEventListener('mouseleave', () => { paused = false; });
    stage.addEventListener('wheel', (e) => {
      e.preventDefault();
      scrollY -= e.deltaY * 0.65;
      roll.style.transform = `translate3d(0, ${Math.round(scrollY)}px, 0)`;
    }, { passive: false });

    screen.appendChild(stage);
    screen.appendChild(topFade);
    screen.appendChild(botFade);
    screen.appendChild(footer);

    const parent = this.rootEl || document.body;
    parent.appendChild(screen);
    this._creditsScreenEl = screen;

    await buildRollContent(versionKey);

    const tick = (ts) => {
      if (!this._creditsScreenEl) return;
      if (lastTs > 0 && !paused) {
        const dt = Math.min(0.1, (ts - lastTs) / 1000);
        scrollY -= scrollSpeedPxPerSec * dt;
        const totalH = roll.scrollHeight || 1600;
        const vh = stage.clientHeight || 720;
        if (scrollY < -totalH - 60) {
          scrollY = Math.round(vh * 0.85);
        }
        roll.style.transform = `translate3d(0, ${scrollY.toFixed(1)}px, 0)`;
      }
      lastTs = ts;
      if (typeof requestAnimationFrame === 'function') {
        this._creditsRafId = requestAnimationFrame(tick);
      }
    };
    if (typeof requestAnimationFrame === 'function') {
      this._creditsRafId = requestAnimationFrame(tick);
    }

    if (typeof window !== 'undefined') {
      this._creditsKeyHandler = (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          this.dismissCreditsScreen();
        }
      };
      window.addEventListener('keydown', this._creditsKeyHandler, true);
    }

    closeBtn.focus();
    return screen;
  }
};
