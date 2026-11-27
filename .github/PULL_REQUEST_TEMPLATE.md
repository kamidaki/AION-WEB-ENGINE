## Resumo das Alteracoes

<!-- Descreva de forma simples e direta o que este Pull Request corrige, melhora ou documenta. -->

Fixes #(issue)

---

> [!TIP]
> **Contribuicao simples ou apenas de Documentacao (`.md`, correcao de texto, diagramas, `README`, `docs/`, `DOC/`)?**
> Voce esta na **Via Rapida (`docs-only`)**! **NAO** e necessario executar `npm test`, compilar C++/WASM nem compilar o Launcher em Rust (`cargo build`) — o Bot Revisor classifica, aplica labels e aprova automaticamente o seu Pull Request assim que as verificacoes leves passarem.

---

## Componente Afetado

- [ ] **Documentacao (`.md` / Guias / Diagramas / Correcoes Textuais — Via Rapida `docs-only`)**
- [ ] `Engine WebAssembly` (`engine-wasm/` — CryEngine C/C++ -> `.wasm`)
- [ ] `Renderizador WebGPU / WebGL2` (`public/js/ral/`, `public/js/scene/`)
- [ ] `Interface XML / Audio / Input` (`public/js/ui/`, `public/js/audio/`)
- [ ] `Rede & Gateway Host` (`public/js/net/`, `server/` — `/ws/aion`, sessoes e VFS do Host)
- [ ] `Launcher Desktop Rust` (`launcher/`)
- [ ] `Automacao / CI` (`.github/`, `scripts/`, `tests/`)

---

## Checklist Proporcional ao Tipo de Mudanca

### Aplicavel a qualquer PR
- [ ] Nenhuma credencial real, token privado, IP interno ou caminho pessoal local do PC foi incluido.
- [ ] O idioma padrao do projeto (**Portugues / PT-BR**) foi preservado.

### Aplicavel apenas se voce alterou codigo (`engine-wasm/`, `public/`, `server/`, `launcher/`) *(contribuidores de `.md` podem ignorar)*
- [ ] **Diretriz Web Nativa:** A implementacao executa o motor 100% no navegador (WASM + WebGPU/WebGL2), respeitando a regra absoluta de arquitetura do projeto.
- [ ] **Validacao Proporcional:** Executado `npm test` (se alterou JS/WASM/Server) ou `cargo test` (se alterou `launcher/`).

---

## Observacoes ou Evidencias *(opcional para PRs simples e de documentacao)*

<!-- Para mudancas de codigo, adicione um breve resumo ou log se desejar. Para documentacao ou ajustes simples, nenhuma acao extra e necessaria. -->
