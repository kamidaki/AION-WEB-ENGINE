# Desenvolvimento, Testes e Governança CI — AION WEB ENGINE

Versão em inglês: [English version](./desenvolvimento-testes.en.md)

---

## 1. Estrutura de Testes Automatizados

As suítes residem em [`Documentos-Ferramentas-Utilidades/testes/`](../testes/) usando o runner nativo `node --test --test-concurrency=1` (`247` casos) e `cargo test` (`14` casos).

### Guardas Arquiteturais e de Fidelidade Permanentes

- [`architecture_modularity.test.js`](../testes/architecture_modularity.test.js) + [`_modular_source_helper.js`](../testes/_modular_source_helper.js): garantem automaticamente `0` imports JS / `@import` CSS quebrados, `0` dependências circulares, `0` arquivos soltos na raiz de `engine/src/`, `0` arquivos acima de `1.000` linhas em `backend/`, `frontend/` e `engine/`, `0` emojis e `100%` dos exports públicos das fachadas preservados.
- [`webgpu_and_pak_ui_fidelity.test.js`](../testes/webgpu_and_pak_ui_fidelity.test.js): valida paridade de projeção NDC WebGPU/WebGL2, neutralização de `vcolor` em skinning, prioridade de clips de lobby, chrome autêntico de diálogos PAK (`CryPakDialogChrome`) e abertura das `14` hotkeys in-world.

### Comandos Oficiais de Verificação

```powershell
# 1. Executar toda a suíte Node.js + WASM + auditoria estática
npm --prefix "Código Fonte - Aion Web Port" test

# 2. Validar exclusivamente testes unitários do Launcher Rust
cargo test --manifest-path "Código Fonte - Aion Web Port\launcher\Cargo.toml"

# 3. Auditoria rápida de caminhos fixos / IPs / chaves duplicadas
node -e "import('./Código Fonte - Aion Web Port/backend/ConfigManager.js').then(m => console.log(m.ConfigManager.runAutomatedAudit('.')))"
```

---

## 2. Governança de Repositório e CI Proporcional (`.github/`)

- **Fast-Track Documental (`.github/workflows/ci.yml`):** Edições que afetam apenas documentação em `.md` ou diagramas dispensam recompilações pesadas e são validadas rapidamente.
- **Analisador Automático (`.github/scripts/pr_analyzer.py` + `pr_bot.js`):** Aplica etiquetas automáticas por área (`area/engine-wasm`, `area/renderer-ral`, `area/server-gateway`, `area/launcher-rust`, `area/ci`), bloqueia `.pak`/`.dll`/`Aion.bin` acidentais (exceto `z_UI_WebPort.pak`), detecta segredos ou caminhos fixos e aprova contribuições válidas.
- **Proteção Recomendada na Branch `main`:** Ruleset ativo exigindo histórico linear, Pull Request aprovado pelo `CODEOWNERS` (`@kamidaki`), bloqueio de force push e *Secret Scanning / Push Protection* ativados no GitHub.
