# Technical Community Code of Conduct — AION WEB ENGINE

Portuguese version (canonical): [Versão em Português (PT-BR)](../../../CODE_OF_CONDUCT.md)

> [!IMPORTANT]
> **TECHNICAL PURPOSE, DEVELOPMENT LINE & MANDATORY LANGUAGE:**
> **AION WEB ENGINE** (Lost Academy Group) is an early-stage (< 40% complete) Open Source project dedicated to browser-native execution of Aion via **WebAssembly (`C++20`) + WebGPU / WebGL 2.0**. This Code of Conduct governs all GitHub activity (`Issues`, `Pull Requests`, `Commits`) and the official Discord server ([`https://discord.gg/Sjdrsg3gcb`](https://discord.gg/Sjdrsg3gcb)).
> - **Mandatory Discord Language:** **Brazilian Portuguese (`PT-BR`)** for all participants and contributors.
> - **Permanent Directive:** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"` (zero game streaming).
> - **Initial Target:** **Aion Classic 5.0** (Phases 1–3) before modular multi-version support (Phase 4).

<p align="center">
  <img src="../../diagramas/divider.svg" alt="Visual Divider" width="100%" />
</p>

## 1. Expected Standards

1. **Development Line Alignment:** Contributions must follow the official 5-phase roadmap, prioritize Aion Classic 5.0 first, and preserve 100% browser-native execution without video streaming.
2. **Self-Study Before Participating:** Explore the repository, understand the architecture, and run your own initial tests before joining technical discussions on Discord.
3. **Proportional Validation:** Code changes inside [`Código Fonte - Aion Web Port/`](../../../Código%20Fonte%20-%20Aion%20Web%20Port/) or [`Documentos-Ferramentas-Utilidades/testes/`](../../testes/) must preserve 100% pass rates on `npm test` / `cargo test` and `ConfigManager.runAutomatedAudit()`. Pure documentation PRs follow the `docs-only` Fast-Track flow.
4. **Respect for Zero Individual Support (*AS-IS*):** Maintainers do not provide individual installation, emulator setup, or troubleshooting assistance.
5. **Clean Visual & Code Discipline:** Keep code, commits, and documentation free of Unicode emojis and ASCII art; use native GitHub alerts and Mermaid diagrams.
6. **Optional Discord Write Unlock:** Contributors merging an approved PR on GitHub may optionally include `Discord-User: @your_username` to unlock write access in technical channels.

---

## 2. Prohibited Conduct & Enforcement

| Violation | Severity | Administrative Action |
| :--- | :---: | :--- |
| Requesting individual technical support, emulator setup help, or compilation assistance | Medium | Immediate closure of the Issue/PR or message removal under *AS-IS* policy. |
| Ignoring the mandatory **Brazilian Portuguese (`PT-BR`)** rule on the official Discord | Medium | Guidance or message removal to keep development channels organized. |
| Submitting a code PR violating the development line, failing CI tests, leaking secrets, or containing emojis | High | Flagged automatically by the PR Bot (`bot/needs-attention`) until fixed. |
| Sharing links to client downloads, `.pak` archives, original `.dll` binaries, or private keys | Critical | Immediate deletion and permanent ban across GitHub and Discord. |
| Commercial sale, licensing, subscriptions, or monetization of engine instances | Critical | Permanent ban and license violation record. |
