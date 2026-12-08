# Sistema de Build, Compilação WASM e Publicação — AION WEB ENGINE

Versão em inglês: [English version](./sistema-build.en.md)

---

## 1. Pipeline Oficial (`build and publish.bat`)

O ponto único de compilação e publicação do projeto reside em [`Código Fonte - Aion Web Port/build and publish.bat`](../../Código%20Fonte%20-%20Aion%20Web%20Port/build%20and%20publish.bat). Ele opera com caminhos relativos à raiz do repositório, funciona a partir de qualquer diretório de invocação e prepara tudo em área de preparação isolada antes de atualizar [`Compilação Final/`](../../Compilação%20Final/).

```mermaid
flowchart TD
    S1["1. Localizar Raiz e Validar Pré-Requisitos<br/>(Node.js >= 20, npm, Cargo/Rust, Emscripten/CMake/Ninja, Python)"]
    S1 --> S2["2. Instalar/Verificar Dependências Node.js<br/>(Código Fonte - Aion Web Port/node_modules)"]
    S2 --> S3["3. Compilar Engine C++20 WebAssembly<br/>(engine/build_wasm.bat -> -O3 -flto -msimd128 -> aion_cryengine.wasm)"]
    S3 --> S4["4. Compilar Launcher Desktop em Rust<br/>(launcher/Cargo.toml -> cargo build --release -> aion_web_engine.exe)"]
    S4 --> S5["5. Validar Sintaxe Backend/Frontend + Executar Suítes<br/>(npm test + cargo test)"]
    S5 -->|"Qualquer Falha Aborta"| ERR["Interrupção Segura<br/>(Compilação Final preservada)"]
    S5 -->|"100% Aprovado"| S6["6. Montar Publicação Standalone em Compilação Final/<br/>(backend/, frontend/ completo com js/wasm/ + wasm/, Aion Web Engine.exe, npm ci --omit=dev)"]
    S6 --> S7["7. Validar Grafo ESM Frontend + Gerar SHA256SUMS, release_manifest.json e ZIP v1.2.9<br/>+ Relatório Técnico em Documentos-Ferramentas-Utilidades/relatorios/"]
```

---

## 2. Sub-builds Técnicos Verificados

### 2.1 Engine C++20 em WebAssembly (`Código Fonte - Aion Web Port/engine/`)
- **Sistema Modular:** `CMake` + `Ninja` via toolchain Emscripten (`emcmake cmake` / `em++`), acionado por [`engine/build_wasm.bat`](../../Código%20Fonte%20-%20Aion%20Web%20Port/engine/build_wasm.bat), com [`CMakeLists.txt`](../../Código%20Fonte%20-%20Aion%20Web%20Port/engine/CMakeLists.txt) orquestrando `5` módulos em `engine/cmake/` (`StageCryCommon`, `StageCryPhysics`, `StageCryAnimation`, `StageThirdPartyWasm`, `EngineSources`) sobre `56` módulos C/C++ em `engine/src/{core,graphics,animation,physics,data,media,net,exports}/`.
- **Flags de Produção:** `-O3 -flto -msimd128`, `INITIAL_MEMORY=64MB`, `ALLOW_MEMORY_GROWTH=1`, `MAXIMUM_MEMORY=2GB` (`2147483648`), ambiente `-sENVIRONMENT=web,worker,node`.
- **Exports:** Controlados explicitamente pelo arquivo de resposta [`exported_functions.json`](../../Código%20Fonte%20-%20Aion%20Web%20Port/engine/exported_functions.json) (`374` símbolos C exportados em `@exported_functions.json`).
- **Destino de Saída:** Variável `AION_WASM_OUTPUT_DIR` direcionando `aion_cryengine.wasm` e `aion_cryengine.js` diretamente para [`Compilação Final/frontend/wasm/`](../../Compilação%20Final/frontend/wasm/), mantendo [`Código Fonte - Aion Web Port/frontend/`](../../Código%20Fonte%20-%20Aion%20Web%20Port/frontend/) livre de binários compilados.

### 2.2 Launcher Desktop em Rust (`Código Fonte - Aion Web Port/launcher/`)
- **Manifesto:** [`launcher/Cargo.toml`](../../Código%20Fonte%20-%20Aion%20Web%20Port/launcher/Cargo.toml) (`name = "aion_web_engine"`, `version = "1.2.9"`).
- **Recursos Embutidos:** [`build.rs`](../../Código%20Fonte%20-%20Aion%20Web%20Port/launcher/build.rs) e [`resource.rc`](../../Código%20Fonte%20-%20Aion%20Web%20Port/launcher/resource.rc) aplicam o ícone original [`app_icon.ico`](../../Código%20Fonte%20-%20Aion%20Web%20Port/launcher/app_icon.ico) e os metadados PE Win32 (`CompanyName = "Lost Academy Group"`, `ProductName = "AION WEB ENGINE"`, `ProductVersion = "1.2.9.0"`, `FileVersion = "1.2.9.0"`), enquanto `src/main.rs` incorpora via `include_bytes!` os ícones de interface, logotipo e backdrop para operação independente em [`Compilação Final/`](../../Compilação%20Final/).
- **Saída Publicada:** `Compilação Final/Aion Web Engine.exe`.

### 2.3 Backend Node.js, Frontend Web e Gate de Integridade ESM
- **Backend (`backend/`):** `27` módulos ESM nativos Node.js organizados por domínio (`runtime/`, `http/`, `routes/`, `session/`, `vfs/`, `updater/` e serviços centrais) com dependência única de runtime (`ws` instalada via `npm ci --omit=dev` dentro de `Compilação Final/`).
- **Validação Sintática Integral (Etapa 3):** Percorre todos os arquivos `.js` de `backend/` e `frontend/` (`149` módulos na v1.2.9, incluindo `frontend/js/wasm/`, `frontend/js/ui/xml/` e `frontend/js/effects/`), ignorando exclusivamente `node_modules/` e os binários compilados em `frontend/wasm/`.
- **Frontend (`frontend/`) & Exclusão Qualificada no Staging:** O `robocopy` utiliza `/XD "%SRC_ROOT%\frontend\wasm"` (caminho absoluto qualificado para excluir exclusivamente os binários pré-existentes da pasta raiz `frontend/wasm/` e preservar integralmente todos os módulos em `frontend/js/wasm/`).
- **Gate Automático de Grafo ESM (Etapa 7):** Antes de promover `.staging-build` para `Compilação Final/`, o script verifica a presença obrigatória de `frontend/js/wasm/CryEngineWasmClient.js` e percorre recursivamente todo o grafo `import` / `export` a partir de `frontend/js/app.js` e `frontend/admin/admin.js`, abortando a publicação em caso de qualquer módulo ausente.
- **Resiliência de Bootstrap & Service Worker:** `frontend/index.html` e `js/app.js` contam com tratamento de `document.readyState` e watchdog de erro em `#loading-status-text`; [`sw.js`](../../Código%20Fonte%20-%20Aion%20Web%20Port/frontend/sw.js) versiona o cache em `aion-web-engine-static-v1.4.0` (incluindo definições `.xml`).

---

## 3. Limpeza de Artefatos Antigos e Idempotência

Execuções consecutivas de `build and publish.bat`:
1. Recompilam os alvos sem gravar binários em `Código Fonte - Aion Web Port/frontend/`.
2. Promovem `.staging-build` transacionalmente com backup automático (`:rollback_final`) e executam `cargo test`, `npm test` e `ConfigManager.runAutomatedAudit()`, revertendo integralmente `Compilação Final/` caso qualquer validação falhe.
3. Limpam arquivos obsoletos da staging e sincronizam `Compilação Final/` preservando a árvore compilada limpa e reprodutível.
4. Gravarem o relatório de execução com hashes SHA-256 em [`Documentos-Ferramentas-Utilidades/relatorios/`](../relatorios/).
