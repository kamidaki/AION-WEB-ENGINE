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

### 2.3 Camada Nativa (`aion_bridge.exe` + `version.dll` + `Aion.bin`)
- **Modo `-webPort` e Alinhamento Offscreen em Kernel-Space:** Criação da janela do jogo oculta (`SW_HIDE`), supressão de chamadas destrutivas a `ExitProcess` em logouts individuais e alinhamento dinâmico de coordenadas em kernel-space (`align_hidden_window_to_cursor` em `aion_bridge.exe`), permitindo que `GetCursorPos` + `ScreenToClient` e `PostMessageW` operem com precisão sub-pixel sem mover o cursor físico do sistema operacional.
- **Streaming de Quadros e Controle de Áudio CoreAudio em Rust (`aion_bridge.exe`):** Captura contínua a 60 FPS via memória compartilhada (`Local\AionFrameBuffer`) com fallback GDI (`PrintWindow`/`BitBlt`), injeção de teclado/mouse/texto (`WM_CHAR`) em modo daemon (`aion_bridge input --daemon`) e controle nativo de sessão de áudio WASAPI (`ISimpleAudioVolume::SetMute`) sincronizado com o estado AFK.

### 2.4 Launcher Desktop & Central Administrativa Nativa (Rust / egui)
- **Central Administrativa Autônoma (`Aion Web Port.exe`):** Binário nativo compilado em Rust com framework gráfico `egui` (via `eframe`), integrando de forma 100% independente todas as operações anteriormente acessadas pelo painel web `/admin`, eliminando a necessidade de utilizar o navegador para administração do sistema.
- **Fila de Espera em Duas Colunas & Liberação Manual:** Interface de governança de jogadores dividida em colunas independentes de *Sessões Conectadas* e *Fila de Espera*, com suporte à conexão manual de tickets e auditoria administrativa.
- **Protocolo de Desconexão Segura com Persistência:** Encerramento controlado notificando `version.dll` para confirmar a persistência do personagem com o GameServer antes de revogar a sessão do jogador.
- **Monitor Visual (Stream TV):** Telemetria em tempo real do stream offscreen em 1920x1080 @ 120 FPS via WebCodecs NVENC, latência inferior a 8 ms e moldura em obsidian glassmorphism.
- **Design System Obsidian Glassmorphism:** Implementação visual estrita fundamentada no padrão permanente fixado em [`DESIGN_SYSTEM_VISUAL.md`](../../DESIGN_SYSTEM_VISUAL.md), com zero emojis, ícones obrigatórios em PNG monocromático (`icon_5_54.png`, `icon_305_304.png`, `protect.png`, `client.png`, `icon_155_354.png`, `icon_455_104.png`), indicadores dinâmicos de CPU e RAM (Ciano <=30%, Amarelo 31-70%, Vermelho >70%), paleta escura cinematográfica e localização integral em Português do Brasil (PT-BR).

### 2.5 Governança de Recursos em Nível de SO (10 GB Ceiling & Anti-Orphan)
- **Windows Job Objects:** Atribuição do processo pai do launcher a um Job Object com `JOB_OBJECT_LIMIT_JOB_MEMORY` de 10 GB e `JOB_OBJECT_CPU_RATE_CONTROL_ENABLE` em 95%. Todos os processos descendentes (`node.exe`, `Aion.bin`) herdam automaticamente essas restrições. A flag `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` elimina a possibilidade de processos zumbis ou órfãos no encerramento.
- **Linux cgroups v2:** Suporte nativo com configuração de limites em `memory.max` para ambientes de produção baseados em Linux.
- **Árvore de Processos em Tempo Real:** Exibição detalhada de consumo de CPU, RAM e status por processo (`Aion Web Port.exe`, `node.exe`, `Aion.bin`) na tela inicial Visão Geral.

### 2.6 Resolução LAN e Hostname mDNS
- **Domínios Customizados sem Exibição de Porta:** Disponibilização do serviço via `http://lostacademygroup.com` na rede local (LAN) e `https://lostacademygroup-ext.com` via túnel seguro Cloudflare na porta padrão HTTPS 443 sem exibição de portas numéricas.
- **Respondedor mDNS UDP 5353:** Broadcast e escuta multicast na porta UDP 5353 respondendo por `lostacademygroup.com` e `lostacademygroup.local`.
- **Caça Automática de Portas:** Varredura dinâmica entre as portas 3000 e 3050 em caso de colisões (`EADDRINUSE`), com sincronização imediata com a interface gráfica e clientes conectados.
- **Blindagem Anti-Spoofing de Proxy:** Bloqueio de cabeçalhos `CF-Connecting-IP` originados de estações da rede local, aceitando proxies exclusivamente em `127.0.0.1` e faixas CIDR legítimas da Cloudflare Edge.

