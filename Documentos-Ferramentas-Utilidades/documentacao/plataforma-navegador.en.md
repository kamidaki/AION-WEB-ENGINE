# Browser Platform, Audio, Cutscenes, XML UI & Mobile — AION WEB ENGINE

Portuguese version (canonical): [Versão em Português (PT-BR)](./plataforma-navegador.md)

---

## 1. URL-Only Initialization & Browser Caching

- **Service Worker (`/sw.js` `v1.4.0`):** Accelerates static JS/HTML/CSS/XML shell loads while bypassing `/api/*` and `/ws/*` so byte-range `206` PAK streaming and WebSocket relays operate unmodified.
- **OPFS / IndexedDB Persistence (`AssetCache.js`):** Stores validated `.pak` byte slices and compiled `'ACLG' v2` binary catalogs (items, skills, quests, fly paths, zones, NPC goodslists) for instant warm boots.
- **Cross-Platform Runtime Layer:** Pre-boot `BrowserCompatibilityGate.js`, dynamic WASM memory (`MAXIMUM_MEMORY=2GB`), authentic game cursor states (`cursor_*.png`), O(1) VFS indexing, strict in-game shortcut isolation, 4 runtime targets (`desktop-web`, `discord-activity`, `mobile-web`, `android-webview`), and the Phase 3 Kotlin/Gradle Android WebView scaffold (`Código Fonte - Aion Web Port/android-webview/`).

---

## 2. Declarative XML UI, Desktop/Mobile HUD, VFX & Audio

- **Centralized XML UI Engine (`frontend/ui/xml/` + `frontend/js/ui/xml/`):** 6 declarative XML files (`ui_manifest.xml`, `tokens.xml`, `components.xml`, `desktop_hud.xml`, `desktop_dialogs.xml`, `mobile_hud.xml`) with schema validation, multi-level `extends` inheritance, design tokens, layout solver, and continuous reflow verified live across **12 resolutions** (7 Desktop `1280x720..3840x2160` + Ultrawide `2560x1080`/`3440x1440` and 5 Mobile Portrait/Landscape `360x640..915x412`) with `0` out-of-bounds and `0` collisions.
- **Native Desktop HUD & Dialogs:** 3×12 Quickbar (`2px` tight stack + numeric cooldowns), Target Info + attitude classification + ground runic ring, native tooltips with live side-by-side equipment comparison (`XmlTooltipManager.js`), Drag & Drop Inventory `[I]` with rarity frames & `T`/`B`/`E` badges (`InventoryInteractionController.js`), Profile `[P]` with 3D front Studio Portrait, Quests `[J]` parchment pane, Skills `[K]`, `NewMap` Radar + World Map `[M]`, Game Menu `[O]` with 5 sections & favorites, and XSS-safe `0x81` HTML NPC dialogs (`DialogHtmlEngine.js`).
- **Exclusive Touch-First Mobile HUD (`L10N/MOB` + `frontend/js/ui/mobile/`):** Dedicated Portrait & Landscape mobile interface preserving native visual assets and aesthetics (virtual joystick, skill semi-arc, long-press chains, `2×3` utility grid, Mobile Inventory Touch Sheet).
- **Centralized Visual Effects (`frontend/js/effects/`):** `VisualEffectsCatalog.js` + `VisualEffectsManager.js` unifying `world`, `object`, `entity`, and `ui` domains with zero-GC pooling and priority budgets across WebGPU and WebGL 2.0.
- **Audio & Cutscenes:** In-WASM MS-ADPCM / IMA-ADPCM decoding, dual-deck `MusicSystem`, and `CryMovieAion` in-engine cutscene sequencer (`Hermite/TCB`, camera SLERP, UTF-16LE captions, `CM_PLAY_MOVIE_END`).
