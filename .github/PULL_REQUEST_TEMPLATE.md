## Resumo das Alteracoes

<!-- Descreva objetivamente o que este Pull Request corrige, implementa ou documenta. -->

Fixes #(issue)

---

> [!IMPORTANT]
> **OBRIGATORIEDADE DE SEGUIR A LINHA DE DESENVOLVIMENTO:**
> - **Alvo Inicial Obrigatorio:** O desenvolvimento atual foca exclusivamente no **cliente e emulador Aion Classic 5.0** ate consolidar uma base estavel e jogavel (compatibilidade modular com Retail NA/EU e Classic EU faz parte da Fase 4).
> - **100% Nativo no Navegador (Zero Streaming):** Toda renderizacao 3D (**WebGPU / WebGL2**), fisica (**CryPhysics**), audio, decodificacao de ativos e criptografia devem executar no navegador via **WebAssembly (C++20)**. Qualquer tentativa de video/frame streaming sera rejeitada.
> - **Comunicacao Oficial (PT-BR):** Discussoes tecnicas e alinhamento de contribuicoes ocorrem exclusivamente no Discord oficial em **Portugues-Brasil (PT-BR)**.

> [!TIP]
> **Contribuicao exclusiva de Documentacao (`.md`, diagramas, `README`, `Documentos-Ferramentas-Utilidades/documentacao/`, `RoadMap/`)?**
> Voce esta na **Via Rapida (`docs-only`)**! **NAO** e necessario executar `npm test`, compilar C++/WASM nem compilar o Launcher em Rust (`cargo test`) — o Bot Revisor classifica, aplica labels e aprova automaticamente assim que as verificacoes leves passarem.

---

## Componente Afetado

- [ ] **Documentacao (`.md` / Guias / RoadMap / Diagramas — Via Rapida `docs-only`)**
- [ ] `Engine WebAssembly C++20` (`Código Fonte - Aion Web Port/engine/`)
- [ ] `Renderizador WebGPU / WebGL2, Cena 3D & Efeitos` (`Código Fonte - Aion Web Port/frontend/js/ral/`, `js/scene/`, `js/effects/`)
- [ ] `Interface XML / HUD Desktop & Mobile / Audio` (`Código Fonte - Aion Web Port/frontend/ui/xml/`, `js/ui/`, `js/audio/`)
- [ ] `Protocolo Classic 5.0 & Gateway Host` (`Código Fonte - Aion Web Port/frontend/js/net/`, `backend/`, `cloudflare/`)
- [ ] `Launcher Desktop Rust` (`Código Fonte - Aion Web Port/launcher/`)
- [ ] `Container Android WebView` (`Código Fonte - Aion Web Port/android-webview/`)
- [ ] `Automacao / CI / Testes` (`.github/`, `Documentos-Ferramentas-Utilidades/testes/`, `scripts/`)

---

## Checklist Proporcional ao Tipo de Mudanca

### Obrigatorio para qualquer PR
- [ ] **Linha de Desenvolvimento:** A mudanca respeita estritamente o roadmap oficial (alvo inicial Aion Classic 5.0, execucao 100% browser-native sem streaming e organizacao de diretorios do repositorio).
- [ ] **Zero Vazamentos e Zero Binarios Proprietarios:** Nenhuma credencial real, token, webhook privado, `.env`, caminho local pessoal (`C:\Users\<usuario>\...`, `D:\AionCliente\...`) ou arquivo proprietario (`.pak`, `.dll`, `Aion.bin`) foi incluido.
- [ ] **Idioma & Sincronizacao:** O idioma padrao (**Portugues-Brasil / PT-BR**) foi preservado (e a versao correspondente em ingles `.en.md` foi atualizada caso altere documentacao).

### Aplicavel apenas para alteracoes de codigo *(contribuidores de `.md` podem ignorar)*
- [ ] **Modularidade Arquitetural:** Sem monolitos > 1.000 linhas, sem dependencias circulares e sem emojis Unicode no codigo.
- [ ] **Validacao Proporcional:** Executado `npm --prefix "Código Fonte - Aion Web Port" test` (se alterou JS/WASM/Backend) ou `cargo test --manifest-path "Código Fonte - Aion Web Port\launcher\Cargo.toml"` (se alterou `launcher/`).

---

## Evidencias e Registros de Teste *(opcional para PRs de documentacao)*

<!-- Para codigo: informe logs de build/testes ou prints relevantes. Para docs: um breve resumo ja basta. -->
