# Manual de Desenvolvimento — AION WEB ENGINE
## Compilação, Arquitetura Tri-Camadas e Ciclo de Vida de Testes

Este documento orienta desenvolvedores e contribuidores técnicos sobre a estrutura interna do código-fonte, a separação rigorosa entre as três camadas tecnológicas (Navegador, Rust e C++) e o pipeline oficial de compilação.

---

## 1. Estrutura Modular Tri-Camadas

```text
AION-WEB-ENGINE/
├── launcher/                       # CAMADA RUST & C++ (Launcher & Bridge Nativo)
│   ├── Cargo.toml                  # Manifesto com os binários aion_web_port e aion_bridge
│   ├── build.rs                    # Compila wic_jpeg.cpp via cc::Build e vincula ole32/windowscodecs
│   ├── resource.rc                 # Metadados e manifesto Windows
│   └── src/
│       ├── main.rs                 # Launcher Desktop & Central Administrativa (egui / eframe)
│       ├── bridge_main.rs          # Daemon aion_bridge (Job Object, SHM, WASAPI áudio, input)
│       ├── client_profiles.rs      # Detecção autônoma de perfis de cliente CryEngine
│       ├── wic_jpeg.cpp            # Núcleo C++: Conversor WIC SIMD (BGRA -> BGR 24bpp)
│       └── discord_webhook/        # Telemetria e despachador assíncrono de eventos
│
├── server/                         # CAMADA DE ORQUESTRAÇÃO & INFRAESTRUTURA (Node.js)
│   ├── server.js                   # Servidor HTTP/HTTPS, auto port hunt (3000-3050) e rotas
│   ├── AionHostEngine.js           # Orquestração do processo Aion.bin e ponte com aion_bridge
│   ├── AppDataManager.js           # Isolamento estrito de AppData (temp, logs, cache, state)
│   ├── ConfigManager.js            # Gerenciamento de .env com cache LRU e validação
│   ├── GeoIPService.js             # Firewall geográfico (BR/LAN) e anti-spoofing
│   ├── GitHubUpdater.js            # Auto-update desacoplado com manifesto SHA-256 e rollback
│   ├── Logger.js                   # Logging estruturado de auditoria e segurança
│   ├── SceneServer.js              # Servidor WebSocket (/ws/scene), RPC e broadcast
│   ├── SecurityShield.js           # WAF de aplicação, rate limiting e sanitização
│   ├── SessionManager.js           # Governança multi-sessão, fila de espera e desconexão segura
│   └── native/
│       └── aion_bridge.exe         # Binário compilado do bridge nativo Rust/C++
│
├── public/                         # CAMADA NAVEGADOR (Interface Web & Viewport)
│   ├── index.html                  # Viewport principal com canvas e HUD do jogador
│   ├── css/style.css               # Estilização cinematográfica e interface responsiva
│   ├── admin/                      # Central administrativa web legada (fallback do executável)
│   ├── assets/                     # Modelos 3D extraídos, texturas e manifestos autênticos
│   └── js/
│       ├── app.js                  # Ponto de entrada do cliente web e orquestração de eventos
│       ├── net/                    # Monitor de conexão e reconexão automática com jitter
│       ├── ral/                    # Render Abstraction Layer (WebGPU prioritário, WebGL2 fallback)
│       ├── scene/                  # AionScene (quad presentation, raycasting e interpolação)
│       ├── security/               # Gerenciador de sessão e proteção contra multi-abas
│       ├── storage/                # AssetCache com IndexedDB e CacheStorage
│       ├── ui/                     # Gerenciador de cursores autênticos e controles touchscreen
│       └── utils/                  # Polyfills criptográficos universais (UUID e SHA-256)
│
├── cloudflare/                     # INFRAESTRUTURA DE BORDA & TÚNEIS
│   ├── worker.js                   # Cloudflare Edge Worker Shield (anti-bot, WAF, rate limit)
│   ├── cloudflared.yml             # Regras de roteamento de túnel Argo (porta 443 sem porta visível)
│   └── start_cloudflare_tunnel.bat # Script de inicialização do túnel local
│
└── tests/                          # SUÍTE DE TESTES AUTOMATIZADOS (107 TESTES)
    ├── aaa_engineering_directive.test.js
    ├── aaa_reconstruction.test.js
    ├── administrative_migration_and_security.test.js
    ├── botw_interaction_audit_suite.test.js
    ├── corrective_audit_suite.test.js
    ├── graphics_backends.test.js
    ├── rea_acceptance.test.js
    ├── server_e2e.test.js
    ├── session_security.test.js
    └── webport_requirements.test.js
```

---

## 2. Compilação dos Binários Nativos (C++ & Rust)

A infraestrutura nativa é composta por dois executáveis de alta performance com responsabilidades estritamente separadas:
1. `Aion Web Port.exe` (Rust): Launcher gráfico, governança de processos e central administrativa autônoma.
2. `aion_bridge.exe` (C++): Núcleo nativo de execução do jogo, pipeline gráfico WIC SIMD, alinhamento offscreen em kernel-space, injeção de inputs e memória compartilhada com `version.dll`.

### 2.1 Pré-Requisitos de Compilação
- **MSVC C++ Build Tools:** Visual Studio 2022 C++ Tools (fornece `cl.exe` e SDK do Windows 10/11 para compilar `server/native/aion_bridge.cpp` e `launcher/src/wic_jpeg.cpp`).
- **Rust Toolchain:** `rustc` 1.80+ e `cargo` instalados (`rustup default stable-x86_64-pc-windows-msvc`).

### 2.2 Pipeline de Compilação Release
Execute no PowerShell a partir da raiz do projeto:

```powershell
# 1. Compile o núcleo nativo C++ (aion_bridge.exe)
.\scripts\build_cpp_bridge.bat

# 2. Compile o launcher administrativo Rust (Aion Web Port.exe)
cd launcher
cargo build --release --bin aion_web_port
cd ..

# 3. Sincronize o executável principal na raiz do repositório
Copy-Item launcher\target\release\aion_web_port.exe "Aion Web Port.exe" -Force
Copy-Item launcher\target\release\aion_web_port.exe "dist\Aion Web Port.exe" -Force
```

### 2.3 Compilação Automatizada de Release
Para compilar e empacotar a distribuição completa em um único comando:

```powershell
node scripts/build_release.js
```

O script automatiza a compilação do núcleo C++ via `scripts/build_cpp_bridge.bat`, a compilação do launcher Rust via `cargo build --release`, a geração de hashes SHA-256 e o empacotamento do arquivo zip de distribuição em `dist/`.

---

## 3. Execução da Suíte de Testes Automatizados

A conformidade técnica da solução é aferida por 10 suítes de testes automatizados totalizando 107 verificações rigorosas:

```powershell
# Execução completa da suíte
npm test
```

A saída esperada deve relatar 100% de sucesso sem qualquer teste falho ou ignorado:
```text
[INFO] tests 107
[INFO] suites 5
[INFO] pass 107
[INFO] fail 0
[INFO] cancelled 0
[INFO] skipped 0
[INFO] todo 0
```

### 3.1 Executar Suítes Específicas:
- **Diretiva de Engenharia AAA+:** `node --test tests/aaa_engineering_directive.test.js`
- **Segurança de Sessão:** `npm run test:security`
- **Backends Gráficos (WebGPU/WebGL2):** `npm run test:graphics`
- **Auditoria e Aceitação REA:** `npm run test:rea`
- **Requisitos de Arquitetura WebPort:** `npm run test:webport`
- **Centralização Administrativa e Cloudflare:** `node --test tests/administrative_migration_and_security.test.js`
- **Testes Unitários do Launcher Rust:** `cargo test --manifest-path launcher/Cargo.toml`
