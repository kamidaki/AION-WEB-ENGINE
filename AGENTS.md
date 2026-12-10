# AGENTS.md — Mandatory Security & Engineering Rules for AI Agents

> **PUBLIC REPOSITORY NOTICE (`github.com/kamidaki/AION-WEB-ENGINE`):**
> This repository is **PUBLIC**. Any file, diff, commit message, or PR description pushed to GitHub is immediately visible to the entire internet and permanently cached by public scanners.

---

## 1. Mandatory Pre-Commit & Pre-Push Security Protocol (ZERO EXCEPTIONS)

Every AI coding agent (Antigravity, Claude Code, Codex, Cursor, Copilot, Gemini CLI, etc.) and human contributor **MUST** execute this checklist **BEFORE every `git commit` and `git push`**:

1. **NEVER run blind `git add -A` + `git commit` + `git push`** without first inspecting every staged file path (`git status --short` and `git diff --cached --name-only`).
2. **Run the automated pre-commit security guard before every commit:**
   ```powershell
   node "Documentos-Ferramentas-Utilidades/ferramentas/security/pre_commit_guard.mjs"
   ```
   If the guard exits non-zero, **STOP IMMEDIATELY**, unstage the flagged file/line, and resolve the leak before committing.
3. **Forbidden Files (NEVER commit or force-add with `git add -f`):**
   - Real environment files: `.env`, `.env.local`, `.env.production`, `.env.*` (ONLY `.env.example` with placeholder values is allowed).
   - Private keys, certificates, keystores: `*.pem`, `*.key`, `*.p12`, `*.pfx`, `*.crt`, `*.jks`, `id_rsa*`, `id_ed25519*`.
   - Databases, dumps, local runtime logs, crash dumps: `*.sql`, `*.sqlite`, `*.db`, `*.log`, `crashes/`.
   - Proprietary game client archives & binaries (DMCA compliance): `*.pak`, `*.dll`, `Aion.bin`, `Aion.exe`, `*.pdb`, `*.lib`, `system.cfg`, `cc.ini`, `Pub.key`.
4. **Forbidden Content inside ANY tracked file, commit message, PR body, or documentation:**
   - Real passwords, admin tokens, session secrets (`AION_ADMIN_SECRET`, `AION_SESSION_SECRET`), API keys, JWTs, OAuth tokens, GitHub tokens (`ghp_*`, `gho_*`, `ghs_*`, `ghr_*`), AWS keys (`AKIA*`), Google API keys (`AIza*`), Cloudflare tokens.
   - Real Discord webhook URLs (`https://discord.com/api/webhooks/...`).
   - Private/internal server IPs, private hostnames, personal machine paths (`C:\Users\<username>\...`) hardcoded into runtime source code (all client/server paths must come from `.env` / `AION_CLIENT_PATH` at runtime).
   - Real user or test account credentials in tracked source/docs.
5. **If a secret is EVER accidentally committed locally:**
   - Do **NOT** push. Amend/reset the local commit immediately.
   - If already pushed to a public remote, **immediately notify the repository owner to revoke/rotate the exposed credential** and rewrite history only with owner confirmation.

---

## 2. Core Engineering & Architectural Obligations

1. **Zero Streaming Directive:** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`. All 3D rendering (WebGPU / WebGL 2.0), physics (`CryPhysics`), audio (`Web Audio` + ADPCM), asset decoding, and packet cryptography run locally in the browser via **WebAssembly (`C++20`)**.
2. **Strict Modularity (`<= 1,000` lines):** Every `.js`, `.css`, `.cpp`, and `.h` source file must remain `<= 1,000` lines, with zero emojis and zero circular dependencies (`architecture_modularity.test.js`).
3. **Bilingual Documentation Sync:** Whenever updating project status, release notes, security policies, or contribution rules in Portuguese (`PT-BR`), update the corresponding English (`.en.md`) documentation in the same commit.
4. **Verify Before Publishing:** Run `npm --prefix "Código Fonte - Aion Web Port" test`, `cargo test --manifest-path "Código Fonte - Aion Web Port\launcher\Cargo.toml"`, and `pre_commit_guard.mjs` before pushing changes.
