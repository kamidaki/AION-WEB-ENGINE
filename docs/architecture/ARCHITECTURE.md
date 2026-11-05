# Arquitetura do Sistema — AION WEB ENGINE
## Motor Web, Camada de Execução Headless e Viewport Multi-Backend

O **AION WEB ENGINE** é uma infraestrutura de orquestração e portabilidade web projetada para executar o cliente de Aion Classic no navegador sem exigir streaming de vídeo em servidores remotos ou instalação de clientes modificados pelos jogadores.

---

## 1. Topologia Geral do Sistema

A arquitetura desacopla a orquestração do servidor web, a emulação de rede e a apresentação gráfica no navegador:

```mermaid
flowchart TB
    subgraph Client ["Navegador do Jogador"]
        UI["Interface Web (HTML5 / CSS3)"]
        RAL["Render Abstraction Layer (RAL)"]
        RAL --> WebGPU["Backend WebGPU (Primário)"]
        RAL --> WebGL2["Backend WebGL 2.0 (Fallback)"]
        Audio["WebAudio Context"]
        Input["Zero-Delay Native Input Bridge"]
    end

    subgraph Server ["Aion Web Engine (Node.js :3000)"]
        HTTP["Servidor HTTP (Gzip + ETag)"]
        WAF["GeoIP Firewall & WAF"]
        SM["SessionManager (Strict Single-Session)"]
        WS["SceneServer (/ws/scene)"]
        Updater["GitHubUpdater (Auto-Update Desacoplado)"]
        Config["ConfigManager (Dynamic LRU Cache)"]
    end

    subgraph Host ["Processo Hospedeiro Compartilhado"]
        Bin["Aion.bin (-webPort)"]
        DLL["version.dll (Dual Mode / Hooks)"]
        Capture["Window Capture / Frame Buffer"]
    end

    UI <--> HTTP
    Input --> WS
    WS <--> Server
    Server <--> Bin
    Bin <--> DLL
    Capture --> WS
```

---

## 2. Camadas Principais

### 2.1 Camada Web (Frontend)
- **Render Abstraction Layer (RAL):** Interface unificada (`IRenderBackend`) compatível com WebGPU e WebGL2, realizando renderização matemática de cena (`Mat4`, projeção ortográfica e perspectiva).
- **Entrada e Controle:** Mapeia eventos do mouse, teclado e touch para pacotes binários compactados despachados via WebSocket `/ws/scene`.

### 2.2 Camada de Orquestração (Node.js)
- **Gerenciamento de Sessões (`SessionManager.js`):** Lock estrito de sessão única por conta (`ERR_SESSION_ALREADY_ACTIVE`), expiração com TTL de 15 segundos e fila de espera automática (`MAX_PLAYERS`).
- **Isolamento de AppData (`AppDataManager.js`):** Subdiretórios isolados para configuração, logs, temp, cache e dados persistentes sem poluir o diretório raiz.
- **Firewall Geográfico (`GeoIPService.js`):** Permite conexões originadas no Brasil e bloqueia acessos externos não autorizados.

### 2.3 Camada Nativa (`version.dll` + `Aion.bin`)
- **Modo `-webPort`:** Criação da janela do jogo fora da área visível (`-32000, -32000`, `SW_HIDE`), supressão de chamadas destrutivas a `ExitProcess` em logouts individuais e captura contínua de frame buffer para telemetria administrativa.

### 2.4 Launcher Desktop & Painel Nativo (Rust / egui)
- **Orquestração Local Desacoplada (`Aion Web Port.exe`):** Binário nativo compilado em Rust com framework gráfico de retenção imediata `egui` (via `eframe`), responsável por iniciar/encerrar o servidor Node.js, ler arquivos de configuração e expor métricas operacionais sem sobrecarga ao sistema.
- **Eficiência de Recursos e Telemetria Restrita:** Eliminação completa de polling quando inativo (~0% CPU). A coleta de telemetria consome estritamente o PID do processo orquestrado e filhos em vez de varrer a tabela global de processos do Windows (`sysinfo`).
- **Sistema de Arraste Nativo:** Captura contínua de ponteiro em regiões seguras da barra de título através de comandos nativos do viewport (`egui::ViewportCommand::StartDrag`), preservando a responsividade de controles interativos e comportamentos padrão de janela (duplo clique para maximizar/restaurar).
- **Design System Obsidian Glassmorphism:** Implementação visual estrita fundamentada no padrão permanente fixado em [`DESIGN_SYSTEM_VISUAL.md`](../../DESIGN_SYSTEM_VISUAL.md), com zero emojis, iconografia vetorial pura renderizada via GPU, paleta escura cinematográfica e localização integral em Português do Brasil (PT-BR).

