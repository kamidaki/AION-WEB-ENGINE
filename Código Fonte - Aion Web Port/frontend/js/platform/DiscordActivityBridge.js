// frontend/js/platform/DiscordActivityBridge.js
// Runtime adapter for Discord Embedded App Activities (iframe proxy paths, viewport sync & safe lifecycle).

export class DiscordActivityBridge {
  constructor(platformInfo = null) {
    this.platformInfo = platformInfo;
    this.active = Boolean(platformInfo?.isDiscord);
    this.ready = false;
    this.frameId = '';
    this.instanceId = '';
    this.channelId = '';
    this.guildId = '';
    this.proxyPrefix = '';
    this._sdk = null;
  }

  init(env = null) {
    const win = env?.window ?? (typeof window !== 'undefined' ? window : null);
    const loc = env?.location ?? win?.location ?? null;
    if (!this.active || !loc) return { active: false, ready: false };

    const params = new URLSearchParams(String(loc.search || ''));
    this.frameId = params.get('frame_id') || '';
    this.instanceId = params.get('instance_id') || '';
    this.channelId = params.get('channel_id') || '';
    this.guildId = params.get('guild_id') || '';

    const pathname = String(loc.pathname || '/');
    this.proxyPrefix = pathname.startsWith('/.proxy') ? '/.proxy' : '';

    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.dataset.platformRuntime = 'discord-activity';
    }

    if (win?.DiscordSDK && typeof win.DiscordSDK === 'function' && params.get('client_id')) {
      try {
        this._sdk = new win.DiscordSDK(params.get('client_id'));
        if (typeof this._sdk.ready === 'function') {
          this._sdk.ready().then(() => { this.ready = true; }).catch(() => {});
        }
      } catch {}
    } else {
      this.ready = true;
    }

    return {
      active: true,
      ready: this.ready,
      frameId: this.frameId,
      instanceId: this.instanceId,
      proxyPrefix: this.proxyPrefix
    };
  }

  resolveApiPath(rawPath = '') {
    const clean = String(rawPath || '');
    if (!this.active || !this.proxyPrefix || !clean.startsWith('/')) return clean;
    if (clean.startsWith(this.proxyPrefix)) return clean;
    return `${this.proxyPrefix}${clean}`;
  }

  resolveWsUrl(rawUrl = '') {
    const clean = String(rawUrl || '');
    if (!this.active || !this.proxyPrefix) return clean;
    try {
      const u = new URL(clean);
      if (!u.pathname.startsWith(this.proxyPrefix)) {
        u.pathname = `${this.proxyPrefix}${u.pathname}`;
      }
      return u.toString();
    } catch {
      return clean;
    }
  }
}

export default DiscordActivityBridge;
