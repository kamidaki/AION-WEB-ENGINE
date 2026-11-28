# Guia de Contribuição e Fluxo de Pull Requests — AION WEB ENGINE

Versão em inglês: [English version](Documentos-Ferramentas-Utilidades/documentacao/en/CONTRIBUTING.en.md)

> [!IMPORTANT]
> **REGRAS PROPORCIONAIS E DIRETRIZES INEGOCIÁVEIS:**
> 1. **Diretriz Permanente:** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`. Toda execução gráfica, física, sonora e criptográfica roda localmente no navegador via WebAssembly + WebGPU/WebGL2.
> 2. **Estrutura Exclusiva de Diretórios:** Código de desenvolvimento permanece isolado em [`Código Fonte - Aion Web Port/`](Código%20Fonte%20-%20Aion%20Web%20Port/), artefatos compilados em [`Compilação Final/`](Compilação%20Final/) e testes/documentos/utilidades em [`Documentos-Ferramentas-Utilidades/`](Documentos-Ferramentas-Utilidades/).
> 3. **Zero Ativos Proprietários:** Jamais comitar `.pak`, `.dll`, `Aion.bin`, `.lib` ou `.pdb` proprietários (única exceção de UI aberta: [`z_UI_WebPort.pak`](Documentos-Ferramentas-Utilidades/ferramentas/customizacao-ui/z_UI_WebPort.pak)).
> 4. **Idioma Padrão:** Documentação técnica e mensagens de commit adotam Português do Brasil (`PT-BR`), com versão inglesa paralela vinculada no topo.

---

## 1. Fluxo Automatizado de Revisão e CI Proporcional

```mermaid
sequenceDiagram
    autonumber
    actor Dev as Contribuidor
    participant GH as GitHub Pull Request
    participant Bot as PR Bot (.github/scripts/pr_analyzer.py)
    participant CI as Pipeline CI (.github/workflows/ci.yml)

    Dev->>GH: Abre Pull Request (docs-only ou alteração de código)
    GH->>Bot: Analisa escopo, segredos, caminhos fixos e formatação
    alt Alteração exclusiva de documentação (docs-only)
        CI-->>GH: Via rápida sem suítes pesadas de Node/Rust
        Bot->>GH: Rotula docs-only e aprova automaticamente (APPROVE)
    else Alteração de código (backend, frontend, engine, launcher, testes)
        CI->>GH: Executa npm test (--prefix "Código Fonte - Aion Web Port") e cargo build
        Bot->>GH: Submete revisão favorável após aprovação integral das checagens
    end
```

---

## 2. Critérios Técnicos Obrigatórios

| Regra | Exigência Aplicada | Verificação Automatizada |
| :--- | :--- | :--- |
| **Modularidade Arquitetural** | Proibido introduzir monolitos acima de `1.000` linhas, arquivos soltos em `engine/src/` ou dependências circulares em `backend/`, `frontend/` e `engine/`; manter responsabilidades separadas por domínio e preservar fachadas públicas. | [`architecture_modularity.test.js`](Documentos-Ferramentas-Utilidades/testes/architecture_modularity.test.js) |
| **Testes Integrais** | Alterações funcionais devem passar em 100% dos testes (`npm test` — 247 casos — e `cargo test` — 14 casos — quando aplicável), sem pular asserções. | `.github/workflows/ci.yml` + [`Documentos-Ferramentas-Utilidades/testes/`](Documentos-Ferramentas-Utilidades/testes/) |
| **Separação Fonte vs Produção** | Binários finais (`.wasm`, `.exe`, `node_modules`) não pertencem ao código-fonte e ferramentas de dev não pertencem a [`Compilação Final/`](Compilação%20Final/). | Revisão estrutural e [`build and publish.bat`](Código%20Fonte%20-%20Aion%20Web%20Port/build%20and%20publish.bat) |
| **Zero Caminhos Fixos e Segredos** | Proibido gravar caminhos locais de máquina (`C:\`, `D:\` em runtime), credenciais, IPs operacionais ou `.env` reais. | `ConfigManager.runAutomatedAudit()` + `pr_analyzer.py` |
| **Zero Emojis e Arte ASCII** | Código-fonte, documentação e interfaces devem evitar emojis Unicode e arte ASCII; utilizar diagramas Mermaid e tabelas Markdown. | [`cloud_isolation_and_telemetry.test.js`](Documentos-Ferramentas-Utilidades/testes/cloud_isolation_and_telemetry.test.js) |
| **Idioma Bilíngue nos Docs** | Documentos oficiais usam padrão `PT-BR` (`arquivo.md`) com par opcional inglês (`arquivo.en.md`) linkado no cabeçalho. | Revisão documental |

---

## 3. Como Executar Validações Localmente

```powershell
# Executar auditoria e suíte completa Node.js + WASM
npm --prefix "Código Fonte - Aion Web Port" test

# Validar compilação e testes unitários do Launcher em Rust
cargo test --manifest-path "Código Fonte - Aion Web Port\launcher\Cargo.toml"

# Executar pipeline completo de compilação, teste e publicação em Compilação Final
cmd /c "Código Fonte - Aion Web Port\build and publish.bat"
```

Mais detalhes arquiteturais e de contribuição estão disponíveis em [`Documentos-Ferramentas-Utilidades/documentacao/desenvolvimento-testes.md`](Documentos-Ferramentas-Utilidades/documentacao/desenvolvimento-testes.md).
