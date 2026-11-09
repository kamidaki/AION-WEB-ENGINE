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
- **Render Abstraction Layer (RAL) de Alta Fidelidade:** Interface unificada (`IRenderBackend`) operando nativamente em WebGPU com fallback automático para WebGL 2.0 (código legado WebGL 1.0 completamente expurgado). Shaders WGSL e GLSL 300 es com paridade visual: specular GGX/Blinn-Phong, iluminação difusa direcional com posição dinâmica da câmera (`lighting.cameraPos`), normal mapping perturbation, hemisphere ambient occlusion, tone mapping ACES filmic, transferência sRGB e filtro anisotrópico 16x.
- **Entrada e Controle Sub-Milissegundo:** Despacho imediato de pacotes binários compactados via WebSocket `/ws/scene` sem atrasos de throttling, com medição contínua de latência de evento a frame (< 0.25 ms).
- **Interação 3D e Raycasting de Terreno:** Desprojeção matemática 3D (`Mat4.screenToWorldRay`) com hierarquia determinística diferenciando cliques na UI (2D), entidades 3D (`NPC`, `PLAYER`, `OBJECT`) e terreno (`TERRAIN`) para movimentação nativa *click-to-move*.
- **Isolamento de Foco e Multi-Monitor:** Detecção instantânea de `window.blur`, `visibilitychange` e `pointerlockchange`, acionando liberação forçada de teclas (`_releaseAllInputsOnBlur`) e bloqueando cliques acidentais originados em telas secundárias.

### 2.2 Camada de Orquestração (Node.js)
- **Gerenciamento de Multi-Sessões Isoladas (`SessionManager.js`):** Suporte nativo a 100+ jogadores simultâneos (`MAX_PLAYERS = 200`) com contextos isolados de inventário, progresso, câmera, posição e entrada, e barreira rígida contra acesso cruzado (`403 ERR_CROSS_SESSION_FORBIDDEN`).
- **Desconexão Individual Segura (`SceneServer.js`):** Saídas voluntárias de jogadores acionam `requestSessionExitToLogin`, redirecionando apenas a sessão correspondente para a tela de login (`SESSION_REDIRECT_LOGIN`) sem derrubar o servidor ou o processo hospedeiro.
- **Isolamento de AppData (`AppDataManager.js`):** Subdiretórios isolados para configuração, logs, temp, cache e dados persistentes sem poluir o diretório raiz.
- **Firewall Geográfico (`GeoIPService.js`):** Permite conexões originadas no Brasil e bloqueia acessos externos não autorizados.

### 2.3 Camada Nativa (`aion_bridge.exe` + `version.dll` + `Aion.bin`)
- **Memória Compartilhada de Input (`Local\AionWebPortInputState`):** Bloco Win32 de 1024 bytes compartilhado entre `version.dll`, daemon Rust (`aion_bridge.exe`) e Python bridge, sincronizando atômica e instantaneamente o estado das 256 teclas, botões do mouse e coordenadas virtuais sem lock de sistema operacional.
- **Proteção do Processo Compartilhado (`version.dll`):** Interceptação via Detours de `ExitProcess`, `TerminateProcess`, `RtlExitUserProcess` e `NtTerminateProcess`. Em modo `-webPort`, requisições de saída de jogador não encerram o processo `Aion.bin`, sinalizando `Local\AionWebPortReturnToLoginEvent` e preservando a estabilidade das demais sessões ativas.
- **Modo `-webPort` e Alinhamento Offscreen em Kernel-Space:** Criação da janela do jogo oculta (`SW_HIDE`), desativação da CVar `r_Fullscreen` diretamente na árvore de memória de `CXConsole`, e alinhamento dinâmico de coordenadas em kernel-space (`align_hidden_window_to_cursor` em `aion_bridge.exe`), permitindo que `GetCursorPos` + `ScreenToClient` e `PostMessageW` operem com precisão sub-pixel sem mover o cursor físico do sistema operacional.
- **Streaming de Quadros e Controle de Áudio CoreAudio em Rust (`aion_bridge.exe`):** Captura contínua a 60/120 FPS via memória compartilhada (`Local\AionFrameBuffer`) com fallback GDI (`PrintWindow`/`BitBlt`), injeção de teclado/mouse/texto (`WM_CHAR`) em modo daemon (`aion_bridge input --daemon`) e controle nativo de sessão de áudio WASAPI (`ISimpleAudioVolume::SetMute`) sincronizado com o estado AFK.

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

