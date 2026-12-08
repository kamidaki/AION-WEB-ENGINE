# Desenvolvimento, Testes e Governança CI — AION WEB ENGINE

Versão em inglês: [English version](./desenvolvimento-testes.en.md)

---

## 1. Estrutura de Testes Automatizados

As suítes residem em [`Documentos-Ferramentas-Utilidades/testes/`](../testes/) usando o runner nativo `node --test --test-concurrency=1` (`280+` casos Node.js/WASM/Segurança/XML UI) e `cargo test` (`14+` casos no Launcher Rust).

### Guardas Arquiteturais, de Segurança e de Fidelidade Permanentes

- [`architecture_modularity.test.js`](../testes/architecture_modularity.test.js) + [`_modular_source_helper.js`](../testes/_modular_source_helper.js): garantem automaticamente `0` imports JS / `@import` CSS quebrados, `0` dependências circulares, `0` arquivos soltos na raiz de `engine/src/`, `0` arquivos acima de `1.000` linhas em `backend/`, `frontend/` e `engine/`, `0` emojis e `100%` dos exports públicos das fachadas preservados.
- [`webgpu_and_pak_ui_fidelity.test.js`](../testes/webgpu_and_pak_ui_fidelity.test.js): valida paridade de projeção NDC WebGPU/WebGL2, neutralização de `vcolor` em skinning, prioridade de clips de lobby, chrome autêntico de diálogos PAK (`CryPakDialogChrome`) e abertura das `14` hotkeys in-world.
- [`aaa_plus_xml_effects_char_parity.test.js`](../testes/aaa_plus_xml_effects_char_parity.test.js): valida arquitetura XML UI declarativa, herança `extends`, 12 resoluções + resize contínuo, `VisualEffectsManager` nos 4 domínios, pipeline global WASM de personagens/NPCs e ferramenta objetiva SSIM/MAE (`compare_visual_parity.mjs`).
- [`administrative_migration_and_security.test.js`](../testes/administrative_migration_and_security.test.js), [`cloud_isolation_and_telemetry.test.js`](../testes/cloud_isolation_and_telemetry.test.js) e [`public_release_security_governance.test.js`](../testes/public_release_security_governance.test.js): validam proteção admin anti-CSRF/CORS, allowlist de variáveis, proteção de `/api/update/status`, `/api/setup/*`, `/ws/aion` upgrade GeoIP/WAF, `cloudflare/worker.js`, `pr_analyzer.py` (bloqueio total de `.pak` e linha de desenvolvimento) e bypass de administrador em `pr_bot.js`.

### Comandos Oficiais de Verificação

```powershell
# 1. Executar toda a suíte Node.js + WASM + segurança + auditoria estática
npm --prefix "Código Fonte - Aion Web Port" test

# 2. Validar exclusivamente testes unitários do Launcher Rust
cargo test --manifest-path "Código Fonte - Aion Web Port\launcher\Cargo.toml"

# 3. Auditoria rápida de caminhos fixos / IPs / chaves duplicadas
node -e "import('./Código Fonte - Aion Web Port/backend/ConfigManager.js').then(m => console.log(m.ConfigManager.runAutomatedAudit('.')))"
```

---

## 2. Governança de Repositório Público e CI Proporcional (`.github/`)

- **Dependabot (`.github/dependabot.yml`):** Atualizações semanais monitoradas para `npm`, `cargo` (`launcher/`), `gradle` (`android-webview/`) e `github-actions`.
- **Fast-Track Documental (`.github/workflows/ci.yml` + `commitlint.yml`):** Edições que afetam apenas documentação (`.md`, `RoadMap/`, diagramas) dispensam recompilações pesadas e seguem aprovação rápida.
- **Analisador Confiável e PR Bot (`.github/workflows/pr-review-checks.yml` + `pr-bot-reviewer.yml`):**
  - `pr_analyzer.py` e `pr_autofix.py` são sempre obtidos da branch base confiável (`main`), impedindo spoofing por forks externos em repositório público.
  - Aplica labels automáticas por área (`area/engine-wasm`, `area/renderer-ral`, `area/effects`, `area/ui-xml`, `area/network`, `area/server-gateway`, `area/launcher-rust`, `area/android-webview`, `area/ci`), bloqueia `.pak`/`.dll`/`.lib`/`.pdb`/`Aion.bin`/`.env` (zero exceções), detecta segredos/caminhos pessoais, bloqueia desvios da linha de desenvolvimento (streaming de jogo ou artefatos removidos) e aprova automaticamente PRs conformes.
  - PRs externos que modifiquem `.github/workflows/`, `.github/scripts/` ou `.github/CODEOWNERS` nunca são auto-aprovados e exigem revisão manual de `@kamidaki`.
- **Bypass do Administrador (`@kamidaki`):** Nos workflows (`ci.yml`, `commitlint.yml`, `pr-review-checks.yml`) e no `pr_bot.js`, o proprietário/administrador possui imunidade para abrir PRs e efetuar merge sem bloqueio de testes ou validações.
- **Configuração Recomendada no GitHub (`Settings`):**
  1. **Actions -> General -> Workflow permissions:** Habilitar **Allow GitHub Actions to create and approve pull requests**.
  2. **Rules -> Rulesets (ou Branch protection em `main`):** Exigir Pull Request + status checks (`Revisao Automatica e Qualidade do PR`, `Validar Titulo do PR / Commit`, `Node.js Test Suite & Env Validation`) e adicionar **Repository admin (`@kamidaki`)** na **Bypass list** para permitir merge direto/administrativo sem bloqueio.
  3. **Code security:** Ativar **Dependabot alerts**, **Dependabot security updates**, **Secret scanning** e **Push protection**.
