// frontend/js/ui/hud/HudStateStore.js
// Unified reactive HUD state store subscribed by Desktop/Mobile XML UI renderers.

const INITIAL_HUD_STATE = Object.freeze({
  screenMode: 'login',
  platform: 'desktop-web',
  charObjectId: 0,
  hp: 0,
  maxHp: 1,
  mp: 0,
  maxMp: 1,
  dp: 0,
  maxDp: 4000,
  fp: 60000,
  maxFp: 60000,
  canFly: false,
  isSwimming: false,
  isDrowning: false,
  breathRatio: 1.0,
  targetObjectId: 0,
  target: null,
  playerStats: null,
  quickbarPage: 1,
  quickbarLocked: false,
  combatStance: false,
  restingStance: false,
  gameTimeMinutes: 720,
  weatherCode: 0,
  uiScale: 1.0,
  profileId: 'desktop_1080p',
  orientation: 'landscape',
  runtimeMode: 'desktop',
  viewportWidth: 0,
  viewportHeight: 0
});

export class HudStateStore {
  constructor(initial = {}, options = {}) {
    this._state = { ...INITIAL_HUD_STATE, ...(initial || {}) };
    this._listeners = new Set();
    this._keyListeners = new Map();
    this._version = 0;
    this._dispatching = false;
    this._pendingChanged = new Set();
    this._onError = typeof options?.onError === 'function'
      ? options.onError
      : (err) => { console.error('[HudStateStore] subscriber error:', err); };
  }

  getState() {
    return { ...this._state };
  }

  get(key) {
    return this._state[key];
  }

  get version() {
    return this._version;
  }

  patch(partial = {}) {
    if (!partial || typeof partial !== 'object') return false;
    const changed = [];
    for (const [k, v] of Object.entries(partial)) {
      if (!Object.is(this._state[k], v)) {
        this._state[k] = v;
        changed.push(k);
      }
    }
    if (changed.length === 0) return false;
    return this._emitChanged(changed);
  }

  _emitChanged(changed) {
    this._version++;
    if (this._dispatching) {
      for (const k of changed) this._pendingChanged.add(k);
      return true;
    }
    this._dispatching = true;
    try {
      let batch = changed;
      while (batch.length > 0) {
        const snap = this.getState();
        for (const fn of [...this._listeners]) {
          try { fn(snap, batch); } catch (err) { this._onError(err); }
        }
        const invoked = new Set();
        for (const k of batch) {
          const set = this._keyListeners.get(k);
          if (!set) continue;
          for (const entry of [...set]) {
            if (invoked.has(entry.fn)) continue;
            invoked.add(entry.fn);
            try {
              entry.fn(snap[k], snap, k);
            } catch (err) {
              this._onError(err);
            }
          }
        }
        if (this._pendingChanged.size > 0) {
          batch = [...this._pendingChanged];
          this._pendingChanged.clear();
        } else {
          batch = [];
        }
      }
    } finally {
      this._dispatching = false;
    }
    return true;
  }

  subscribe(listener, keys = null) {
    if (typeof listener !== 'function') return () => {};
    if (Array.isArray(keys) && keys.length > 0) {
      const uniqueKeys = [...new Set(keys)];
      const entry = { fn: listener, keys: uniqueKeys };
      for (const k of uniqueKeys) {
        if (!this._keyListeners.has(k)) this._keyListeners.set(k, new Set());
        this._keyListeners.get(k).add(entry);
      }
      return () => {
        for (const k of uniqueKeys) {
          const bucket = this._keyListeners.get(k);
          if (!bucket) continue;
          bucket.delete(entry);
          if (bucket.size === 0) this._keyListeners.delete(k);
        }
      };
    }
    this._listeners.add(listener);
    return () => { this._listeners.delete(listener); };
  }

  reset(keep = ['platform', 'profileId', 'orientation', 'uiScale', 'runtimeMode', 'viewportWidth', 'viewportHeight']) {
    const keepSet = new Set(keep);
    const changed = [];
    for (const k of Object.keys(INITIAL_HUD_STATE)) {
      if (keepSet.has(k)) continue;
      if (!Object.is(this._state[k], INITIAL_HUD_STATE[k])) {
        this._state[k] = INITIAL_HUD_STATE[k];
        changed.push(k);
      }
    }
    for (const k of Object.keys(this._state)) {
      if (!keepSet.has(k) && !(k in INITIAL_HUD_STATE)) {
        delete this._state[k];
        changed.push(k);
      }
    }
    return changed.length > 0 ? this._emitChanged(changed) : false;
  }
}

export default HudStateStore;
