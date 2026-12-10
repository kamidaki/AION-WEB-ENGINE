// frontend/js/wasm/WasmMediaBridge.js
// CryFont FreeType atlas, CryInput, CrySound/OGG/ADPCM, CryScript Lua/CVar & CryMovie cutscene bridge.

export const wasmMediaMethods = {
  async loadFontFromPakAsync(virtualPath = 'aionatreia.ttf') {
    if (!this.initialized || !virtualPath) return { ok: false };
    if (!(await this.ensureEntryAvailable(virtualPath))) return { ok: false };
    const m = this.module;
    const ok = Boolean(this._withCStr(virtualPath, (p) => m._aion_font_load_from_pak(p)));
    return {
      ok,
      fontName: m.UTF8ToString(m._aion_font_get_loaded_name()),
      familyName: m.UTF8ToString(m._aion_font_get_family_name()),
      glyphCount: m._aion_font_get_glyph_count()
    };
  },

  renderTextRgba(text, pixelHeight = 28, rgbaColor = 0xE6F4FFFF) {
    if (!this.initialized || !text) return null;
    const m = this.module;
    const ok = this._withCStr(text, (tp) => m._aion_font_render_text_rgba(tp, pixelHeight >>> 0, rgbaColor >>> 0));
    if (!ok) return null;
    const width = m._aion_font_get_width();
    const height = m._aion_font_get_height();
    const size = m._aion_font_get_rgba_size();
    const ptr = m._aion_font_get_rgba_ptr();
    if (!ptr || size === 0 || width === 0 || height === 0) return null;
    return {
      text,
      width,
      height,
      bcFormat: 0,
      rgbaData: new Uint8Array(m.HEAPU8.buffer, ptr, size).slice()
    };
  },

  fontAtlasReset() {
    if (!this.initialized || typeof this.module._aion_font_atlas_reset !== 'function') return;
    this.module._aion_font_atlas_reset();
  },

  fontAtlasGetVersion() {
    if (!this.initialized || typeof this.module._aion_font_atlas_get_version !== 'function') return 0;
    return this.module._aion_font_atlas_get_version() >>> 0;
  },

  fontAtlasGetTextureData() {
    if (!this.initialized || typeof this.module._aion_font_atlas_get_rgba_ptr !== 'function') return null;
    const m = this.module;
    const ptr = m._aion_font_atlas_get_rgba_ptr() >>> 0;
    const width = m._aion_font_atlas_get_width() >>> 0;
    const height = m._aion_font_atlas_get_height() >>> 0;
    const version = m._aion_font_atlas_get_version() >>> 0;
    if (!ptr || !width || !height) return null;
    const byteLen = width * height * 4;
    return {
      width,
      height,
      version,
      glyphCount: typeof m._aion_font_atlas_get_glyph_count === 'function' ? (m._aion_font_atlas_get_glyph_count() >>> 0) : 0,
      rgba: new Uint8Array(m.HEAPU8.buffer, ptr, byteLen).slice()
    };
  },

  fontAtlasLayoutText(text, pixelHeight = 28) {
    if (!this.initialized || !text || typeof this.module._aion_font_atlas_layout_text_json !== 'function') return null;
    return this._withCStr(String(text), (tp) =>
      this._parseWasmJsonPtr(this.module._aion_font_atlas_layout_text_json(tp, pixelHeight >>> 0), null));
  },

  feedKeyEvent(domCode, pressed, modifiers = 0) {
    if (!this.initialized || !domCode) return;
    this._withCStr(domCode, (cp) => this.module._aion_input_key_event(cp, pressed ? 1 : 0, modifiers | 0));
  },

  feedMouseMove(dx, dy, absX, absY) {
    if (!this.initialized) return;
    this.module._aion_input_mouse_move(dx || 0, dy || 0, absX || 0, absY || 0);
  },

  feedMouseButton(button, pressed, modifiers = 0) {
    if (!this.initialized) return;
    this.module._aion_input_mouse_button(button | 0, pressed ? 1 : 0, modifiers | 0);
  },

  feedMouseWheel(deltaZ) {
    if (!this.initialized) return;
    this.module._aion_input_mouse_wheel(deltaZ || 0);
  },

  feedGamepadState(lx, ly, rx, ry, buttonsMask = 0) {
    if (!this.initialized) return;
    this.module._aion_input_gamepad(lx || 0, ly || 0, rx || 0, ry || 0, buttonsMask >>> 0);
  },

  updateInput(hasFocus = true) {
    if (!this.initialized) return { actionMask: 0, moveX: 0, moveZ: 0, summary: 'IDLE', eventCount: 0 };
    const m = this.module;
    m._aion_input_update(hasFocus ? 1 : 0);
    return {
      actionMask: m._aion_input_get_action_mask(),
      moveX: m._aion_input_get_move_axis(0),
      moveZ: m._aion_input_get_move_axis(1),
      eventCount: m._aion_input_get_event_count(),
      summary: m.UTF8ToString(m._aion_input_get_action_summary())
    };
  },

  clearInput() {
    if (this.initialized) this.module._aion_input_clear();
  },

  async inspectOggFromPakAsync(virtualPath) {
    if (!this.initialized || !virtualPath) return { valid: false };
    if (!(await this.ensureEntryAvailable(virtualPath))) return { valid: false };
    const m = this.module;
    const valid = Boolean(this._withCStr(virtualPath, (p) => m._aion_sound_inspect_ogg_from_pak(p)));
    return {
      valid,
      sampleRate: m._aion_sound_get_ogg_sample_rate(),
      channels: m._aion_sound_get_ogg_channels(),
      bitrate: m._aion_sound_get_ogg_bitrate()
    };
  },

  inspectOggFromPak(virtualPath) {
    if (!this.initialized || !virtualPath) return { valid: false };
    const m = this.module;
    const valid = Boolean(this._withCStr(virtualPath, (p) => m._aion_sound_inspect_ogg_from_pak(p)));
    return {
      valid,
      sampleRate: m._aion_sound_get_ogg_sample_rate(),
      channels: m._aion_sound_get_ogg_channels(),
      bitrate: m._aion_sound_get_ogg_bitrate()
    };
  },

  playSound2D(pakEntryPath, volume = 0.85, loop = false) {
    if (!this.initialized || !pakEntryPath) return -1;
    return this._withCStr(pakEntryPath, (p) => this.module._aion_sound_play_2d(p, volume, loop ? 1 : 0));
  },

  playSound3D(pakEntryPath, pos = [0, 0, 0], volume = 0.9, loop = false, minDist = 2.0, maxDist = 45.0) {
    if (!this.initialized || !pakEntryPath) return -1;
    return this._withCStr(pakEntryPath, (p) =>
      this.module._aion_sound_play_3d(p, pos[0], pos[1], pos[2], volume, loop ? 1 : 0, minDist, maxDist)
    );
  },

  playMusic(pakEntryPath, volume = 0.55, loop = true) {
    if (!this.initialized || !pakEntryPath) return -1;
    return this._withCStr(pakEntryPath, (p) => this.module._aion_sound_play_music(p, volume, loop ? 1 : 0));
  },

  stopMusic() {
    if (this.initialized) this.module._aion_sound_stop_music();
  },

  setAudioListener(pos, forward, up) {
    if (!this.initialized) return;
    this.module._aion_sound_set_listener(
      pos[0], pos[1], pos[2],
      forward[0], forward[1], forward[2],
      up[0], up[1], up[2]
    );
  },

  setAudioVolumes(master, sfx, music) {
    if (this.initialized) this.module._aion_sound_set_volumes(master, sfx, music);
  },

  pollSoundCommands() {
    if (!this.initialized) return [];
    const m = this.module;
    const count = m._aion_sound_poll_cmd_count();
    if (!count) return [];
    const cmds = [];
    for (let i = 0; i < count; i++) {
      cmds.push({
        type: m._aion_sound_get_cmd_type(i),
        channelId: m._aion_sound_get_cmd_channel(i),
        loop: Boolean(m._aion_sound_get_cmd_loop(i)),
        path: m.UTF8ToString(m._aion_sound_get_cmd_path(i)),
        pos: [m._aion_sound_get_cmd_float(i, 0), m._aion_sound_get_cmd_float(i, 1), m._aion_sound_get_cmd_float(i, 2)],
        forward: [m._aion_sound_get_cmd_float(i, 3), m._aion_sound_get_cmd_float(i, 4), m._aion_sound_get_cmd_float(i, 5)],
        up: [m._aion_sound_get_cmd_float(i, 6), m._aion_sound_get_cmd_float(i, 7), m._aion_sound_get_cmd_float(i, 8)],
        volume: m._aion_sound_get_cmd_float(i, 9),
        minDist: m._aion_sound_get_cmd_float(i, 10),
        maxDist: m._aion_sound_get_cmd_float(i, 11)
      });
    }
    m._aion_sound_clear_cmds();
    return cmds;
  },

  decodeWavAdpcmBytes(rawBytes) {
    if (!this.initialized || !rawBytes || typeof this.module._aion_sound_decode_wav_adpcm !== 'function') return null;
    const bytes = rawBytes instanceof Uint8Array
      ? rawBytes
      : (rawBytes instanceof ArrayBuffer ? new Uint8Array(rawBytes) : null);
    if (!bytes || bytes.byteLength < 44) return null;
    const m = this.module;
    const ptr = m._malloc(bytes.byteLength);
    try {
      m.HEAPU8.set(bytes, ptr);
      if (!m._aion_sound_decode_wav_adpcm(ptr, bytes.byteLength >>> 0)) return null;
      const outPtr = m._aion_sound_get_decoded_wav_ptr() >>> 0;
      const outLen = m._aion_sound_get_decoded_wav_size() >>> 0;
      if (!outPtr || outLen < 44) return null;
      return m.HEAPU8.slice(outPtr, outPtr + outLen);
    } finally {
      m._free(ptr);
    }
  },

  decodeFsbBytes(rawBytes, subsoundIndex = 0) {
    if (!this.initialized || !rawBytes || typeof this.module._aion_sound_decode_fsb !== 'function') return null;
    const bytes = rawBytes instanceof Uint8Array
      ? rawBytes
      : (rawBytes instanceof ArrayBuffer ? new Uint8Array(rawBytes) : null);
    if (!bytes || bytes.byteLength < 24) return null;
    const m = this.module;
    const ptr = m._malloc(bytes.byteLength);
    try {
      m.HEAPU8.set(bytes, ptr);
      if (!m._aion_sound_decode_fsb(ptr, bytes.byteLength >>> 0, subsoundIndex | 0)) return null;
      const outPtr = m._aion_sound_get_decoded_wav_ptr() >>> 0;
      const outLen = m._aion_sound_get_decoded_wav_size() >>> 0;
      if (!outPtr || outLen < 16) return null;
      return m.HEAPU8.slice(outPtr, outPtr + outLen);
    } finally {
      m._free(ptr);
    }
  },

  async decodeWavAdpcmFromPakAsync(virtualPath) {
    if (!this.initialized || !virtualPath || typeof this.module._aion_sound_decode_wav_adpcm_from_pak !== 'function') return null;
    if (!(await this.ensureEntryAvailable(virtualPath))) return null;
    const m = this.module;
    const ok = this._withCStr(virtualPath, (vp) => m._aion_sound_decode_wav_adpcm_from_pak(vp));
    if (!ok) return null;
    const outPtr = m._aion_sound_get_decoded_wav_ptr() >>> 0;
    const outLen = m._aion_sound_get_decoded_wav_size() >>> 0;
    if (!outPtr || outLen < 44) return null;
    return m.HEAPU8.slice(outPtr, outPtr + outLen);
  },

  evalLua(code) {
    if (!this.initialized || !code) return { ok: false, output: '', error: 'Not initialized', evalCount: 0 };
    const m = this.module;
    let ok = Boolean(this._withCStr(code, (cp) => m._aion_script_eval(cp)));
    let output = m.UTF8ToString(m._aion_script_get_output());
    let error = m.UTF8ToString(m._aion_script_get_error());
    if (!ok && !/^\s*(return|local|function|if|for|while|repeat|do)\b/i.test(code) && !code.includes('=') && !code.includes('\n')) {
      const exprOk = Boolean(this._withCStr(`return ${code}`, (cp) => m._aion_script_eval(cp)));
      if (exprOk) {
        ok = true;
        output = m.UTF8ToString(m._aion_script_get_output());
        error = '';
      }
    }
    return {
      ok,
      output,
      error,
      evalCount: m._aion_script_get_eval_count()
    };
  },

  async execLuaFromPakAsync(virtualPath) {
    if (!this.initialized || !virtualPath) return { ok: false };
    if (!(await this.ensureEntryAvailable(virtualPath))) return { ok: false };
    const m = this.module;
    const ok = Boolean(this._withCStr(virtualPath, (p) => m._aion_script_exec_pak_file(p)));
    return {
      ok,
      output: m.UTF8ToString(m._aion_script_get_output()),
      error: m.UTF8ToString(m._aion_script_get_error()),
      evalCount: m._aion_script_get_eval_count()
    };
  },

  getCVar(name) {
    if (!this.initialized || !name) return '';
    return this._withCStr(name, (np) => this.module.UTF8ToString(this.module._aion_script_get_cvar(np)));
  },

  // ---------- Fase 5: AION 0x80 Binary XML, External Materials & Strings.pak ----------

  movieReset() {
    if (this.initialized && typeof this.module._aion_movie_reset === 'function') this.module._aion_movie_reset();
  },

  movieIndexCatalog(virtualPath, isMovieCatalog = false) {
    if (!this.initialized || !virtualPath || typeof this.module._aion_movie_index_catalog !== 'function') return 0;
    return this._withCStr(String(virtualPath), (vp) => this.module._aion_movie_index_catalog(vp, isMovieCatalog ? 1 : 0) >>> 0);
  },

  movieGetCatalogCount() {
    if (!this.initialized || typeof this.module._aion_movie_get_catalog_count !== 'function') return 0;
    return this.module._aion_movie_get_catalog_count() >>> 0;
  },

  movieLookup(cutsceneId, isMovie = false) {
    if (!this.initialized || typeof this.module._aion_movie_lookup_json !== 'function') return null;
    const raw = this.module.UTF8ToString(this.module._aion_movie_lookup_json(cutsceneId >>> 0, isMovie ? 1 : 0));
    if (!raw) return null;
    try { return JSON.parse(raw); } catch { return null; }
  },

  movieLoadSeqFromPak(virtualPath) {
    if (!this.initialized || !virtualPath || typeof this.module._aion_movie_load_seq_from_pak !== 'function') return false;
    return this._withCStr(String(virtualPath), (vp) => Boolean(this.module._aion_movie_load_seq_from_pak(vp)));
  },

  movieLoadSeqBytes(seqName, bytes) {
    if (!this.initialized || !bytes || typeof this.module._aion_movie_load_seq_bytes !== 'function') return false;
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const m = this.module;
    const ptr = m._malloc(Math.max(1, u8.byteLength));
    try {
      if (u8.byteLength > 0) m.HEAPU8.set(u8, ptr);
      return this._withCStr(String(seqName || 'sequence.seq'), (np) => Boolean(m._aion_movie_load_seq_bytes(np, ptr, u8.byteLength >>> 0)));
    } finally {
      m._free(ptr);
    }
  },

  movieLoadSubtitlesFromPak(virtualPath) {
    if (!this.initialized || !virtualPath || typeof this.module._aion_movie_load_subtitles_from_pak !== 'function') return false;
    return this._withCStr(String(virtualPath), (vp) => Boolean(this.module._aion_movie_load_subtitles_from_pak(vp)));
  },

  movieLoadSubtitlesBytes(bytes) {
    if (!this.initialized || !bytes || typeof this.module._aion_movie_load_subtitles_bytes !== 'function') return false;
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const m = this.module;
    const ptr = m._malloc(Math.max(1, u8.byteLength));
    try {
      if (u8.byteLength > 0) m.HEAPU8.set(u8, ptr);
      return Boolean(m._aion_movie_load_subtitles_bytes(ptr, u8.byteLength >>> 0));
    } finally {
      m._free(ptr);
    }
  },

  moviePlay({ cutsceneId = 0, isMovie = false, objectId = 0, questId = 0, canSkip = true } = {}) {
    if (!this.initialized || typeof this.module._aion_movie_play !== 'function') return false;
    return Boolean(this.module._aion_movie_play(cutsceneId >>> 0, isMovie ? 1 : 0, objectId >>> 0, questId >>> 0, canSkip ? 1 : 0));
  },

  movieStop() {
    if (this.initialized && typeof this.module._aion_movie_stop === 'function') this.module._aion_movie_stop();
  },

  movieStep(dtSec = 0) {
    if (!this.initialized || typeof this.module._aion_movie_step !== 'function') return false;
    return Boolean(this.module._aion_movie_step(Number(dtSec) || 0));
  },

  movieGetState() {
    if (!this.initialized || typeof this.module._aion_movie_get_state_json !== 'function') return null;
    try { return JSON.parse(this.module.UTF8ToString(this.module._aion_movie_get_state_json())); } catch { return null; }
  }

};
