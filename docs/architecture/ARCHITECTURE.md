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

### 2.3 Camada Nativa C++ (`aion_bridge.exe` + `version.dll` + `Aion.bin`)
- **Memória Compartilhada de Input (`Local\AionWebPortInputState`):** Bloco Win32 de 1024 bytes compartilhado entre `version.dll`, daemon nativo C++ (`server/native/aion_bridge.exe`) e bridge de entrada, sincronizando atômica e instantaneamente o estado das 256 teclas, botões do mouse e coordenadas virtuais sem lock de sistema operacional.
- **Proteção do Processo Compartilhado (`version.dll`):** Interceptação via Detours de `ExitProcess`, `TerminateProcess`, `RtlExitUserProcess` e `NtTerminateProcess`. Em modo `-webPort`, requisições de saída de jogador não encerram o processo `Aion.bin`, sinalizando `Local\AionWebPortReturnToLoginEvent` e preservando a estabilidade das demais sessões ativas.
- **Modo `-webPort` e Alinhamento Offscreen em Kernel-Space:** Criação da janela do jogo oculta (`SW_HIDE`), desativação da CVar `r_Fullscreen` diretamente na árvore de memória de `CXConsole`, e alinhamento dinâmico de coordenadas em kernel-space (`AlignHiddenWindowToCursor` em `aion_bridge.cpp`), permitindo que `GetCursorPos` + `ScreenToClient` e `PostMessageW` operem com precisão sub-pixel sem mover o cursor físico do sistema operacional.
- **Streaming de Quadros e Controle de Áudio CoreAudio em C++ (`aion_bridge.exe`):** Captura contínua a 60/120 FPS via memória compartilhada (`Local\AionFrameBuffer`) com fallback GDI (`PrintWindow`/`BitBlt`), codificação WIC SIMD AVX2 BGRA->BGR 24bpp (`wic_jpeg.cpp`), injeção de teclado/mouse/texto (`WM_CHAR`) em modo daemon (`aion_bridge input --daemon`) e controle nativo de sessão de áudio WASAPI (`ISimpleAudioVolume::SetMute`) sincronizado com o estado AFK.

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

---

## 3. Estrutura Tri-Camadas e Contratos de Fronteira Tecnológica

A engenharia do sistema estabelece uma separação rigorosa de responsabilidades entre três camadas tecnológicas fundamentais: **Navegador**, **Rust** e **C++**. Cada tecnologia opera estritamente dentro de seu domínio técnico, sem usurpar ou duplicar funções das demais camadas.

```mermaid
flowchart LR
    subgraph Layer1 ["1. Navegador (Web)"]
        direction TB
        DOM["HTML5 / CSS3 / HUD"]
        WebCanvas["Canvas WebGPU / WebGL2"]
        InputCap["Captura de Eventos DOM"]
        LocalCache["IndexedDB / CacheStorage"]
    end

    subgraph Layer2 ["2. Rust (Infraestrutura)"]
        direction TB
        LauncherGUI["GUI Desktop (egui/eframe)"]
        ProcSupervisor["Supervisão de Processos"]
        HttpServer["Servidor HTTP / WebSocket"]
        Cloudflare["Túnel Cloudflare & Rede"]
        AutoUpdate["Autoupdate & Telemetria"]
    end

    subgraph Layer3 ["3. C++ (Núcleo Nativo AION)"]
        direction TB
        CryDX["Pipeline DirectX / CryEngine"]
        WIC["WIC SIMD Color / Frame Encoder"]
        InputInjection["Injeção Win32 / Kernel Input"]
        VersionHook["version.dll / Detours Hooks"]
        ClientLibs["Game.dll / CrySystem.dll"]
    end

    Layer1 <-->|"Inputs / Apresentação Gráfica"| Layer3
    Layer2 <-->|"Supervisão / ABI C / Memória Comp."| Layer3
    Layer1 <-->|"HTTP / WS / Sessões / Config"| Layer2
```

### 3.1 NAVEGADOR — Interface Web e Execução Visual
O navegador é responsável exclusivamente pela camada de apresentação visual e interação do usuário:
- **Interface e Elementos de Apresentação:** Estrutura HTML5, folhas de estilo CSS3 e controladores JavaScript/TypeScript.
- **Apresentação Gráfica:** Viewport Web, elemento Canvas e renderização dos quadros e recursos gerados pelo núcleo nativo via WebGPU / WebGL 2.0.
- **Interface de Usuário (HUD e Menus):** HUD original, caixas de diálogo, inventários, barras de habilidades e elementos gráficos de tela.
- **Captação de Eventos de Entrada:** Escuta de eventos nativos do DOM para teclado (`keydown`/`keyup`), mouse (`mousemove`, `mousedown`, `mouseup`, `wheel`) e controles/gamepads.
- **Encaminhamento de Entradas:** Serialização de baixa latência e encaminhamento imediato dos inputs para o núcleo C++ através da interface de comunicação definida.
- **Gerenciamento de Viewport:** Redimensionamento responsivo, fullscreen dinâmico e adaptação às dimensões do dispositivo.
- **Comunicação Web:** Troca de mensagens de infraestrutura com os serviços de orquestração para obtenção de metadados e configuração de sessão.
- **Armazenamento e Cache Local:** Persistência de preferências de interface e cache de recursos estáticos via IndexedDB e CacheStorage quando apropriado.

**Limite Estrito do Navegador:** O navegador não executa lógica interna do CryEngine, compilação de código nativo, manipulação de ponteiros de memória do jogo nem integração direta com DLLs. Ele atua como terminal de alta fidelidade para apresentação do conteúdo processado pelo núcleo C++.

### 3.2 RUST — Gerenciamento, Infraestrutura e GUI
Rust é responsável pela fundação operacional, governança de processos e interface de administração do sistema:
- **Interface Gráfica de Gestão (GUI):** Interface nativa Obsidian Glassmorphism desenvolvida com framework `egui` / `eframe` no executável `Aion Web Port.exe`.
- **Supervisão do Ciclo de Vida:** Inicialização, monitoramento de saúde e encerramento controlado de todos os processos da solução (`node.exe`, `Aion.bin`).
- **Governança de Recursos do SO:** Gestão de limites de memória (teto de 10 GB) e contenção de consumo via Windows Job Objects e Linux cgroups v2 com prevenção a processos órfãos (`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`).
- **Serviços de Rede e Infraestrutura:** Servidor HTTP/HTTPS, roteamento WebSocket, resolução mDNS e integração com túneis Cloudflare.
- **Gerenciamento de Configuração:** Manipulação de variáveis de ambiente (`.env`), parâmetros de rede, alocação dinâmica de portas (3000-3050) e certificados TLS.
- **Monitoramento e Telemetria:** Coleta em tempo real de consumo de CPU, memória RAM, latência e estatísticas de jogadores conectados.
- **Painel Administrativo e Fila de Espera:** Governança de tickets, liberação de jogadores e auditoria operacional.
- **Distribuição e Atualizações:** Sistema de autoupdate com verificação e aplicação de patches via GitHub Releases.
- **Supervisão do Módulo C++:** Invocação e monitoramento de `aion_bridge.exe` e `Aion.bin`, gerindo sua inicialização com parâmetros apropriados (`-webPort`).

**Limite Estrito de Rust:** Rust não implementa o pipeline gráfico interno do CryEngine, rotinas de renderização DirectX, injeção de mensagens na janela Win32 do jogo, hooks de DLL ou lógica de jogabilidade nativa.

### 3.3 C++ — Núcleo Nativo de Execução do AION
C++ nativo Windows é responsável por toda a infraestrutura técnica vinculada à execução real do cliente Aion Classic:
- **Pipeline Gráfico e Renderização Nativa:** Criação e manutenção de contextos gráficos DirectX/CryEngine, processamento de geometria, shaders e buffers de vídeo.
- **Conversão de Formato e Codificação de Quadros:** Extração dos buffers de tela do CryEngine e codificação via Windows Imaging Component (WIC) com aceleração SIMD AVX2 (`wic_jpeg.cpp`), garantindo fidelidade cromática 24bpp BGR a partir de fontes 32bpp BGRA sem distorções de proporção ou ruído vertical.
- **Processamento e Injeção de Entradas:** Recepção dos eventos oriundos da camada Web e injeção atômica no CryEngine via mensagens Win32 (`PostMessageW`, `SendMessageW`, `WM_KEYDOWN`, `WM_KEYUP`, `WM_CHAR`) e sincronização instantânea através da memória compartilhada `Local\AionWebPortInputState`.
- **Alinhamento em Kernel-Space:** Reposicionamento atômico de janelas offscreen via `SetWindowPos` garantindo precisão matemática para `GetCursorPos` e `ScreenToClient` em modo headless.
- **Interceptação e Proteção com Version.dll:** Hooking em nível de binário via Microsoft Detours interceptando `ExitProcess`, `TerminateProcess`, `RtlExitUserProcess` e `NtTerminateProcess`. Em modo `-webPort`, a thread principal executa loop contínuo de bombeamento de mensagens (`WebPortPreventMainThreadExit`) mantendo janelas e contextos gráficos vivos contra timeouts de inatividade do CryEngine.
- **Interoperabilidade com DLLs Originais:** Carregamento seguro e comunicação com as bibliotecas autênticas do cliente (`Game.dll`, `CrySystem.dll`, `CryNetwork.dll`, `CryPhysics.dll`).
- **Gerenciamento de Memória Nativa e Threads:** Alocação de memória de baixa latência e execução multithread segura para o motor do jogo.

**Limite Estrito de C++:** C++ não assume tarefas de interface gráfica administrativa de usuário, gerenciamento de túneis Cloudflare, autoupdate de aplicação ou gerenciamento de servidores web de arquivos estáticos.

### 3.4 Contratos de Comunicação entre Camadas

A interoperabilidade entre as três camadas fundamenta-se em contratos com fronteiras explícitas e tipos primitivos de dados:

1. **Navegador <-> C++:**
   - **Inputs:** Eventos serializados em formato binário de 8 bytes despachados via canal direto ou WebSocket, convertidos em mensagens Win32 pelo bridge C++.
   - **Quadros de Vídeo:** Buffers compactados em JPEG/SIMD entregues em memória compartilhada / stream direto, decodificados no navegador via `createImageBitmap` e transferidos diretamente para texturas WebGPU/WebGL2 sem repassagem por camadas intermediárias.

2. **Rust <-> C++:**
   - **Ciclo de Vida e Supervisão:** Rust instancia os binários C++ vinculando-os ao Windows Job Object e monitora seus identificadores de processo (PID) e códigos de saída.
   - **Memória Compartilhada e Sincronização:** Memória compartilhada Win32 (`Local\AionFrameBuffer`, `Local\AionWebPortInputState`) e eventos nomeados Win32 (`Local\AionWebPortReturnToLoginEvent`).
   - **ABI C Estável:** Funções exportadas com convenção `extern "C"` e tipos de tamanho fixo (`uint32_t`, `const uint8_t*`) para chamadas diretas quando vinculadas estaticamente.

3. **Navegador <-> Rust:**
   - **Serviços HTTP/REST e WebSocket:** Troca de dados de autenticação, provisionamento de sessões de usuário, handshake de parâmetros operacionais e telemetria de conectividade.
   - **Isolamento de Sessão:** Controle de acesso por chave de sessão com isolamento estrito prevenindo colisões ou visibilidade cruzada entre clientes.


