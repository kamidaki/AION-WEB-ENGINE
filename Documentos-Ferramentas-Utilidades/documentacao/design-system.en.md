# Visual Design System & Unified Identity — AION WEB PORT

English version: [Portuguese version](./design-system.md)

---

## 1. Unified Brand Assets (Release 1.2.8)

- **Original Preserved Brand Icons:** Official obsidian-and-silver crest assets ([`logo-512x512.png`](../../Código%20Fonte%20-%20Aion%20Web%20Port/frontend/assets/icons/logo-512x512.png), [`logo.png`](../../Código%20Fonte%20-%20Aion%20Web%20Port/frontend/assets/logo.png)) shared cleanly across `Aion Web Engine.exe` (`app_icon.ico` + embedded fallback), tray icon, header crest (`AION WEB ENGINE / LOST ACADEMY GROUP`), web root `favicon.ico`, PWA/touch PNGs, and `/admin` navbar.
- **Unified PE Metadata:** `CompanyName = "Lost Academy Group"`, `ProductName = "AION WEB ENGINE"`, `FileDescription = "AION WEB ENGINE — Desktop Control Center & Runtime Server"`, `FileVersion / ProductVersion = "1.2.8.0"`.

## 2. Obsidian Palette, PAK UI Fidelity & Modular CSS

- Core colors: `#06090e` (base), `#0c121a` (panels/cards), `#162230` (1.0px hairline borders), `#00e5ff` (neon cyan), `#d4af37` (Aion gold).
- Zero Unicode emojis, zero ASCII art, 100% PT-BR operator labels, and authentic process-tree telemetry without synthetic clamping.
- In-game screens, HUD, and all in-world dialogs render authentically from client `.pak` XML/DDS assets via `CryUiRenderer.js` + `CryPakDialogChrome.js` (`js/ui/{assets,pak,screens,hud,dialogs}/`).
- Stylesheets are modularized by layer: `frontend/css/style.css` imports 8 thematic modules in `frontend/css/modules/`, and `frontend/admin/admin.css` imports 3 modules in `frontend/admin/styles/`.
