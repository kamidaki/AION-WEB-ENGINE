# Guia de Contribuição, Linha de Desenvolvimento e Pull Requests — AION WEB ENGINE

Versão em inglês: [English version](Documentos-Ferramentas-Utilidades/documentacao/en/CONTRIBUTING.en.md)

<p align="center">
  <a href="./CONTRIBUTING.md"><img src="https://img.shields.io/badge/Idioma_Obrigat%C3%B3rio-Portugu%C3%AAs_(PT--BR)-10b981?style=for-the-badge" alt="PT-BR Padrão" /></a>
  <a href="./Documentos-Ferramentas-Utilidades/documentacao/arquitetura.md"><img src="https://img.shields.io/badge/Arquitetura-arquitetura.md-3b82f6?style=for-the-badge" alt="Arquitetura" /></a>
  <a href="./SECURITY.md"><img src="https://img.shields.io/badge/Seguran%C3%A7a-SECURITY.md-ef4444?style=for-the-badge" alt="Segurança" /></a>
</p>

> [!IMPORTANT]
> **OBRIGATORIEDADE DE SEGUIR A LINHA DE DESENVOLVIMENTO E REGRAS INEGOCIÁVEIS:**
> 1. **Diretriz Permanente (Zero Streaming):** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`. Toda renderização, física, áudio, decodificação e criptografia devem executar localmente no navegador via **WebAssembly (C++20) + WebGPU / WebGL 2.0**.
> 2. **Alvo Inicial Obrigatório — Aion Classic 5.0:** O foco atual é exclusivamente consolidar a engine estável e jogável sobre o **cliente e emulador Aion Classic 5.0** (Fases 1–3). Adaptações modulares para Retail NA/EU e Classic EU pertencem à **Fase 4** e não devem comprometer nem desviar o núcleo atual.
> 3. **Estrutura Exclusiva de Diretórios:** Código de desenvolvimento isolado em [`Código Fonte - Aion Web Port/`](Código%20Fonte%20-%20Aion%20Web%20Port/), build standalone compilado em [`Compilação Final/`](Compilação%20Final/) e documentação/RoadMap/testes/ferramentas em [`Documentos-Ferramentas-Utilidades/`](Documentos-Ferramentas-Utilidades/).
> 4. **Zero Ativos Proprietários e Zero Segredos:** Jamais comitar `.pak`, `.dll`, `Aion.bin`, `Aion.exe`, `.lib`, `.pdb`, `.env` reais, tokens, webhooks privados ou caminhos pessoais locais (`C:\Users\<usuario>\...`, `D:\AionCliente\...`). Não existem exceções para arquivos `.pak`. Todo agente de IA e contribuidor deve seguir [`AGENTS.md`](AGENTS.md) e executar `node "Documentos-Ferramentas-Utilidades/ferramentas/security/pre_commit_guard.mjs"` antes de cada commit/push.
> 5. **Idioma e Comunicação (PT-BR Obrigatório):** O projeto adota **Português-Brasil (`PT-BR`)** como idioma padrão e obrigatório nas discussões de desenvolvimento no Discord oficial ([`https://discord.gg/Sjdrsg3gcb`](https://discord.gg/Sjdrsg3gcb)), nos commits e na documentação principal (mantendo os pares `.en.md` sincronizados).

---

## 1. Via Rápida vs. Validação Completa (CI Proporcional)

Assim como o repositório irmão do emulador, este projeto aplica **regras proporcionais ao que foi alterado**: contribuidores que corrigem documentação não precisam compilar WASM ou Rust nem rodar a suíte completa de testes.

| Tipo de Alteração | O que é exigido | O que é dispensado | Bot & Aprovação Automática |
| :--- | :--- | :--- | :--- |
| **Documentação (`docs-only`)**<br>Arquivos `.md`, `.txt`, diagramas | Conteúdo limpo (zero segredos/caminhos pessoais) e links saudáveis | `npm test`, `cargo test`, build WASM e formato rígido de título | Recebe `documentation` + `docs-only`, título padronizado se necessário e **aprovação automática (`APPROVE`)** |
| **Código Web / Backend / Engine / Testes**<br>`backend/`, `frontend/`, `engine/`, `cloudflare/`, `testes/` | Título Conventional Commit, zero violações da linha de desenvolvimento e `npm test` 100% verde | Build Rust (se não alterou `launcher/`) | Recebe `area/*` + `size/*` + `kind/*` e **aprovação automática** após CI verde |
| **Launcher Rust**<br>`Código Fonte - Aion Web Port/launcher/` | Título Conventional Commit, `cargo test` e `cargo build --release` verdes | `npm test` (se não alterou Node/Frontend) | Recebe `area/launcher-rust` e **aprovação automática** após CI verde |
| **Governança `.github/` por Terceiros**<br>Workflows, scripts CI ou `CODEOWNERS` | Revisão estática limpa + auditoria humana obrigatória | — | Auto-aprovação bloqueada por segurança; requer revisão manual do administrador (`@kamidaki`) |
| **Pull Requests do Administrador (`@kamidaki`)** | Relatório consultivo preservado | Imunidade administrativa nos workflows e no PR Bot | Pode abrir PR, aprovar e realizar merge sem bloqueio de testes ou validações |

---

## 2. Automação do Repositório (Dependabot, Bot Revisor, Labels e `/autofix`)

```mermaid
sequenceDiagram
    autonumber
    actor Dev as Contribuidor
    participant GH as GitHub Pull Request
    participant Check as PR Automated Review (Analisador Confiável da Branch Base)
    participant CI as CI Proporcional (ci.yml + commitlint.yml)
    participant Bot as PR Bot Revisor (pr_bot.js)

    Dev->>GH: Abre Pull Request (docs-only ou código)
    GH->>Check: Executa pr_analyzer.py confiável (segredos, .pak, sintaxe, linha de desenvolvimento)
    GH->>CI: Executa commitlint + testes proporcionais (Node/Rust)
    Check-->>Bot: Publica artefato verificado por PR + commit SHA
    CI-->>Bot: Reporta status dos checks
    alt Todas as verificações válidas (sem tocar .github/ por terceiro)
        Bot->>GH: Aplica labels, comentário consolidado e APPROVE automático
    else Falha ou pendência em PR externo
        Bot->>GH: Sinaliza arquivo/linha exatos (bot/needs-attention) e solicita ajustes
    end
```

1. **Dependabot (`.github/dependabot.yml`):** Monitoramento semanal automatizado para `npm` (`Código Fonte - Aion Web Port`), `cargo` (`launcher`), `gradle` (`android-webview`) e `github-actions`.
2. **Revisão e Aprovação Automática (`.github/workflows/pr-review-checks.yml` + `pr-bot-reviewer.yml`):**
   - O analisador `pr_analyzer.py` é sempre executado a partir da branch base confiável (`main`), impedindo adulteração por forks externos em repositório público.
   - O Bot aplica labels por **área** (`area/engine-wasm`, `area/renderer-ral`, `area/effects`, `area/ui-xml`, `area/network`, `area/server-gateway`, `area/launcher-rust`, `area/android-webview`, `area/ci`), **tipo** (`kind/*`, `documentation`, `docs-only`) e **tamanho** (`size/XS` a `size/XL`), publica um comentário consolidado único e submete `APPROVE` oficial quando todas as validações passam.
3. **Comando `/autofix` no PR (`.github/workflows/pr-autofix.yml`):**
   - Para branches do próprio repositório, comentar `/autofix` corrige automaticamente `CRLF -> LF` em workflows/scripts, espaços sobrando no fim de linhas e quebra de linha EOF usando o script confiável da branch padrão.
4. **Imunidade do Administrador (`@kamidaki`):**
   - Replicando o comportamento do emulador, workflows (`ci.yml`, `commitlint.yml`, `pr-review-checks.yml`) e `pr_bot.js` garantem bypass completo ao proprietário/administrador do repositório, que pode criar PRs e efetuar merge sem precisar aguardar ou passar por todas as validações (junto à regra de bypass configurada em *Settings -> Rules / Branch protection*).

---

## 3. Padrão de Commits e Títulos de Pull Request

Para alterações de código, utilize **Conventional Commits** em Português (`PT-BR`), com escopo opcional:

```text
feat(xml-ui): adicionar novo widget declarativo no hud desktop
fix(character-rendering): corrigir normalizacao de sub-malha espelhada
security(backend): restringir origens cross-origin em rotas administrativas
perf(renderer): otimizar cache de texturas BCn no WebGPUBackend
docs: atualizar documentacao em portugues e ingles
```

Tipos aceitos: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`, `security`, `l10n`.

---

## 4. Critérios Técnicos Obrigatórios para Código

| Regra | Exigência Aplicada | Verificação Automatizada |
| :--- | :--- | :--- |
| **Modularidade Arquitetural** | Proibido criar arquivos acima de `1.000` linhas em `backend/`, `frontend/` e `engine/`, arquivos soltos na raiz de `engine/src/` ou dependências circulares. | [`architecture_modularity.test.js`](Documentos-Ferramentas-Utilidades/testes/architecture_modularity.test.js) |
| **Testes Integrais** | Alterações funcionais devem passar em 100% da suíte Node.js/WASM (`npm test`) e Rust (`cargo test`), sem desabilitar asserções. | `.github/workflows/ci.yml` + [`Documentos-Ferramentas-Utilidades/testes/`](Documentos-Ferramentas-Utilidades/testes/) |
| **Separação Fonte vs Produção** | Binários finais (`.wasm`, `.exe`, `node_modules`) não pertencem a `Código Fonte - Aion Web Port/` e ferramentas de dev não pertencem a `Compilação Final/`. | [`build and publish.bat`](Código%20Fonte%20-%20Aion%20Web%20Port/build%20and%20publish.bat) |
| **Zero Caminhos Fixos, Segredos e Emojis** | Proibido gravar caminhos locais pessoais, credenciais reais, `.env`, emojis Unicode ou arte ASCII. | `ConfigManager.runAutomatedAudit()` + `pr_analyzer.py` |
| **Documentação Bilíngue Sincronizada** | Alterações documentais devem manter `PT-BR` como principal e atualizar o par inglês `.en.md`. | Revisão documental |

---

## 5. Validação Local e Formulário de PR

```powershell
# Suíte completa Node.js + WASM + segurança + modularidade
npm --prefix "Código Fonte - Aion Web Port" test

# Testes unitários do Launcher em Rust
cargo test --manifest-path "Código Fonte - Aion Web Port\launcher\Cargo.toml"

# Pipeline completo de build, validação e publicação standalone
cmd /c "Código Fonte - Aion Web Port\build and publish.bat"
```

Ao abrir um Pull Request, utilize o formulário [`.github/PULL_REQUEST_TEMPLATE.md`](.github/PULL_REQUEST_TEMPLATE.md). Mais detalhes sobre testes e CI estão em [`Documentos-Ferramentas-Utilidades/documentacao/desenvolvimento-testes.md`](Documentos-Ferramentas-Utilidades/documentacao/desenvolvimento-testes.md).
