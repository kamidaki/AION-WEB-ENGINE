// public/js/audio/WebAudioSoundBridge.js
// Native Browser Web Audio API + 3D Spatial Panner backend replacing fmodex64 for CrySoundSystem WASM.

import { isFmodFsbBytes, splitFsbSubsoundSelector, parseFmodFsbHeader, decodeFmodFsbSubsound } from './FmodFsbDecoder.js';

import { UI_PAK_SFX, resolveSkillEffectPakCandidates } from './PakSfxCatalog.js';

export class WebAudioSoundBridge {
  constructor(wasmClient, options = {}) {
    this.wasmClient = wasmClient;
    this.ctx = null;
    this.masterGain = null;
    this.sfxGain = null;
    this.envGain = null;
    this.uiGain = null;
    this.npcGain = null;
    this.sysGain = null;
    this.musicGain = null;
    this.decodedCache = new Map();
    this._decodedCacheBytes = 0;
    this.maxDecodedCacheBytes = options.maxDecodedCacheBytes ?? (64 * 1024 * 1024);
    this._failedAudioCache = new Map(); // key -> expiresAtMs
    this._activeLoopVoices = new Set(); // { src, gain, panner }
    this.inflightLoads = new Map();
    this.activeMusicSource = null;
    this.activeMusicPath = '';
    this.pendingMusicCmd = null;
    this._musicGen = 0;
    this._fadingMusicSet = new Set(); // { src, gain }
    this.activeAmbientSources = [];
    this.activeAmbientMap = new Map(); // spotKey -> { src, gain, panner, spot }
    this.allAmbientSpots = [];
    this.pendingAmbientSpots = [];
    this.maxActiveAmbientSpots = 8;
    this._ambientGen = 0;
    this._ambientLastPos = null;
    this._ambientLastCheckMs = 0;
    this._ambientSettled = false;
    this._disposed = false;
    this._lastListenerPos = null;
    this._onVisibilityChange = null;
    this._suspendedByBackground = false;
    this.lastFsbInfo = null;
    this.muted = Boolean(options.muted);
    this.masterVolume = options.masterVolume ?? 0.8;
    this.sfxVolume = options.sfxVolume ?? 0.85;
    this.musicVolume = options.musicVolume ?? 0.55;
    this.envVolume = options.envVolume ?? 0.80;
    this.uiVolume = options.uiVolume ?? 0.90;
    this.npcVolume = options.npcVolume ?? 0.90;
    this.sysVolume = options.sysVolume ?? 0.80;
    this.bgmMuted = false;
    this.bgmLoop = true;
    this.bgmBattle = true;
    this.backgroundSound = false;
    this.decodedCount = 0;
    this.lastOggInfo = null;
    // Etapa 6 MusicSystem State Machine (theme vs timed combat/victory/flight/death moods with 2s crossfade)
    this.musicZoneThemePath = '';
    this.musicActiveMood = 'peace';
    this.musicMoodRemainingSec = 0;
    this.musicMoodTracks = new Map();
    this.musicCrossfadeSec = 2.0;
    this._musicDeckFadeGain = null;
  }

  isSupported() {
    return !this._audioUnavailable && typeof window !== 'undefined' && Boolean(window.AudioContext || window.webkitAudioContext);
  }

  ensureContext() {
    if (this._audioUnavailable) return null;
    if (this.ctx) return this.ctx;
    if (!this.isSupported()) return null;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
      if (typeof this.ctx.addEventListener === 'function') {
        this.ctx.addEventListener('error', () => {
          this._audioUnavailable = true;
        });
      }
      this.masterGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();
      this.envGain = this.ctx.createGain();
      this.uiGain = this.ctx.createGain();
      this.npcGain = this.ctx.createGain();
      this.sysGain = this.ctx.createGain();
      this.musicGain = this.ctx.createGain();
      this.sfxGain.connect(this.masterGain);
      this.envGain.connect(this.masterGain);
      this.uiGain.connect(this.masterGain);
      this.npcGain.connect(this.masterGain);
      this.sysGain.connect(this.masterGain);
      this.musicGain.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
      this._bindBackgroundVisibility();
      this._applyGainValues();
      return this.ctx;
    } catch {
      this._audioUnavailable = true;
      this.ctx = null;
      return null;
    }
  }

  _bindBackgroundVisibility() {
    if (this._onVisibilityChange || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
    this._onVisibilityChange = () => {
      if (!this.ctx) return;
      if (document.hidden && !this.backgroundSound) {
        this._suspendedByBackground = true;
        this.suspend();
      } else if (!document.hidden && this._suspendedByBackground) {
        this._suspendedByBackground = false;
        this.resume();
      }
      this._applyGainValues();
    };
    document.addEventListener('visibilitychange', this._onVisibilityChange);
  }

  _resolveBusForPath(pakEntryPath = '', explicitBus = '') {
    const bus = String(explicitBus || '').toLowerCase();
    if (bus === 'ui' && this.uiGain) return this.uiGain;
    if (bus === 'npc' && this.npcGain) return this.npcGain;
    if (bus === 'sys' && this.sysGain) return this.sysGain;
    if (bus === 'env' && this.envGain) return this.envGain;
    if (bus === 'music' && this.musicGain) return this.musicGain;
    const p = String(pakEntryPath || '').replace(/\\/g, '/').toLowerCase();
    if (p.includes('sounds/ui/') || p.includes('/ui/')) return this.uiGain || this.sfxGain;
    if (p.includes('sounds/voice/') || p.includes('sounds/npc/') || p.includes('sounds/monster/')) return this.npcGain || this.sfxGain;
    if (p.includes('sounds/system/') || p.includes('sounds/item/') || p.includes('sounds/doors/')) return this.sysGain || this.sfxGain;
    if (p.includes('sounds/ambient/') || p.includes('sounds/weather/')) return this.envGain || this.sfxGain;
    return this.sfxGain;
  }

  _applyGainValues() {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime || 0;
    const clamp01 = (v, fb = 0.8) => Math.max(0.0, Math.min(1.0, Number.isFinite(Number(v)) ? Number(v) : fb));
    const bgSilenced = typeof document !== 'undefined' && document.hidden && !this.backgroundSound;
    const targetMaster = (this.muted || bgSilenced) ? 0.0 : clamp01(this.masterVolume, 0.8);
    this.masterGain.gain.setValueAtTime(targetMaster, now);
    this.sfxGain.gain.setValueAtTime(clamp01(this.sfxVolume, 0.85), now);
    if (this.envGain) this.envGain.gain.setValueAtTime(clamp01(this.envVolume, 0.8), now);
    if (this.uiGain) this.uiGain.gain.setValueAtTime(clamp01(this.uiVolume, 0.9), now);
    if (this.npcGain) this.npcGain.gain.setValueAtTime(clamp01(this.npcVolume, 0.9), now);
    if (this.sysGain) this.sysGain.gain.setValueAtTime(clamp01(this.sysVolume, 0.8), now);
    this.musicGain.gain.setValueAtTime(this.bgmMuted ? 0.0 : clamp01(this.musicVolume, 0.55), now);
    if (this.activeMusicSource) {
      this.activeMusicSource.loop = Boolean(this.bgmLoop) && this.musicActiveMood !== 'victory' && this.musicActiveMood !== 'death';
    }
  }

  async unlock() {
    const ctx = this.ensureContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        return false;
      }
    }
    if (ctx.state === 'running' && this.pendingMusicCmd) {
      const cmd = this.pendingMusicCmd;
      this.pendingMusicCmd = null;
      await this._executePlayMusic(cmd);
    }
    if (ctx.state === 'running' && this.pendingAmbientSpots.length > 0) {
      const spots = [...this.pendingAmbientSpots];
      this.pendingAmbientSpots = [];
      await this.setSceneAmbientSpots(spots);
    }
    return ctx.state === 'running';
  }

  stopAmbientSpots() {
    this._ambientGen++;
    for (const rec of this.activeAmbientMap.values()) {
      try { rec.src?.stop(0); } catch {}
      try { rec.src?.disconnect?.(); rec.panner?.disconnect?.(); rec.gain?.disconnect?.(); } catch {}
    }
    this.activeAmbientMap.clear();
    for (const src of this.activeAmbientSources) {
      try { src.stop(0); } catch {}
    }
    this.activeAmbientSources = [];
    this.allAmbientSpots = [];
    this.pendingAmbientSpots = [];
    this._ambientLastPos = null;
    this._ambientSettled = false;
  }

  _spotKey(sp, idx) {
    const p = Array.isArray(sp?.pos) ? `${Math.round(sp.pos[0])},${Math.round(sp.pos[1])},${Math.round(sp.pos[2])}` : '2d';
    return `${String(sp?.path || '').replace(/\\/g, '/').toLowerCase()}@${p}#${sp?.name || ''}#${idx}`;
  }

  async setSceneAmbientSpots(spots = [], listenerPos = null) {
    this.stopAmbientSpots();
    const list = Array.isArray(spots) ? spots.filter((s) => s && s.path) : [];
    this.allAmbientSpots = list;
    if (Array.isArray(listenerPos) && listenerPos.length >= 3) this._lastListenerPos = [...listenerPos];
    if (list.length === 0 || !this.isSupported()) return;
    if (!this.ctx || this.ctx.state !== 'running') {
      this.pendingAmbientSpots = list;
      return;
    }
    await this.updateAmbientSpots(this._lastListenerPos, { force: true });
  }

  async updateAmbientSpots(listenerPos = null, { force = false } = {}) {
    if (Array.isArray(listenerPos) && listenerPos.length >= 3) {
      this._lastListenerPos = [Number(listenerPos[0]) || 0, Number(listenerPos[1]) || 0, Number(listenerPos[2]) || 0];
    }
    if (!this.ctx || this.ctx.state !== 'running' || this.allAmbientSpots.length === 0) return;
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const pos = this._lastListenerPos;
    if (!force && this._ambientLastPos && pos) {
      const moved = Math.hypot(pos[0] - this._ambientLastPos[0], pos[1] - this._ambientLastPos[1], pos[2] - this._ambientLastPos[2]);
      if (moved < 6.0 && (this._ambientSettled || (nowMs - this._ambientLastCheckMs) < 500)) return;
    }
    this._ambientLastCheckMs = nowMs;
    this._ambientLastPos = pos ? [...pos] : null;
    this._ambientSettled = false;
    const gen = this._ambientGen;
    const scored = [];
    for (let i = 0; i < this.allAmbientSpots.length; i++) {
      const sp = this.allAmbientSpots[i];
      const maxD = Math.max(20, Number(sp.maxDist) || 80);
      const dist = (pos && Array.isArray(sp.pos) && sp.pos.length >= 3)
        ? Math.hypot(sp.pos[0] - pos[0], sp.pos[1] - pos[1], sp.pos[2] - pos[2])
        : i;
      if (pos && Array.isArray(sp.pos) && dist > Math.max(maxD * 1.35, 160)) continue;
      scored.push({ sp, key: this._spotKey(sp, i), dist });
    }
    scored.sort((a, b) => a.dist - b.dist);
    const desired = scored.slice(0, this.maxActiveAmbientSpots);
    const desiredKeys = new Set(desired.map((d) => d.key));
    for (const [k, rec] of [...this.activeAmbientMap.entries()]) {
      if (!desiredKeys.has(k)) {
        try { rec.src?.stop(0); } catch {}
        try { rec.src?.disconnect?.(); rec.panner?.disconnect?.(); rec.gain?.disconnect?.(); } catch {}
        this.activeAmbientMap.delete(k);
      }
    }
    const ctx = this.ctx;
    const toLoad = [];
    for (const { sp, key } of desired) {
      if (this.activeAmbientMap.has(key)) continue;
      const loadToken = { loading: true, spot: sp };
      this.activeAmbientMap.set(key, loadToken);
      toLoad.push({ sp, key, loadToken });
    }
    await Promise.all(toLoad.map(async ({ sp, key, loadToken }) => {
      const buf = await this._loadAudioBuffer(sp.path);
      if (this._disposed || gen !== this._ambientGen || ctx !== this.ctx || ctx.state !== 'running' || this.activeAmbientMap.get(key) !== loadToken) {
        if (this.activeAmbientMap.get(key) === loadToken) this.activeAmbientMap.delete(key);
        return;
      }
      if (!buf) {
        if (this.activeAmbientMap.get(key) === loadToken) this.activeAmbientMap.delete(key);
        return;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = sp.loop !== false;
      const gain = ctx.createGain();
      gain.gain.value = Math.max(0.02, Math.min(0.65, sp.volume ?? 0.25));
      let panner = null;
      if (Array.isArray(sp.pos) && sp.pos.length >= 3 && typeof ctx.createPanner === 'function') {
        panner = ctx.createPanner();
        panner.panningModel = 'equalpower';
        panner.distanceModel = 'inverse';
        panner.refDistance = Math.max(1.0, Number(sp.minDist) || 8.0);
        panner.maxDistance = Math.max(panner.refDistance + 4.0, Number(sp.maxDist) || 80.0);
        panner.rolloffFactor = 1.0;
        if (panner.positionX) {
          panner.positionX.value = sp.pos[0];
          panner.positionY.value = sp.pos[1];
          panner.positionZ.value = sp.pos[2];
        } else if (typeof panner.setPosition === 'function') {
          panner.setPosition(sp.pos[0], sp.pos[1], sp.pos[2]);
        }
        src.connect(panner);
        panner.connect(gain);
      } else {
        src.connect(gain);
      }
      gain.connect(this.envGain || this.sfxGain);
      src.start(0);
      this.activeAmbientMap.set(key, { src, gain, panner, spot: sp });
    }));
    if (gen === this._ambientGen && !this._disposed) {
      this._ambientSettled = true;
      this.activeAmbientSources = [...this.activeAmbientMap.values()].map((r) => r.src).filter(Boolean);
    }
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    this._applyGainValues();
    const bgSilenced = typeof document !== 'undefined' && document.hidden && !this.backgroundSound;
    if (!this.muted && !bgSilenced) {
      this.unlock().catch(() => {});
    }
  }

  suspend() {
    if (this.ctx && this.ctx.state === 'running' && typeof this.ctx.suspend === 'function') {
      this.ctx.suspend().catch(() => {});
    }
  }

  resume() {
    if (!this.muted && this.ctx && this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
      this.ctx.resume().catch(() => {});
    }
  }

  _estimateAudioBufferBytes(buf) {
    if (!buf) return 0;
    const len = Number(buf.length) || Math.round((Number(buf.duration) || 1) * (Number(buf.sampleRate) || 22050));
    const ch = Math.max(1, Number(buf.numberOfChannels) || 1);
    return len * ch * 4;
  }

  _cacheDecodedAudio(key, buf) {
    if (!buf) return;
    if (this.decodedCache.has(key)) {
      this._decodedCacheBytes -= this._estimateAudioBufferBytes(this.decodedCache.get(key));
      this.decodedCache.delete(key);
    }
    const sz = this._estimateAudioBufferBytes(buf);
    this.decodedCache.set(key, buf);
    this._decodedCacheBytes = Math.max(0, this._decodedCacheBytes) + sz;
    while (this._decodedCacheBytes > this.maxDecodedCacheBytes && this.decodedCache.size > 1) {
      const oldKey = this.decodedCache.keys().next().value;
      const oldBuf = this.decodedCache.get(oldKey);
      this.decodedCache.delete(oldKey);
      this._decodedCacheBytes = Math.max(0, this._decodedCacheBytes - this._estimateAudioBufferBytes(oldBuf));
    }
  }

  async _loadAudioBuffer(pakEntryPath) {
    if (this._disposed || !pakEntryPath || !this.wasmClient) return null;
    const key = String(pakEntryPath).replace(/\\/g, '/').toLowerCase();
    if (this.decodedCache.has(key)) {
      const hit = this.decodedCache.get(key);
      this.decodedCache.delete(key);
      this.decodedCache.set(key, hit);
      return hit;
    }
    const failExp = this._failedAudioCache.get(key);
    if (failExp && Date.now() < failExp) return null;
    if (failExp) this._failedAudioCache.delete(key);
    if (this.inflightLoads.has(key)) {
      return this.inflightLoads.get(key);
    }

    const job = (async () => {
      try {
        const ctx = this.ensureContext();
        if (!ctx) return null;
        const { bankPath, selector } = splitFsbSubsoundSelector(pakEntryPath);
        let rawBytes = await this.wasmClient.readEntryBytesAsync(bankPath);
        if ((!rawBytes || rawBytes.byteLength < 24) && typeof this.wasmClient.locateAndMountMissingPaks === 'function') {
          try {
            await this.wasmClient.locateAndMountMissingPaks([bankPath]);
            rawBytes = await this.wasmClient.readEntryBytesAsync(bankPath);
          } catch {}
        }
        if (!rawBytes || rawBytes.byteLength < 24) {
          this._failedAudioCache.set(key, Date.now() + 15000);
          return null;
        }

        let audioBuf = null;
        if (isFmodFsbBytes(rawBytes)) {
          const parsed = parseFmodFsbHeader(rawBytes);
          let resolvedIdx = typeof selector === 'number' ? selector : 0;
          if (parsed && typeof selector === 'string') {
            const foundIdx = parsed.subsounds.findIndex((s) => s.name.toLowerCase() === selector.toLowerCase());
            resolvedIdx = foundIdx >= 0 ? foundIdx : 0;
          }
          const wasmFsb = typeof this.wasmClient?.decodeFsbBytes === 'function'
            ? this.wasmClient.decodeFsbBytes(rawBytes, resolvedIdx)
            : null;
          if (parsed) {
            const sub = parsed.subsounds[Math.max(0, Math.min(parsed.subsounds.length - 1, resolvedIdx))];
            this.lastFsbInfo = { path: bankPath, magic: parsed.magic, numSamples: parsed.numSamples, subsound: sub || null };
          }
          if (wasmFsb && wasmFsb.byteLength >= 16) {
            try {
              audioBuf = await ctx.decodeAudioData(wasmFsb.buffer.slice(wasmFsb.byteOffset, wasmFsb.byteOffset + wasmFsb.byteLength));
            } catch { audioBuf = null; }
          }
          if (!audioBuf) {
            const jsFsb = decodeFmodFsbSubsound(rawBytes, selector)?.bytes || null;
            if (jsFsb && jsFsb.byteLength >= 16) {
              audioBuf = await ctx.decodeAudioData(jsFsb.buffer.slice(jsFsb.byteOffset, jsFsb.byteOffset + jsFsb.byteLength));
            } else {
              return null;
            }
          }
        }

        const info = !audioBuf ? this.wasmClient.inspectOggFromPak?.(bankPath) : null;
        if (info?.valid) {
          this.lastOggInfo = { path: bankPath, ...info };
        }

        const copyBuf = !audioBuf ? rawBytes.buffer.slice(rawBytes.byteOffset, rawBytes.byteOffset + rawBytes.byteLength) : null;
        // Proactively decode MS-ADPCM (0x0002) or IMA-ADPCM (0x0011) WAV via CrySoundAion C++ WASM
        const isRiffWav = !audioBuf && rawBytes.byteLength >= 24 &&
          rawBytes[0] === 0x52 && rawBytes[1] === 0x49 && rawBytes[2] === 0x46 && rawBytes[3] === 0x46;
        const wavFmt = isRiffWav ? (rawBytes[20] | (rawBytes[21] << 8)) : 1;
        let triedAdpcm = false;
        if (isRiffWav && wavFmt !== 1 && this.wasmClient?.decodeWavAdpcmBytes) {
          triedAdpcm = true;
          const pcmWav = this.wasmClient.decodeWavAdpcmBytes(rawBytes);
          if (pcmWav?.byteLength >= 44) {
            try {
              audioBuf = await ctx.decodeAudioData(pcmWav.buffer.slice(pcmWav.byteOffset, pcmWav.byteOffset + pcmWav.byteLength));
            } catch { audioBuf = null; }
          }
        }
        if (!audioBuf) {
          try {
            audioBuf = await ctx.decodeAudioData(copyBuf);
          } catch (nativeErr) {
            if (isRiffWav && !triedAdpcm && this.wasmClient?.decodeWavAdpcmBytes) {
              const pcmWav = this.wasmClient.decodeWavAdpcmBytes(rawBytes);
              if (pcmWav?.byteLength >= 44) {
                audioBuf = await ctx.decodeAudioData(pcmWav.buffer.slice(pcmWav.byteOffset, pcmWav.byteOffset + pcmWav.byteLength));
              }
            }
            if (!audioBuf) throw nativeErr;
          }
        }
        if (!this._disposed) this._cacheDecodedAudio(key, audioBuf);
        this.decodedCount++;
        return audioBuf;
      } catch (err) {
        this._failedAudioCache.set(key, Date.now() + 15000);
        if (this._failedAudioCache.size > 512) {
          const oldest = this._failedAudioCache.keys().next().value;
          if (oldest !== undefined) this._failedAudioCache.delete(oldest);
        }
        console.warn(`[WebAudioSoundBridge] Decode skipped for ${pakEntryPath}:`, err?.message || err);
        return null;
      } finally {
        this.inflightLoads.delete(key);
      }
    })();

    this.inflightLoads.set(key, job);
    return job;
  }

  _updateListener(pos, forward, up) {
    const ctx = this.ctx;
    if (!ctx || !ctx.listener) return;
    const l = ctx.listener;
    if (l.positionX && typeof l.positionX.setValueAtTime === 'function') {
      const t = ctx.currentTime || 0;
      l.positionX.setValueAtTime(pos[0], t);
      l.positionY.setValueAtTime(pos[1], t);
      l.positionZ.setValueAtTime(pos[2], t);
      l.forwardX.setValueAtTime(forward[0], t);
      l.forwardY.setValueAtTime(forward[1], t);
      l.forwardZ.setValueAtTime(forward[2], t);
      l.upX.setValueAtTime(up[0], t);
      l.upY.setValueAtTime(up[1], t);
      l.upZ.setValueAtTime(up[2], t);
    } else if (typeof l.setPosition === 'function') {
      l.setPosition(pos[0], pos[1], pos[2]);
      if (typeof l.setOrientation === 'function') {
        l.setOrientation(forward[0], forward[1], forward[2], up[0], up[1], up[2]);
      }
    }
  }

  async _executePlay2D(cmd) {
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;
    const buf = await this._loadAudioBuffer(cmd.path);
    if (!buf || ctx.state !== 'running') return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = Boolean(cmd.loop);
    const gain = ctx.createGain();
    gain.gain.value = Math.max(0.0, Math.min(2.0, cmd.volume ?? 1.0));
    src.connect(gain);
    gain.connect(this._resolveBusForPath(cmd.path, cmd.bus));
    const entry = { src, gain, panner: null };
    if (src.loop) this._activeLoopVoices.add(entry);
    src.onended = () => {
      this._activeLoopVoices.delete(entry);
      try { src.disconnect?.(); gain.disconnect?.(); } catch {}
    };
    src.start(0);
  }

  async _executePlay3D(cmd) {
    const ctx = this.ensureContext();
    if (this._disposed || !ctx || ctx.state !== 'running') return;
    if (!Array.isArray(cmd.pos) || cmd.pos.length < 3) return this._executePlay2D(cmd);
    const buf = await this._loadAudioBuffer(cmd.path);
    if (this._disposed || !buf || ctx !== this.ctx || ctx.state !== 'running') return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = Boolean(cmd.loop);

    const panner = ctx.createPanner();
    panner.panningModel = 'equalpower';
    panner.distanceModel = 'inverse';
    panner.refDistance = Math.max(0.5, cmd.minDist || 2.0);
    panner.maxDistance = Math.max(panner.refDistance + 1.0, cmd.maxDist || 45.0);
    panner.rolloffFactor = 1.1;
    if (panner.positionX) {
      panner.positionX.value = cmd.pos[0];
      panner.positionY.value = cmd.pos[1];
      panner.positionZ.value = cmd.pos[2];
    } else if (typeof panner.setPosition === 'function') {
      panner.setPosition(cmd.pos[0], cmd.pos[1], cmd.pos[2]);
    }

    const gain = ctx.createGain();
    gain.gain.value = Math.max(0.0, Math.min(2.0, cmd.volume ?? 1.0));
    src.connect(panner);
    panner.connect(gain);
    gain.connect(this._resolveBusForPath(cmd.path, cmd.bus));
    const entry = { src, gain, panner };
    if (src.loop) this._activeLoopVoices.add(entry);
    src.onended = () => {
      this._activeLoopVoices.delete(entry);
      try { src.disconnect?.(); panner.disconnect?.(); gain.disconnect?.(); } catch {}
    };
    src.start(0);
  }

  async _executePlayMusic(cmd) {
    if (this._disposed || !this.isSupported() || !cmd?.path) return;
    if (!this.ctx || this.ctx.state !== 'running') {
      this.pendingMusicCmd = cmd;
      return;
    }
    const gen = ++this._musicGen;
    const ctx = this.ctx;
    const fadeSec = Math.max(0.05, Number(cmd.crossfadeSec) || 0.45);
    if (this.activeMusicSource && this._musicDeckFadeGain) {
      const prevSrc = this.activeMusicSource;
      const prevGain = this._musicDeckFadeGain;
      this.activeMusicSource = null;
      this._musicDeckFadeGain = null;
      const fadeRec = { src: prevSrc, gain: prevGain };
      this._fadingMusicSet.add(fadeRec);
      prevSrc.onended = () => {
        this._fadingMusicSet.delete(fadeRec);
        try { prevSrc.disconnect?.(); prevGain.disconnect?.(); } catch {}
      };
      try {
        const t = ctx.currentTime || 0;
        if (typeof prevGain.gain.cancelAndHoldAtTime === 'function') prevGain.gain.cancelAndHoldAtTime(t);
        else { prevGain.gain.cancelScheduledValues?.(t); prevGain.gain.setValueAtTime(prevGain.gain.value, t); }
        prevGain.gain.linearRampToValueAtTime?.(0.0, t + fadeSec);
        prevSrc.stop(t + fadeSec + 0.05);
      } catch {
        this._fadingMusicSet.delete(fadeRec);
        try { prevSrc.stop(0); prevSrc.disconnect?.(); prevGain.disconnect?.(); } catch {}
      }
    } else {
      this.stopMusic();
      this._musicGen = gen;
    }
    this.activeMusicPath = cmd.path;

    const buf = await this._loadAudioBuffer(cmd.path);
    if (this._disposed || gen !== this._musicGen || ctx !== this.ctx || ctx.state !== 'running' || !buf) {
      if (gen === this._musicGen && this.activeMusicPath === cmd.path && !this.activeMusicSource) {
        this.activeMusicPath = '';
      }
      return;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = Boolean(this.bgmLoop) && cmd.loop !== false;
    const targetVol = Math.max(0.0, Math.min(1.5, cmd.volume ?? 0.65));
    const gain = ctx.createGain();
    const now = ctx.currentTime || 0;
    if (fadeSec > 0.05 && typeof gain.gain.linearRampToValueAtTime === 'function') {
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(targetVol, now + fadeSec);
    } else {
      gain.gain.setValueAtTime(targetVol, now);
    }
    src.connect(gain);
    gain.connect(this.musicGain);
    src.start(0);
    this.activeMusicSource = src;
    this._musicDeckFadeGain = gain;
  }

  setMusicTheme(pakEntryPath, crossfadeSec = 2.0) {
    this.musicZoneThemePath = String(pakEntryPath || '');
    const fade = Math.max(0.2, Number(crossfadeSec) || this.musicCrossfadeSec || 2.0);
    if (this.musicActiveMood === 'peace' || this.musicActiveMood === 'explore') {
      if (this.musicZoneThemePath && this.activeMusicPath !== this.musicZoneThemePath) {
        this._executePlayMusic({ path: this.musicZoneThemePath, loop: true, crossfadeSec: fade }).catch(() => {});
      }
    }
  }

  registerMoodTrack(moodName, pakEntryPath) {
    if (!moodName || !pakEntryPath) return;
    this.musicMoodTracks.set(String(moodName).toLowerCase(), String(pakEntryPath));
  }

  triggerMood(moodName = 'combat', durationSec = 10.0, overridePath = null) {
    const mood = String(moodName || 'peace').toLowerCase();
    if ((mood === 'combat' || mood === 'battle') && !this.bgmBattle) return;
    const targetPath = overridePath
      || this.musicMoodTracks.get(mood)
      || (mood === 'peace' || mood === 'explore' ? this.musicZoneThemePath : '');
    if (!targetPath) return;
    this.musicActiveMood = mood;
    this.musicMoodRemainingSec = (mood === 'peace' || mood === 'explore') ? 0 : Math.max(1.0, Number(durationSec) || 10.0);
    if (this.activeMusicPath !== targetPath) {
      this._executePlayMusic({
        path: targetPath,
        loop: mood !== 'victory' && mood !== 'death',
        crossfadeSec: this.musicCrossfadeSec
      }).catch(() => {});
    }
  }

  updateMusicSystem(dtSec = 0) {
    if (this.musicActiveMood === 'peace' || this.musicActiveMood === 'explore') return;
    if (this.musicMoodRemainingSec <= 0) return;
    this.musicMoodRemainingSec -= Math.max(0, Number(dtSec) || 0);
    if (this.musicMoodRemainingSec <= 0) {
      this.musicMoodRemainingSec = 0;
      this.musicActiveMood = 'peace';
      if (this.musicZoneThemePath && this.activeMusicPath !== this.musicZoneThemePath) {
        this._executePlayMusic({ path: this.musicZoneThemePath, loop: true, crossfadeSec: this.musicCrossfadeSec }).catch(() => {});
      }
    }
  }

  stopMusic() {
    this._musicGen++;
    if (this.activeMusicSource) {
      try { this.activeMusicSource.stop(0); this.activeMusicSource.disconnect?.(); } catch {}
      this.activeMusicSource = null;
    }
    if (this._musicDeckFadeGain) {
      try { this._musicDeckFadeGain.disconnect?.(); } catch {}
      this._musicDeckFadeGain = null;
    }
    for (const rec of this._fadingMusicSet) {
      try { rec.src?.stop(0); rec.src?.disconnect?.(); rec.gain?.disconnect?.(); } catch {}
    }
    this._fadingMusicSet.clear();
    this.activeMusicPath = '';
  }

  drainWasmCommands() {
    if (!this.wasmClient || !this.wasmClient.initialized) return;
    const cmds = this.wasmClient.pollSoundCommands();
    if (!cmds || cmds.length === 0) return;

    for (const cmd of cmds) {
      switch (cmd.type) {
        case 1: // PLAY_2D
          this._executePlay2D(cmd).catch(() => {});
          break;
        case 2: // PLAY_3D
          this._executePlay3D(cmd).catch(() => {});
          break;
        case 3: // PLAY_MUSIC
          this._executePlayMusic(cmd).catch(() => {});
          break;
        case 5: // STOP_MUSIC
          this.pendingMusicCmd = null;
          this.stopMusic();
          break;
        case 6: // SET_LISTENER
          this._updateListener(cmd.pos, cmd.forward, cmd.up);
          break;
        case 7: // SET_VOLUMES
          if (Array.isArray(cmd.pos) && cmd.pos.length >= 3) {
            this.masterVolume = cmd.pos[0];
            this.sfxVolume = cmd.pos[1];
            this.musicVolume = cmd.pos[2];
            this._applyGainValues();
          }
          break;
        default:
          break;
      }
    }
  }

  dispose() {
    this._disposed = true;
    this.pendingMusicCmd = null;
    this.stopAmbientSpots();
    this.stopMusic();
    for (const v of this._activeLoopVoices) {
      try { v.src?.stop(0); v.src?.disconnect?.(); v.panner?.disconnect?.(); v.gain?.disconnect?.(); } catch {}
    }
    this._activeLoopVoices.clear();
    this.decodedCache.clear();
    this._decodedCacheBytes = 0;
    this._failedAudioCache.clear();
    this.inflightLoads.clear();
    if (this._onVisibilityChange && typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', this._onVisibilityChange);
      this._onVisibilityChange = null;
    }
    if (this.ctx) {
      try { this.ctx.close?.()?.catch?.(() => {}); } catch {}
      this.ctx = null;
      this.masterGain = this.sfxGain = this.envGain = this.uiGain = this.npcGain = this.sysGain = this.musicGain = null;
    }
  }

  async _playPakOneShotAsync(candidates, volume = 0.42, bus = 'sfx', pitchJitter = 0.05) {
    if (this._disposed || this.muted || !this.isSupported() || !this.wasmClient?.initialized) return false;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return false;
    const list = Array.isArray(candidates) ? candidates.filter(Boolean) : [candidates].filter(Boolean);
    if (list.length === 0) return false;
    try {
      await this.wasmClient.locateAndMountMissingPaks?.(list);
    } catch { }
    for (const p of list) {
      const buf = await this._decodePakAudioBuffer(p);
      if (!buf || this._disposed || !this.ctx || this.ctx.state !== 'running') continue;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      if (pitchJitter > 0) src.playbackRate.value = 1.0 + (Math.random() * 2 - 1) * pitchJitter;
      const gain = this.ctx.createGain();
      gain.gain.value = Math.max(0.02, Math.min(1.0, Number(volume) || 0.4));
      src.connect(gain);
      gain.connect(this._resolveBusForPath(p, bus));
      src.start(0);
      return true;
    }
    return false;
  }

  playFootstep(surface = 'grass', volume = 0.26) {
    if (this._disposed || this.muted || !this.isSupported()) return;
    if (!this.ctx || this.ctx.state !== 'running') return;
    const vIdx = ((this._stepVarIdx = ((this._stepVarIdx || 0) + 1) % 2) + 1);
    const vStr = `0${vIdx}`;
    const map = {
      grass: [`sounds/step/foot_2leg_medium_grass_${vStr}.ogg`, 'sounds/step/foot_2leg_medium_grass_01.ogg'],
      dirt: ['sounds/step/foot_2leg_medium_dirt_01.ogg', `sounds/step/foot_2leg_heavy_dirt_${vStr}.ogg`],
      stone_marble: ['sounds/step/foot_2leg_medium_stone_marble_01.ogg', `sounds/step/foot_2leg_small_stone_marble_${vStr}.ogg`],
      wood: [`sounds/step/foot_2leg_medium_wood_${vStr}.ogg`, 'sounds/step/foot_2leg_medium_wood_01.ogg'],
      sand: [`sounds/step/foot_2leg_medium_sand_${vStr}.ogg`, 'sounds/step/foot_2leg_medium_sand_01.ogg'],
      under_water: ['sounds/step/foot_2leg_medium_under_water_01.ogg', 'sounds/step/foot_2leg_small_under_water.ogg']
    };
    const cands = map[surface] || map.grass;
    this._playPakOneShotAsync(cands, volume, 'sfx', 0.06).catch(() => {});
  }

  playWingDeploy(volume = 0.42) {
    if (this._disposed || this.muted || !this.isSupported()) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;
    const cands = ['sounds/item/item_acc_wing.ogg', 'sounds/ui/button_fly_a.ogg'];
    this._playPakOneShotAsync(cands, volume, 'sfx', 0.04).catch(() => {});
  }

  playGatherSfx(phase = 'tick', kind = 'herb', gender = 1) {
    if (this._disposed || this.muted || !this.isSupported()) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;
    const isFemale = Number(gender) !== 0;
    const vDir = isFemale ? 'sounds/voice/voice_female/lf_social' : 'sounds/voice/voice_male/lm_social';
    let cands;
    if (phase === 'success') {
      cands = [`${vDir}/gathering_succ.ogg`, 'sounds/ui/alert_item_a.ogg'];
    } else if (phase === 'fail') {
      cands = [`${vDir}/gathering_fail.ogg`, 'sounds/ui/alert_drop_item_a.ogg'];
    } else if (kind === 'mine') {
      cands = ['sounds/motion/mine_gathering1.ogg', 'sounds/motion/herb_gathering1.ogg'];
    } else if (kind === 'axe') {
      cands = ['sounds/motion/axe_gathering1.ogg', 'sounds/motion/herb_gathering1.ogg'];
    } else {
      cands = ['sounds/motion/herb_gathering1.ogg', 'sounds/motion/mine_gathering1.ogg'];
    }
    this._playPakOneShotAsync(cands, phase === 'tick' ? 0.34 : 0.46, 'sfx', 0.05).catch(() => {});
  }

  playWaterSplash(volume = 0.34, isStroke = false) {
    if (this._disposed || this.muted || !this.isSupported()) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;
    const cands = isStroke
      ? ['sounds/ambient/ambient_water_move.ogg', 'sounds/step/foot_2leg_medium_under_water_01.ogg']
      : ['sounds/step/foot_2leg_medium_under_water_01.ogg', 'sounds/step/foot_2leg_small_under_water.ogg', 'sounds/ambient/ambient_water_move.ogg'];
    this._playPakOneShotAsync(cands, volume, 'sfx', 0.08).catch(() => {});
  }

  playUiSfx(eventKey = 'click', volume = 0.36) {
    if (this._disposed || this.muted || !this.isSupported()) return false;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return false;
    const cands = UI_PAK_SFX[eventKey] || UI_PAK_SFX.click;
    if (!cands || cands.length === 0) return false;
    this._playPakOneShotAsync(cands, volume, 'ui', 0.0).catch(() => {});
    return true;
  }

  playLevelUpFanfare(volume = 0.68) {
    if (this._disposed || this.muted || !this.isSupported()) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;
    const cands = ['sounds/effect/levelup.ogg', 'sounds/ui/alert_levelup_a.ogg'];
    this._playPakOneShotAsync(cands, volume, 'sys', 0.0).then((ok) => {
      if (!ok) this._playSynthCueFallback('heal');
    }).catch(() => this._playSynthCueFallback('heal'));
  }

  playCombatCue(category = 'melee', weaponToken = '', isCrit = false) {
    if (this.muted || !this.isSupported()) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;
    const w = String(weaponToken || '').toLowerCase();
    const v15 = `0${((this._atkVarIdx = ((this._atkVarIdx || 0) + 1) % 5) + 1)}`;
    const v13 = `0${((this._atkVarIdx % 3) + 1)}`;
    const pakCands = [];
    if (category === 'melee' || category === 'ranged' || category === 'attack') {
      if (isCrit) {
        if (/gauntlet|brawler|fist/.test(w)) pakCands.push('sounds/attack/attack_gauntlet_hit_critical.ogg');
        else if (/2hsword|greatsword/.test(w)) pakCands.push('sounds/attack/attack_2hsword_normal_critical.ogg');
        else if (/dagger/.test(w)) pakCands.push('sounds/attack/attack_dagger_normal_critical.ogg');
        else if (/mace/.test(w)) pakCands.push('sounds/attack/attack_mace_normal_critical.ogg');
        else if (/polearm/.test(w)) pakCands.push('sounds/attack/attack_polearm_normal_critical.ogg');
        else if (/staff/.test(w)) pakCands.push('sounds/attack/attack_staff_normal_critical.ogg');
        else if (/bow/.test(w)) pakCands.push('sounds/attack/attack_bow_normal_critical.ogg');
        else if (/orb/.test(w)) pakCands.push('sounds/attack/attack_orb_normal_critical.ogg');
        else if (/book/.test(w)) pakCands.push('sounds/attack/attack_book_normal_critical.ogg');
        else if (/2hblade|dmsword|runeblade/.test(w)) pakCands.push('sounds/attack/attack_dmsword_hit_critical.ogg');
        else pakCands.push('sounds/attack/attack_sword_normal_critical.ogg');
      }
      if (/gauntlet|brawler|fist/.test(w)) pakCands.push(`sounds/attack/attack_gauntlet_hit_${v15}.ogg`, 'sounds/attack/attack_gauntlet_hit_01.ogg');
      else if (/2hblade|runeblade|dmsword/.test(w)) pakCands.push(`sounds/attack/attack_2hblade_hit_${v13}.ogg`, `sounds/attack/attack_dmsword_hit_${v15}.ogg`);
      else if (/2hsword|greatsword/.test(w)) pakCands.push('sounds/attack/attack_2hsword_normal_m.ogg', 'sounds/attack/attack_2hsword_metal_01.ogg');
      else if (/dagger/.test(w)) pakCands.push('sounds/attack/attack_dagger_normal_m.ogg', 'sounds/attack/attack_dagger_metal_01.ogg');
      else if (/mace/.test(w)) pakCands.push('sounds/attack/attack_mace_normal_m.ogg');
      else if (/polearm/.test(w)) pakCands.push('sounds/attack/attack_polearm_normal_m.ogg');
      else if (/staff/.test(w)) pakCands.push('sounds/attack/attack_staff_normal_m.ogg');
      else if (/bow/.test(w)) pakCands.push('sounds/attack/attack_bow_normal_m.ogg');
      else if (/gun/.test(w)) pakCands.push('sounds/attack/attack_gun_hit_01.ogg', 'sounds/attack/attack_gun_normal_m.ogg');
      else if (/cannon/.test(w)) pakCands.push('sounds/attack/attack_cannon_hit_01.ogg');
      else if (/orb/.test(w)) pakCands.push('sounds/attack/attack_orb_normal_m.ogg');
      else if (/book/.test(w)) pakCands.push('sounds/attack/attack_book_normal_m.ogg');
      else if (/sword/.test(w)) pakCands.push('sounds/attack/attack_sword_normal_m.ogg', 'sounds/attack/attack_sword_normal_m1.ogg');
      else pakCands.push(`sounds/attack/attack_barehand_hit_var${v15}.ogg`, 'sounds/attack/attack_default_case1.ogg');
    } else {
      const fxCands = resolveSkillEffectPakCandidates(category, w);
      if (fxCands.length > 0) pakCands.push(...fxCands);
    }
    if (pakCands.length > 0 && this.wasmClient?.initialized) {
      this._playPakOneShotAsync(pakCands, isCrit ? 0.56 : 0.44, 'sfx', 0.05).then((ok) => {
        if (!ok) this._playSynthCueFallback(category);
      }).catch(() => this._playSynthCueFallback(category));
      return;
    }
    this._playSynthCueFallback(category);
  }

  _playSynthCueFallback(category = 'melee') {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const map = {
        melee: [195, 78, 0.11, 'triangle', 0.12],
        ranged: [680, 260, 0.09, 'sine', 0.10],
        magic: [420, 760, 0.18, 'sine', 0.11],
        heal: [520, 880, 0.24, 'sine', 0.11],
        teleport: [340, 980, 0.32, 'sine', 0.12],
        skill: [260, 520, 0.15, 'triangle', 0.12]
      };
      const [f0, f1, dur, type, vol] = map[category] || map.melee;
      osc.type = type;
      osc.frequency.setValueAtTime(f0, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, f1), now + dur);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(vol, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(gain);
      gain.connect(this.sfxGain || this.masterGain);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    } catch { }
  }

  getStatusSummary() {
    const state = this.ctx ? this.ctx.state : (this.isSupported() ? 'standby' : 'unsupported');
    return {
      state,
      muted: this.muted,
      decodedCount: this.decodedCount,
      activeAmbientCount: this.activeAmbientMap.size,
      totalAmbientSpots: this.allAmbientSpots.length,
      buses: ['master', 'sfx', 'env', 'ui', 'npc', 'sys', 'music'],
      activeMusicPath: this.activeMusicPath || (this.pendingMusicCmd?.path || ''),
      lastOggInfo: this.lastOggInfo,
      lastFsbInfo: this.lastFsbInfo
    };
  }
}
