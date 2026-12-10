// engine/src/exports/WasmExportsMediaScript.cpp
// Exported C ABI: CryFont FreeType2, CryInput, CrySound ADPCM/Ogg, CryScript Lua 4.1, and CryMovie cutscenes.
#include "WasmExportsCommon.h"
#include "CryFontAion.h"
#include "CryInputAion.h"
#include "CrySoundAion.h"
#include "CryScriptAion.h"
#include "CryMovieAion.h"

namespace {
static aion_wasm::FontRenderResult g_lastFontRender;
static aion_wasm::OggVorbisHeaderInfo g_lastOggInfo;
} // namespace

// ---------- CryFont (FreeType 2 TTF Rasterizer -> RGBA8 GPU Atlas) ----------
AION_EXPORT int aion_font_load_from_pak(const char* virtualPath) {
  return aion_wasm::FontLoadFromPak(virtualPath) ? 1 : 0;
}

AION_EXPORT int aion_font_load_bytes(const char* name, const uint8_t* dataPtr, uint32_t byteSize) {
  return aion_wasm::FontLoadFromBytes(name, dataPtr, byteSize) ? 1 : 0;
}

AION_EXPORT int aion_font_render_text_rgba(const char* utf8Text, uint32_t pixelHeight, uint32_t rgbaColor) {
  return aion_wasm::FontRenderTextRgba(utf8Text, pixelHeight, rgbaColor, g_lastFontRender) ? 1 : 0;
}

AION_EXPORT uint32_t aion_font_get_width() { return g_lastFontRender.width; }
AION_EXPORT uint32_t aion_font_get_height() { return g_lastFontRender.height; }
AION_EXPORT uint32_t aion_font_get_rgba_size() { return static_cast<uint32_t>(g_lastFontRender.rgba8.size()); }
AION_EXPORT const uint8_t* aion_font_get_rgba_ptr() {
  return g_lastFontRender.rgba8.empty() ? nullptr : g_lastFontRender.rgba8.data();
}
AION_EXPORT const char* aion_font_get_loaded_name() { return aion_wasm::FontGetLoadedName(); }
AION_EXPORT const char* aion_font_get_family_name() { return aion_wasm::FontGetFamilyName(); }
AION_EXPORT uint32_t aion_font_get_glyph_count() { return aion_wasm::FontGetGlyphCount(); }
AION_EXPORT void aion_font_atlas_reset() { aion_wasm::FontAtlasReset(); }
AION_EXPORT const uint8_t* aion_font_atlas_get_rgba_ptr() { return aion_wasm::FontAtlasGetRgbaPtr(); }
AION_EXPORT uint32_t aion_font_atlas_get_width() { return aion_wasm::FontAtlasGetWidth(); }
AION_EXPORT uint32_t aion_font_atlas_get_height() { return aion_wasm::FontAtlasGetHeight(); }
AION_EXPORT uint32_t aion_font_atlas_get_version() { return aion_wasm::FontAtlasGetVersion(); }
AION_EXPORT uint32_t aion_font_atlas_get_glyph_count() { return aion_wasm::FontAtlasGetBakedGlyphCount(); }
AION_EXPORT const char* aion_font_atlas_layout_text_json(const char* utf8Text, uint32_t pixelHeight) {
  return aion_wasm::FontAtlasLayoutTextJson(utf8Text, pixelHeight);
}

// ---------- CryInput (DOM Keyboard/Mouse/Gamepad -> CryEngine IInput & ActionMap) ----------
AION_EXPORT void aion_input_key_event(const char* domCode, int pressed, int modifiers) {
  aion_wasm::GetGlobalInputRuntime().FeedDomKey(domCode, pressed != 0, modifiers);
}

AION_EXPORT void aion_input_mouse_move(float dx, float dy, float absX, float absY) {
  aion_wasm::GetGlobalInputRuntime().FeedMouseMove(dx, dy, absX, absY);
}

AION_EXPORT void aion_input_mouse_button(int button, int pressed, int modifiers) {
  aion_wasm::GetGlobalInputRuntime().FeedMouseButton(button, pressed != 0, modifiers);
}

AION_EXPORT void aion_input_mouse_wheel(float deltaZ) {
  aion_wasm::GetGlobalInputRuntime().FeedMouseWheel(deltaZ);
}

AION_EXPORT void aion_input_gamepad(float lx, float ly, float rx, float ry, uint32_t buttonsMask) {
  aion_wasm::GetGlobalInputRuntime().FeedGamepadState(lx, ly, rx, ry, buttonsMask);
}

AION_EXPORT void aion_input_update(int hasFocus) {
  aion_wasm::GetGlobalInputRuntime().Update(hasFocus != 0);
}

AION_EXPORT void aion_input_clear() {
  aion_wasm::GetGlobalInputRuntime().ClearKeyState();
}

AION_EXPORT int aion_input_is_key_down(const char* domCode) {
  auto& inp = aion_wasm::GetGlobalInputRuntime();
  const int k = inp.GetKeyID(domCode);
  return (k != XKEY_NULL && inp.KeyDown(k)) ? 1 : 0;
}

AION_EXPORT uint32_t aion_input_get_action_mask() { return aion_wasm::GetGlobalInputRuntime().GetActionMask(); }
AION_EXPORT float aion_input_get_move_axis(int axis) {
  auto& inp = aion_wasm::GetGlobalInputRuntime();
  return axis == 0 ? inp.GetMoveAxisX() : inp.GetMoveAxisZ();
}
AION_EXPORT uint32_t aion_input_get_event_count() { return aion_wasm::GetGlobalInputRuntime().GetTotalEventsCount(); }
AION_EXPORT const char* aion_input_get_action_summary() { return aion_wasm::GetGlobalInputRuntime().GetActionSummary(); }

// ---------- CrySoundSystem (OggS Parser + 2D/3D Web Audio Command Queue) ----------
AION_EXPORT void aion_sound_reset() { aion_wasm::SoundSystemReset(); }

AION_EXPORT int aion_sound_inspect_ogg_from_pak(const char* virtualPath) {
  return aion_wasm::SoundInspectOggFromPak(virtualPath, g_lastOggInfo) ? 1 : 0;
}

AION_EXPORT uint32_t aion_sound_get_ogg_sample_rate() { return g_lastOggInfo.sampleRate; }
AION_EXPORT uint32_t aion_sound_get_ogg_channels() { return g_lastOggInfo.channels; }
AION_EXPORT int32_t aion_sound_get_ogg_bitrate() { return g_lastOggInfo.bitrateNominal; }

AION_EXPORT int32_t aion_sound_play_2d(const char* pakEntryPath, float volume, int loop) {
  return aion_wasm::SoundQueuePlay2D(pakEntryPath, volume, loop != 0);
}

AION_EXPORT int32_t aion_sound_play_3d(const char* pakEntryPath, float x, float y, float z, float volume, int loop, float minDist, float maxDist) {
  return aion_wasm::SoundQueuePlay3D(pakEntryPath, x, y, z, volume, loop != 0, minDist, maxDist);
}

AION_EXPORT int32_t aion_sound_play_music(const char* pakEntryPath, float volume, int loop) {
  return aion_wasm::SoundQueuePlayMusic(pakEntryPath, volume, loop != 0);
}

AION_EXPORT void aion_sound_stop_music() { aion_wasm::SoundQueueStopMusic(); }

AION_EXPORT void aion_sound_set_listener(float px, float py, float pz, float fx, float fy, float fz, float ux, float uy, float uz) {
  aion_wasm::SoundSetListener(px, py, pz, fx, fy, fz, ux, uy, uz);
}

AION_EXPORT void aion_sound_set_volumes(float masterVol, float sfxVol, float musicVol) {
  aion_wasm::SoundSetVolumes(masterVol, sfxVol, musicVol);
}

AION_EXPORT uint32_t aion_sound_poll_cmd_count() { return aion_wasm::SoundGetCommandCount(); }

AION_EXPORT uint32_t aion_sound_get_cmd_type(uint32_t idx) {
  const auto* c = aion_wasm::SoundGetCommand(idx);
  return c ? c->type : 0u;
}

AION_EXPORT int32_t aion_sound_get_cmd_channel(uint32_t idx) {
  const auto* c = aion_wasm::SoundGetCommand(idx);
  return c ? c->channelId : 0;
}

AION_EXPORT int aion_sound_get_cmd_loop(uint32_t idx) {
  const auto* c = aion_wasm::SoundGetCommand(idx);
  return (c && c->loop) ? 1 : 0;
}

AION_EXPORT const char* aion_sound_get_cmd_path(uint32_t idx) {
  const auto* c = aion_wasm::SoundGetCommand(idx);
  return c ? c->pakEntryPath.c_str() : "";
}

AION_EXPORT float aion_sound_get_cmd_float(uint32_t idx, int fieldIdx) {
  const auto* c = aion_wasm::SoundGetCommand(idx);
  if (!c) return 0.0f;
  switch (fieldIdx) {
    case 0: return c->pos[0];
    case 1: return c->pos[1];
    case 2: return c->pos[2];
    case 3: return c->forward[0];
    case 4: return c->forward[1];
    case 5: return c->forward[2];
    case 6: return c->up[0];
    case 7: return c->up[1];
    case 8: return c->up[2];
    case 9: return c->volume;
    case 10: return c->minDist;
    case 11: return c->maxDist;
    default: return 0.0f;
  }
}

AION_EXPORT void aion_sound_clear_cmds() { aion_wasm::SoundClearCommands(); }
AION_EXPORT uint32_t aion_sound_get_active_voices() { return aion_wasm::SoundGetActiveVoiceCount(); }
AION_EXPORT const char* aion_sound_get_active_music() { return aion_wasm::SoundGetActiveMusicPath(); }
AION_EXPORT int aion_sound_decode_wav_adpcm(const uint8_t* ptr, uint32_t len) {
  return aion_wasm::SoundDecodeWavAdpcmBytes(ptr, len) ? 1 : 0;
}
AION_EXPORT int aion_sound_decode_wav_adpcm_from_pak(const char* virtualPath) {
  return aion_wasm::SoundDecodeWavAdpcmFromPak(virtualPath) ? 1 : 0;
}
AION_EXPORT int aion_sound_decode_fsb(const uint8_t* ptr, uint32_t len, int32_t subsoundIndex) {
  return aion_wasm::SoundDecodeFsbSubsoundBytes(ptr, len, subsoundIndex) ? 1 : 0;
}
AION_EXPORT const uint8_t* aion_sound_get_decoded_wav_ptr() { return aion_wasm::SoundGetDecodedWavPtr(); }
AION_EXPORT uint32_t aion_sound_get_decoded_wav_size() { return aion_wasm::SoundGetDecodedWavSize(); }

// ---------- CryScriptSystem (Lua 4.1 VM + ICryPak + CryEngine Binds) ----------
AION_EXPORT int aion_script_eval(const char* luaCode) {
  if (!luaCode) return 0;
  return aion_wasm::ScriptExecuteBuffer(luaCode, std::strlen(luaCode)) ? 1 : 0;
}

AION_EXPORT int aion_script_exec_pak_file(const char* virtualPath) {
  return aion_wasm::ScriptExecuteFileFromPak(virtualPath) ? 1 : 0;
}

AION_EXPORT const char* aion_script_get_output() { return aion_wasm::ScriptGetLastOutput(); }
AION_EXPORT const char* aion_script_get_error() { return aion_wasm::ScriptGetLastError(); }
AION_EXPORT uint32_t aion_script_get_eval_count() { return aion_wasm::ScriptGetEvalCount(); }
AION_EXPORT const char* aion_script_get_cvar(const char* name) { return aion_wasm::ScriptGetCVar(name); }


// ---------- Etapa 8: CryMovie Cutscenes + ChatServer (:10241) + Domain G-H Social/Endgame ----------
AION_EXPORT void aion_movie_reset() { aion_wasm::MovieSystemReset(); }
AION_EXPORT uint32_t aion_movie_index_catalog(const char* virtualPath, int isMovieCatalog) {
  return aion_wasm::MovieIndexCatalogFromPak(virtualPath, isMovieCatalog != 0);
}
AION_EXPORT uint32_t aion_movie_get_catalog_count() { return aion_wasm::MovieGetCatalogCount(); }
AION_EXPORT const char* aion_movie_lookup_json(uint32_t cutsceneId, int isMovie) {
  return aion_wasm::MovieLookupJson(cutsceneId, isMovie != 0);
}
AION_EXPORT int aion_movie_load_seq_from_pak(const char* virtualPath) {
  return aion_wasm::MovieLoadSeqFromPak(virtualPath) ? 1 : 0;
}
AION_EXPORT int aion_movie_load_seq_bytes(const char* seqName, const uint8_t* ptr, uint32_t len) {
  return aion_wasm::MovieLoadSeqBytes(seqName, ptr, len) ? 1 : 0;
}
AION_EXPORT int aion_movie_load_subtitles_from_pak(const char* virtualPath) {
  return aion_wasm::MovieLoadSubtitlesFromPak(virtualPath) ? 1 : 0;
}
AION_EXPORT int aion_movie_load_subtitles_bytes(const uint8_t* ptr, uint32_t len) {
  return aion_wasm::MovieLoadSubtitlesBytes(ptr, len) ? 1 : 0;
}
AION_EXPORT int aion_movie_play(uint32_t cutsceneId, int isMovie, uint32_t objectId, uint32_t questId, int canSkip) {
  return aion_wasm::MoviePlay(cutsceneId, isMovie != 0, objectId, questId, canSkip != 0) ? 1 : 0;
}
AION_EXPORT void aion_movie_stop() { aion_wasm::MovieStop(); }
AION_EXPORT int aion_movie_step(float dtSec) { return aion_wasm::MovieStep(dtSec); }
AION_EXPORT const char* aion_movie_get_state_json() { return aion_wasm::MovieGetStateJson(); }

