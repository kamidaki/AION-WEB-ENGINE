# Technical Community Code of Conduct — AION WEB ENGINE

English version: [Portuguese version](../../../CODE_OF_CONDUCT.md)

> [!IMPORTANT]
> **TECHNICAL RESEARCH PURPOSE:**  
> **AION WEB ENGINE** is strictly dedicated to systems engineering research, WebAssembly (`WASM`) compilation, and browser-native **WebGPU / WebGL 2.0** rendering. This Code of Conduct applies to all GitHub activity (`Issues`, `Pull Requests`, `Commits`) and the official Discord community (`https://discord.gg/Sjdrsg3gcb`).
> - **Permanent Directive:** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`.
> - **BYOC Scope:** Restricted to development; in production only the Host retains game client assets while players access exclusively via URL.

<p align="center">
  <img src="../../diagramas/divider.svg" alt="Visual Divider" width="100%" />
</p>

## 1. Expected Technical Standards

1. **Proportional Scope Validation:** Code changes inside [`Código Fonte - Aion Web Port/`](../../../Código%20Fonte%20-%20Aion%20Web%20Port/) or [`Documentos-Ferramentas-Utilidades/testes/`](../../testes/) must maintain 100% pass rates on `npm test` and `ConfigManager.runAutomatedAudit()`. Documentation-only Pull Requests follow a Fast-Track automated review path.
2. **Respect for Zero Technical Support (*AS-IS*):** Maintainers do not provide installation, emulator configuration, or troubleshooting support.
3. **Visual & Formatting Discipline:** Keep all files, commits, and documentation free from Unicode emojis and ASCII art; use native GitHub alerts and Mermaid diagrams.
4. **Optional Discord Write Unlock:** Contributors wanting Discord chat access unlocked after a merged PR may optionally include `Discord-User: @your_username` in the commit or PR description.

---

## 2. Prohibited Conduct & Enforcement

| Violation | Severity | Administrative Action |
| :--- | :---: | :--- |
| Requesting technical support, emulator setup help, or compilation assistance | Medium | Immediate closure of the Issue/PR or message removal under *AS-IS* rules. |
| Submitting a code PR failing `npm test`, leaking secrets, or containing emojis | High | Flagged automatically by the PR Bot (`bot/needs-attention`) until fixed. |
| Sharing links to client downloads, `.pak` files, original `.dll` binaries, or keys | Critical | Immediate content deletion and permanent ban across GitHub and Discord. |
| Commercial sale, licensing, subscriptions, or server monetization attempts | Critical | Permanent ban and license violation record. |
