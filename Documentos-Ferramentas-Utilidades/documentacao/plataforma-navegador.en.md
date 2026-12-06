# Browser Platform, Audio, Cutscenes & XML UI — AION WEB ENGINE

English version: [Portuguese version](./plataforma-navegador.md)

---

## 1. URL-Only Initialization & Browser Caching

- **Service Worker (`/sw.js`):** Accelerates static JS/HTML/CSS shell loads while strictly bypassing `/api/*` and `/ws/*` so byte-range `206` PAK streaming and WebSocket relays operate unmodified.
- **OPFS / IndexedDB Persistence (`AssetCache.js`):** Stores validated `.pak` byte slices and compiled `'ACLG' v2` binary catalogs (items, skills, quests, fly paths, zones, NPC goodslists) for instant warm boots.
- **Input, Viewport & Known Multiplatform Gaps:** Supports authentic game cursor states (`cursor_*.png`), O(1) VFS indexing, and basic touch controls (`MobileControls.js`). Pending items explicitly tracked for the upcoming parity phases: pre-boot browser compatibility gate, native `Options -> Graphics` & `F11` Fullscreen/Windowed replacing floating shell icons, strict keyboard/focus isolation (`TAB`/`CTRL`/`ALT`/`SHIFT`), Discord Activity runtime layer, and dedicated `L10N/MOB` mobile UI & Android WebView container.

---

## 2. Classic 5.0 XML UI, `0x81` HTML Dialogs, Audio & Cutscenes

- **Modular PAK UI & Lobby Parity (`CryUiRenderer.js` + `CryPakDialogChrome.js`):** Organized across `js/ui/{assets,pak,screens,hud,dialogs,mobile}/` with authentic PAK 9-slice chrome, O(1) `.dds` icon hydration (`CryUiAssetCatalog.js`), server selection cards, 8-slot sanctuary (`login_c50_select`), scrambled passkey keypad (`CM_CHARACTER_PASSKEY`), nickname validation (`CM_CHECK_NICKNAME`), and 76-byte interactive character customization.
- **In-Game Systems — Verified vs Partial/Pending:** Verified core HUD & windows (Quickbars 1–4, Inventory `[I]` 9x3 + locked Cube 1 bars, Profile `[P]` `Info` tab with dark-sapphire front Studio Portrait & 17 DDS equipment slots, Skills `[K]`, Quests `[J]`, 639m `NewMap` Radar + Map `[M]`, Menu `[O]`, borderless chat, `0x81` HTML dialogs). Pending full native parity: live `SM_FLY_TIME` `Fly Gauge` markers/drain, complete Profile sub-tabs (`Stigma`, `Rank`, `Title`, `Account`, `Detailed Attributes`), complete native XML/`font/` layout fidelity, and unified HUD conditional visibility.
- **Audio & Cutscenes:** In-WASM MS-ADPCM / IMA-ADPCM WAV decoding, dual-deck `MusicSystem`, and `CryMovieAion` in-engine cutscene sequencer (`Hermite/TCB`, camera SLERP, UTF-16LE captions, `CM_PLAY_MOVIE_END`).
