# Manual de Desenvolvimento — AION WEB ENGINE
## Compilação, Arquitetura de Código e Ciclo de Vida de Testes

Este documento orienta desenvolvedores e contribuidores técnicos sobre a estrutura interna do código-fonte e o pipeline de compilação.

---

## 1. Estrutura do Código-Fonte

```text
AION-WEB-ENGINE/
├── launcher/               # Código-fonte Rust do Launcher GUI
│   ├── Cargo.toml          # Manifesto de dependências do Rust
│   ├── build.rs            # Build script do compilador (recursos Windows)
│   └── src/main.rs         # Implementação gráfica com eframe / egui
│
├── server/                 # Camada de orquestração backend (Node.js)
│   ├── AionHostEngine.js   # Controle de ciclo de vida do Aion.bin
│   ├── AppDataManager.js   # Isolamento de AppData e diretórios locais
│   ├── ConfigManager.js    # Gerenciador de .env com cache LRU
│   ├── GeoIPService.js     # Firewall geográfico e restrição BR/LAN
│   ├── GitHubUpdater.js    # Motor de atualização com verificação SHA-256
│   ├── Logger.js           # Logging estruturado de eventos de segurança
│   ├── SceneServer.js      # Servidor WebSocket para RPC e cena
│   ├── SecurityShield.js   # WAF, rate limiting e defesa anti-bruteforce
│   └── SessionManager.js   # Controle estrito de sessão única e fila
│
├── public/                 # Interface web do jogador e painel admin
│   ├── admin/              # Dashboard administrativo e Stream TV
│   ├── assets/             # Ícones, modelos geométricos e manifestos
│   ├── js/                 # Renderizador WebGPU/WebGL2 e input bridge
│   └── index.html          # Viewport principal do jogador
│
└── tests/                  # Suíte de testes automatizados
    ├── aaa_reconstruction.test.js
    ├── corrective_audit_suite.test.js
    ├── graphics_backends.test.js
    ├── rea_acceptance.test.js
    ├── server_e2e.test.js
    ├── session_security.test.js
    └── webport_requirements.test.js
```

---

## 2. Compilação do Launcher Nativo (Rust)

O Launcher portátil é desenvolvido em Rust utilizando `eframe`/`egui`.

### Para Compilar em Modo Release:
```powershell
cd launcher
cargo build --release
```
O executável compilado será gerado em `launcher/target/release/aion_web_port.exe`.  
Para atualizar a versão na raiz do repositório:
```powershell
Copy-Item launcher\target\release\aion_web_port.exe "..\Aion Web Port.exe" -Force
```

---

## 3. Execução dos Testes Automatizados

Antes de submeter qualquer Pull Request, a suíte completa de testes deve ser executada e obter 100% de aprovação:

```powershell
npm test
```

### Executar Suítes Específicas:
- **Segurança de Sessão:** `npm run test:security`
- **Backends Gráficos:** `npm run test:graphics`
- **Auditoria REA:** `npm run test:rea`
- **Requisitos de Arquitetura:** `npm run test:webport`
