// public/js/audio/WebAudioSoundBridge.js
// Native Browser Web Audio API + 3D Spatial Panner backend replacing fmodex64 for CrySoundSystem WASM.

export class WebAudioSoundBridge {
  constructor(wasmClient, options = {}) {
    this.wasmClient = wasmClient;
    this.ctx = null;
    this.masterGain = null;
    this.sfxGain = null;
    this.musicGain = null;
    this.decodedCache = new Map();
    this.inflightLoads = new Map();
    this.activeMusicSource = null;
    this.activeMusicPath = '';
    this.pendingMusicCmd = null;
    this.activeAmbientSources = [];
    this.pendingAmbientSpots = [];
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
    this._fadingOutMusicSource = null;
    this._fadingOutMusicGain = null;
  }

  isSupported() {
    return typeof window !== 'undefined' && Boolean(window.AudioContext || window.webkitAudioContext);
  }

  ensureContext() {
    if (this.ctx) return this.ctx;
    if (!this.isSupported()) return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.sfxGain = this.ctx.createGain();
    this.envGain = this.ctx.createGain();
    this.musicGain = this.ctx.createGain();
    this.sfxGain.connect(this.masterGain);
    this.envGain.connect(this.masterGain);
    this.musicGain.connect(this.masterGain);
    this.masterGain.connect(this.ctx.destination);
    this._applyGainValues();
    return this.ctx;
  }

  _applyGainValues() {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime || 0;
    const targetMaster = this.muted ? 0.0 : Math.max(0.0, Math.min(1.0, this.masterVolume));
    this.masterGain.gain.setValueAtTime(targetMaster, now);
    this.sfxGain.gain.setValueAtTime(Math.max(0.0, Math.min(1.0, this.sfxVolume)), now);
    if (this.envGain) {
      this.envGain.gain.setValueAtTime(Math.max(0.0, Math.min(1.0, this.envVolume ?? 0.8)), now);
    }
    this.musicGain.gain.setValueAtTime(this.bgmMuted ? 0.0 : Math.max(0.0, Math.min(1.0, this.musicVolume)), now);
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
    for (const src of this.activeAmbientSources) {
      try { src.stop(0); } catch {}
    }
    this.activeAmbientSources = [];
    this.pendingAmbientSpots = [];
  }

  async setSceneAmbientSpots(spots = []) {
    this.stopAmbientSpots();
    const list = Array.isArray(spots) ? spots.slice(0, 4) : [];
    if (list.length === 0 || !this.isSupported()) return;
    if (!this.ctx || this.ctx.state !== 'running') {
      this.pendingAmbientSpots = list;
      return;
    }
    const ctx = this.ctx;
    for (const sp of list) {
      if (!sp?.path) continue;
      const buf = await this._loadAudioBuffer(sp.path);
      if (!buf || ctx.state !== 'running') continue;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = sp.loop !== false;
      const gain = ctx.createGain();
      gain.gain.value = Math.max(0.02, Math.min(0.6, sp.volume ?? 0.25));
      src.connect(gain);
      gain.connect(this.envGain || this.sfxGain);
      src.start(0);
      this.activeAmbientSources.push(src);
    }
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    this._applyGainValues();
    if (!this.muted) {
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

  async _loadAudioBuffer(pakEntryPath) {
    if (!pakEntryPath || !this.wasmClient) return null;
    const key = pakEntryPath.toLowerCase();
    if (this.decodedCache.has(key)) {
      return this.decodedCache.get(key);
    }
    if (this.inflightLoads.has(key)) {
      return this.inflightLoads.get(key);
    }

    const job = (async () => {
      try {
        const ctx = this.ensureContext();
        if (!ctx) return null;
        let rawBytes = await this.wasmClient.readEntryBytesAsync(pakEntryPath);
        if ((!rawBytes || rawBytes.byteLength < 64) && typeof this.wasmClient.locateAndMountMissingPaks === 'function') {
          try {
            await this.wasmClient.locateAndMountMissingPaks([pakEntryPath]);
            rawBytes = await this.wasmClient.readEntryBytesAsync(pakEntryPath);
          } catch {}
        }
        if (!rawBytes || rawBytes.byteLength < 64) return null;

        const info = this.wasmClient.inspectOggFromPak(pakEntryPath);
        if (info?.valid) {
          this.lastOggInfo = { path: pakEntryPath, ...info };
        }

        const copyBuf = rawBytes.buffer.slice(rawBytes.byteOffset, rawBytes.byteOffset + rawBytes.byteLength);
        let audioBuf = null;
        // Proactively decode MS-ADPCM (0x0002) or IMA-ADPCM (0x0011) WAV via CrySoundAion C++ WASM
        const isRiffWav = rawBytes.byteLength >= 24 &&
          rawBytes[0] === 0x52 && rawBytes[1] === 0x49 && rawBytes[2] === 0x46 && rawBytes[3] === 0x46;
        const wavFmt = isRiffWav ? (rawBytes[20] | (rawBytes[21] << 8)) : 1;
        if (isRiffWav && wavFmt !== 1 && this.wasmClient?.decodeWavAdpcmBytes) {
          const pcmWav = this.wasmClient.decodeWavAdpcmBytes(rawBytes);
          if (pcmWav?.byteLength >= 44) {
            audioBuf = await ctx.decodeAudioData(pcmWav.buffer.slice(pcmWav.byteOffset, pcmWav.byteOffset + pcmWav.byteLength));
          }
        }
        if (!audioBuf) {
          try {
            audioBuf = await ctx.decodeAudioData(copyBuf);
          } catch (nativeErr) {
            if (isRiffWav && this.wasmClient?.decodeWavAdpcmBytes) {
              const pcmWav = this.wasmClient.decodeWavAdpcmBytes(rawBytes);
              if (pcmWav?.byteLength >= 44) {
                audioBuf = await ctx.decodeAudioData(pcmWav.buffer.slice(pcmWav.byteOffset, pcmWav.byteOffset + pcmWav.byteLength));
              }
            }
            if (!audioBuf) throw nativeErr;
          }
        }
        this.decodedCache.set(key, audioBuf);
        this.decodedCount++;
        return audioBuf;
      } catch (err) {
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
    gain.connect(this.sfxGain);
    src.start(0);
  }

  async _executePlay3D(cmd) {
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;
    const buf = await this._loadAudioBuffer(cmd.path);
    if (!buf || ctx.state !== 'running') return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = Boolean(cmd.loop);

    const panner = ctx.createPanner();
    panner.panningModel = 'equalpower';
    panner.distanceModel = 'inverse';
    panner.refDistance = Math.max(0.5, cmd.minDist || 2.0);
    panner.maxDistance = Math.max(panner.refDistance + 1.0, cmd.maxDist || 45.0);
    panner.rolloffFactor = 1.1;
    panner.positionX.value = cmd.pos[0];
    panner.positionY.value = cmd.pos[1];
    panner.positionZ.value = cmd.pos[2];

    const gain = ctx.createGain();
    gain.gain.value = Math.max(0.0, Math.min(2.0, cmd.volume ?? 1.0));
    src.connect(panner);
    panner.connect(gain);
    gain.connect(this.sfxGain);
    src.start(0);
  }

  async _executePlayMusic(cmd) {
    if (!this.isSupported()) return;
    if (!this.ctx || this.ctx.state !== 'running') {
      this.pendingMusicCmd = cmd;
      return;
    }
    const ctx = this.ctx;
    const fadeSec = Math.max(0.05, Number(cmd.crossfadeSec) || 0.45);
    if (this.activeMusicSource && this._musicDeckFadeGain) {
      const prevSrc = this.activeMusicSource;
      const prevGain = this._musicDeckFadeGain;
      this.activeMusicSource = null;
      this._musicDeckFadeGain = null;
      try {
        const t = ctx.currentTime || 0;
        prevGain.gain.cancelScheduledValues(t);
        prevGain.gain.setValueAtTime(prevGain.gain.value, t);
        prevGain.gain.linearRampToValueAtTime(0.0, t + fadeSec);
        prevSrc.stop(t + fadeSec + 0.05);
      } catch {
        try { prevSrc.stop(0); } catch {}
      }
    } else {
      this.stopMusic();
    }

    const buf = await this._loadAudioBuffer(cmd.path);
    if (!buf || ctx.state !== 'running') return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = cmd.loop !== false;
    const targetVol = Math.max(0.0, Math.min(1.5, cmd.volume ?? 0.65));
    const gain = ctx.createGain();
    const now = ctx.currentTime || 0;
    gain.gain.setValueAtTime(fadeSec > 0.5 ? 0.001 : targetVol, now);
    if (fadeSec > 0.5) {
      gain.gain.linearRampToValueAtTime(targetVol, now + fadeSec);
    }
    src.connect(gain);
    gain.connect(this.musicGain);
    src.start(0);
    this.activeMusicSource = src;
    this._musicDeckFadeGain = gain;
    this.activeMusicPath = cmd.path;
  }

  setMusicTheme(pakEntryPath, crossfadeSec = 2.0) {
    this.musicZoneThemePath = String(pakEntryPath || '');
    this.musicCrossfadeSec = Math.max(0.2, Number(crossfadeSec) || 2.0);
    if (this.musicActiveMood === 'peace' || this.musicActiveMood === 'explore') {
      if (this.musicZoneThemePath && this.activeMusicPath !== this.musicZoneThemePath) {
        this._executePlayMusic({ path: this.musicZoneThemePath, loop: true, crossfadeSec: this.musicCrossfadeSec }).catch(() => {});
      }
    }
  }

  registerMoodTrack(moodName, pakEntryPath) {
    if (!moodName || !pakEntryPath) return;
    this.musicMoodTracks.set(String(moodName).toLowerCase(), String(pakEntryPath));
  }

  triggerMood(moodName = 'combat', durationSec = 10.0, overridePath = null) {
    const mood = String(moodName || 'peace').toLowerCase();
    this.musicActiveMood = mood;
    this.musicMoodRemainingSec = (mood === 'peace' || mood === 'explore') ? 0 : Math.max(1.0, Number(durationSec) || 10.0);
    const targetPath = overridePath
      || this.musicMoodTracks.get(mood)
      || (mood === 'peace' || mood === 'explore' ? this.musicZoneThemePath : '');
    if (targetPath && this.activeMusicPath !== targetPath) {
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
    if (this.activeMusicSource) {
      try { this.activeMusicSource.stop(0); } catch {}
      this.activeMusicSource = null;
    }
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
          this.masterVolume = cmd.pos[0];
          this.sfxVolume = cmd.pos[1];
          this.musicVolume = cmd.pos[2];
          this._applyGainValues();
          break;
        default:
          break;
      }
    }
  }

  getStatusSummary() {
    const state = this.ctx ? this.ctx.state : (this.isSupported() ? 'standby' : 'unsupported');
    return {
      state,
      muted: this.muted,
      decodedCount: this.decodedCount,
      activeMusicPath: this.activeMusicPath || (this.pendingMusicCmd?.path || ''),
      lastOggInfo: this.lastOggInfo
    };
  }
}
