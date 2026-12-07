// frontend/js/ui/CryUiRenderer.js
// Authentic CryEngine UI Renderer Facade — composes assets, screens, in-world HUD & PAK gameplay dialogs.

import { resolveEngineProfile } from '../profiles/EngineProfileRegistry.js';
import {
  LAST_CHAR_STORAGE_KEY,
  CLASS_SKILL_VIDEO_PREFIX,
  getClassSkillVideos,
  resolveClassSymbolState,
  resolveServerStatusSkinName,
  packRgbBytesToAionColor,
  aionColorToCssHex,
  shuffleKeypadDigits
} from './assets/CryUiHelpers.js';

import { cryUiAssetCatalogMethods } from './assets/CryUiAssetCatalog.js';
import { cryUiLayoutEngineMethods } from './assets/CryUiLayoutEngine.js';
import { loginScreenMethods } from './screens/LoginScreenController.js';
import { creditsScreenMethods } from './screens/CreditsScreenController.js';
import { serverSelectMethods } from './screens/ServerSelectController.js';
import { charSelectMethods } from './screens/CharSelectController.js';
import { charCreateWizardMethods } from './screens/CharCreateWizardController.js';
import { charCreateCustomizerMethods } from './screens/CharCreateCustomizer.js';
import { inWorldHudMethods } from './hud/InWorldHudController.js';
import { inWorldHotkeyMethods } from './hud/InWorldHotkeyController.js';
import { inWorldCombatHudMethods } from './hud/InWorldCombatHud.js';
import { HudConditionManager } from './hud/HudConditionManager.js';
import { dialogWindowHostMethods } from './dialogs/DialogWindowHost.js';
import { characterDialogMethods } from './dialogs/CharacterDialogs.js';
import { npcTradeDialogMethods } from './dialogs/NpcTradeDialogs.js';
import { worldSystemDialogMethods } from './dialogs/WorldSystemDialogs.js';
import { socialEndgameDialogMethods } from './dialogs/SocialEndgameDialogs.js';

export {
  LAST_CHAR_STORAGE_KEY,
  CLASS_SKILL_VIDEO_PREFIX,
  getClassSkillVideos,
  resolveClassSymbolState,
  resolveServerStatusSkinName,
  packRgbBytesToAionColor,
  aionColorToCssHex,
  shuffleKeypadDigits
};

export class CryUiRenderer {
  constructor(options = {}) {
    this.wasm = options.wasmClient || null;
    this.protocol = options.protocolClient || null;
    this.scene = options.scene || null;
    this.engineProfile = resolveEngineProfile(options.engineProfile || null);
    this.uiDialect = this.engineProfile?.uiDialect || {
      loginXml: 'ui_login.xml',
      preloadSkinXmls: ['v3_lobby.xml', 'v4_lobby.xml', 'login.xml', 'ver5.xml'],
      creditsHtml: ['credit_ver_5_0.html', 'credit.html']
    };
    this.rootEl = options.rootEl || (typeof document !== 'undefined' ? document.getElementById('cry-ui-root') : null);
    this.onOpenOptions = options.onOpenOptions || null;
    this.onOptionsChanged = options.onOptionsChanged || null;
    this.onReturnToLogin = options.onReturnToLogin || null;
    this.onEnterCharSelect = options.onEnterCharSelect || null;
    this.onUpdateCharPreview = options.onUpdateCharPreview || null;
    this.onNextTargetRequested = options.onNextTargetRequested || (() => this.selectNextTarget());

    this.skins = new Map();
    this.presets = new Map();
    this.colorTable = new Map();
    this.textureCanvases = new Map();
    this.spriteDataUrls = new Map();
    this._iconDataUrls = new Map();
    this._maxTextureCanvases = 192;
    this._maxSpriteDataUrls = 768;
    this._maxIconDataUrls = 256;
    this._zIndexCounter = 3420;
    this.hudConditions = new HudConditionManager();
    this.fontLoaded = false;
    this.fontFamilyName = 'AIONAtreia';
    this._currentScreenMode = 'login';
    this.uiStrings = {};
    this._activeModalEl = null;
    this._loginDialogEls = null;
    this._resizeBound = false;
    this._isSubmittingLogin = false;
    this._lastScreenTree = null;
    this._lastScreenArgs = null;
    this._lastResizeHandler = null;
    this._hudWidgets = null;
    this._activeChatTab = 0;
  }


  dispose() {
    if (this._lastResizeHandler && typeof window !== 'undefined') {
      window.removeEventListener('resize', this._lastResizeHandler);
      this._lastResizeHandler = null;
    }
    if (this._onWindowKeyDown && typeof window !== 'undefined') {
      window.removeEventListener('keydown', this._onWindowKeyDown);
      this._onWindowKeyDown = null;
      this._combatHotkeysBound = false;
    }
    if (this._combatTickTimer) {
      clearInterval(this._combatTickTimer);
      this._combatTickTimer = null;
    }
    this.dismissCreditsScreen?.();
    this.closeAllGameplayWindows();
    this._mapRadar?.dispose?.();
    this.textureCanvases?.clear?.();
    this.spriteDataUrls?.clear?.();
    this._iconDataUrls?.clear?.();
    this.skins?.clear?.();
    this.presets?.clear?.();
    this.colorTable?.clear?.();
    this._pendingDialogLoads?.clear?.();
    if (this.rootEl) this.rootEl.innerHTML = '';
  }
}

Object.assign(
  CryUiRenderer.prototype,
  cryUiAssetCatalogMethods,
  cryUiLayoutEngineMethods,
  loginScreenMethods,
  creditsScreenMethods,
  serverSelectMethods,
  charSelectMethods,
  charCreateWizardMethods,
  charCreateCustomizerMethods,
  inWorldHudMethods,
  inWorldHotkeyMethods,
  inWorldCombatHudMethods,
  dialogWindowHostMethods,
  characterDialogMethods,
  npcTradeDialogMethods,
  worldSystemDialogMethods,
  socialEndgameDialogMethods
);
