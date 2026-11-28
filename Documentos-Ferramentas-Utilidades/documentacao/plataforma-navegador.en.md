# Browser Platform, Audio, Cutscenes & XML UI — AION WEB ENGINE

English version: [Portuguese version](./plataforma-navegador.md)

---

## 1. URL-Only Initialization & Browser Caching

- **Service Worker (`/sw.js`):** Accelerates static JS/HTML/CSS shell loads while strictly bypassing `/api/*` and `/ws/*` so byte-range `206` PAK streaming and WebSocket relays operate unmodified.
- **OPFS / IndexedDB Persistence (`AssetCache.js`):** Stores validated `.pak` byte slices and compiled `'ACLG' v2` binary catalogs (items, skills, quests, fly paths, zones, NPC goodslists) for instant warm boots.
- **Input & Viewport Fidelity:** Supports fullscreen Escape key locking (`navigator.keyboard.lock`), authentic game cursor state transitions (`cursor_*.png`), dynamic touch controls (`MobileControls.js`), and clean WebGPU/WebGL2 initialization.

---

## 2. Classic 5.0 XML UI, `0x81` HTML Dialogs, Audio & Cutscenes

- **Modular PAK UI & Lobby Parity (`CryUiRenderer.js` + `CryPakDialogChrome.js`):** Organized across `js/ui/{assets,pak,screens,hud,dialogs,mobile}/` with authentic PAK 9-slice chrome, server selection cards, 8-slot sanctuary (`login_c50_select`), scrambled passkey keypad (`CM_CHARACTER_PASSKEY`), nickname validation (`CM_CHECK_NICKNAME`), and full 76-byte interactive character customization (`BuildCmCreateCharacter`).
- **In-Game Systems (14 PAK Hotkeys):** Binary `0x80` XML UI parser, REA-verified `0x81` dialog stream decoder paired with XSS-safe `DialogHtmlEngine.js`, Quickbars 1–4, reactive `[Q]` chain prompts, Inventory `I`, Profile `P` (live 3D equip refresh), Skills `K`, Quests `J`, DDS Radar + Map `M`, Loot/Shop/Warehouse, Legion `G`, Friends `V`, Mail, Trade Broker `N`, Abyss Siege, and `ChatServer :10241` — all rendered with authentic PAK window chrome even while canvas input focus is active.
- **Audio & Cutscenes:** In-WASM MS-ADPCM / IMA-ADPCM WAV decoding, dual-deck `MusicSystem`, and `CryMovieAion` in-engine cutscene sequencer (`Hermite/TCB`, camera SLERP, UTF-16LE captions, `CM_PLAY_MOVIE_END`).
