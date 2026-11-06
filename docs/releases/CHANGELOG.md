# HISTÓRICO DE MUDANÇAS (CHANGELOG)
## Aion Classic 5.0 — Registro de Atualizações e Reconstrução AAA
**Lost Academy Group — Engenharia de Software Comercial**

---

## [1.0.2] — Novembro de 2026

### Inicialização Sequencial e Correção Crítica de Telemetria
- **Inicialização Estritamente Sequencial:** Fluxo de inicialização reestruturado em etapas atômicas (Etapa 1: Validação de dependências; Etapa 2: Inicialização e validação de saúde do Servidor Web Node.js; Etapa 3: Inicialização do Motor de Jogo Win32 `Aion.bin`). O motor do jogo é sempre o último a ser inicializado, garantindo que o servidor web e a ponte IPC já estejam 100% operacionais.
- **Correção de Chunked Framing no Healthcheck:** Adicionado cabeçalho explícito `Content-Length` em todas as respostas JSON da API administrativa no Node.js e implementado parser resiliente `clean_json_body` no cliente HTTP nativo em Rust, eliminando falhas de deserialização causadas por framing `Transfer-Encoding: chunked`.
- **Transição de Estados Fluida:** Correção da transição de estados na GUI desktop; `node.exe` e `Aion Web Port.exe` alternam pontualmente de `INICIANDO` para `ONLINE` assim que a validação HTTP responde com sucesso.
- **Otimização Extrema de CPU & VSync:** Ativação de VSync nativo (`vsync: true`) no `eframe/egui` e temporização adaptativa de repaints (500 ms durante inicialização, 1000 ms online, 0 ms ocioso), eliminando oscilações de CPU e fixando o consumo ocioso em ~0.0% a 0.1%.
- **Console de Execução Colorido (WARN em Amarelo, ERROR em Vermelho):** Colorização semântica estrita para todos os logs capturados de `stdout` e `stderr` (Vermelho para `ERROR`/falhas/exceções, Amarelo para `WARN`/avisos/bloqueios, Verde para `SUCCESS`/`ONLINE` e Ciano para `INFO`).
- **Resolução de Rede Robusta:** Adição do endpoint `/api/health` ultraleve e botões de acesso direto (`http://127.0.0.1:3000` e `http://lostacademygroup:3000`), com fallback de abertura garantida no navegador padrão.

---

## [1.0.1] — Novembro de 2026

### Migração Administrativa Integral para a GUI Nativa (Fases 1 e 5)
- **Central Administrativa Autônoma:** Eliminação da necessidade do painel `/admin` externo no navegador; todas as operações administrativas agora residem nativamente na interface gráfica desktop (`Aion Web Port.exe`).
- **Fila de Espera em Duas Colunas:** Tela Jogadores reformulada com duas colunas independentes (50% / 50%): *Sessões Conectadas* (esquerda) e *Fila de Espera* (direita).
- **Conexão Manual de Fila:** Botão `[Conectar]` por ticket na fila com liberação autorizada pelo administrador via endpoint autenticado `POST /api/admin/queue/connect`, com auditoria e atualização síncrona.
- **Desconexão Segura e Persistência:** Botão `[Desconectar Seguro]` que envia requisição `POST /api/admin/players/disconnect`, acionando o logout controlado no `version.dll` e aguardando a persistência do personagem com o GameServer antes de fechar a sessão.
- **Monitor Visual (Stream TV):** Card comutável no menu Jogadores exibindo resolução (1920x1080 @ 120 FPS), codec (WebCodecs H.264 / NVENC), latência ultra-baixa (< 8 ms) e preview em moldura obsidian glassmorphism.

### Padronização Visual e Ícones Obrigatórios (Fase 2)
- **Design System Obsidian Glassmorphism:** Padronização visual estrita em Dark UI, 1px `#162230` bordas chanfradas, fundo `#070a0f`, realces `#00e5ff` ciano neon e proibição absoluta de emojis.
- **Ícones Obrigatórios Integrados:**
  - `icon_5_54.png` no card de Jogadores Online na Visão Geral.
  - `icon_305_304.png` no menu Jogadores.
  - `protect.png` no menu Segurança (processamento nativo convertendo pixels pretos em branco puro mantendo transparência e suavidade alfa).
  - `client.png` no menu Cliente de Jogo (processamento nativo convertendo pixels pretos em branco puro mantendo transparência e suavidade alfa).
  - `icon_155_354.png` no menu Inatividade (AFK).
  - `icon_455_104.png` no menu Configurações.

### Indicadores Dinâmicos de Recursos (Fase 3)
- **Uso de CPU com Cores Dinâmicas:** Mudança automática em tempo real para texto, ícone e sparkline:
  - 0% a 30%: Ciano `#00e5ff`.
  - 31% a 70%: Amarelo `#ffcc00`.
  - 71% a 100%: Vermelho `#ff4444`.
- **Memória RAM Proporcional ao Teto de 10 GB:** Cálculo dinâmico relativo ao limite configurado de 10 GB com exibição dos valores absolutos (ex: `3.20 GB / 10 GB (31.2%)`) e aplicação da mesma regra tri-colorida.

### Limite de Contas por Computador (Fase 4)
- **Limite Padrão Rigoroso:** Configurado `MAX_SESSIONS_PER_DEVICE=1` no `.env` e `.env.example`, limitando por padrão a 1 conta simultânea por computador.
- **Identificação Multi-Sinal Resiliente:** Combinação de token UUID persistente em `localStorage`, fingerprinting de hardware/canvas e correlação de IP, mantendo a identificação consistente mesmo em trocas de IP por DHCP ou VPN.

### Auto-Detecção de Portas e Resolução LAN (Fases 6, 8 e 9)
- **Caça Automática de Portas:** Algoritmo dinâmico no Node.js testando de 3000 até 3050 em caso de `EADDRINUSE`, sincronizando a porta ativa via stdout e telemetria HTTP com o executável Rust sem descompasso.
- **Domínios Customizados sem Porta (LAN e Cloudflare):** Resolução e roteamento para `http://lostacademygroup.com` na rede local e `https://lostacademygroup-ext.com` via Cloudflare (porta HTTPS 443 padrão, sem porta numérica visível), além do respondedor mDNS UDP 5353.
- **Prevenção contra Spoofing de Proxy:** Trusted proxies restritos estritamente ao loopback (`127.0.0.1/32`, `::1`) e faixas oficiais da Cloudflare, impedindo forja de `CF-Connecting-IP` por clientes LAN.

### Governança de Recursos em Nível de SO (Fase 7)
- **Windows Job Objects:** Criação de Job Object nativo atribuído ao processo pai (`Aion Web Port.exe`), propagado automaticamente para `node.exe` e `Aion.bin`, aplicando teto estrito de 10 GB (`JOB_OBJECT_LIMIT_JOB_MEMORY`), CPU rate control a 95% e `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` garantindo zero processos órfãos.
- **Suporte a Linux cgroups v2:** Configuração automática de `memory.max` em 10 GB quando em ambiente compatível.
- **Tabela de Árvore de Processos:** Exibição detalhada de consumo de CPU, RAM e status para cada processo da árvore na tela Visão Geral.

---

## [5.0.0-AAA] — Novembro de 2026

### Reconstrucao Visual e Design GUI (Fase 1)
- **Fidelidade Visual Completa:** Reconstrucao integral da interface com base na referencia oficial (`public/assets/aion_web_port_dashboard_design.jpg`).
- **Glassmorphism Profissional:** Fundo em obsidian fosco com ~70% de translucidez, backdrop-blur nativo, cantos arredondados (raio 16px) e borda chanfrada em degrade dourado/ciano.
- **Card Autentico do Servidor:** Integracao da arte autentica `classic_5_0_eu_card.png` renderizada diretamente em textura GPU via egui/image crate.
- **Pill Toggle Switch:** Botao de controle tatil estilizado ("Server Active" com LED verde neon e "Server Stopped" com LED cinza) sobreposto ao card de arte.
- **Remocao de Titulos Redundantes:** Eliminadas frases repetitivas (*"Clientless Web Runtime"*, *"Lost Academy Group"*).
- **Proibicao Estrita de Emojis:** Interface 100% limpa com icones vetoriais e tipografia moderna.

### Maquina de Estados e Inicializacao Segura (Fase 2)
- **Correcao do Bug de Autoinicializacao:** O Launcher agora abre exclusivamente a interface grafica, sem disparar o servidor ou o jogo ate que o Toggle seja ativado pelo usuario.
- **Maquina de Estados Finita:** Implementados os estados `STOPPED`, `STARTING_WEB_SERVER`, `VALIDATING_NETWORK`, `STARTING_CLOUDFLARE`, `PRELOADING_GAME`, `READY`, `RESTARTING`, `STOPPING`, `ERROR`.
- **Configuracoes Independentes de Arranque:** Adicionadas `AUTO_START_APPLICATION` e `AUTO_START_WEB_SERVER`.

### Governanca de Jogadores e Fila de Espera (Fase 3)
- **Fila de Espera FIFO (`MAX_PLAYERS`):** Ao atingir a capacidade maxima, novos acessos entram em fila ordenada com estimativa de tempo e posicao.
- **Promocao Atomica com Reserva:** Jogadores da fila sao promovidos automaticamente com janela de reserva de 30 segundos ao surgir vaga.
- **Limite por Dispositivo (`MAX_SESSIONS_PER_DEVICE`):** Controle rigoroso permitindo ate N abas por computador fisico, sem interferir na autenticacao do GameServer.
- **Identificacao Tecnica Nao Invasiva:** Heuristicas seguras de IP efetivo, User-Agent, navegador, SO e hashes SHA-256 anonimos.

### GeoIP e Controle Geografico de Acesso (Fase 4)
- **Portabilidade do Emulador:** Modulo `GeoIPService.js` portado de `GeoIPFilterService.java`, com busca binaria de faixas CIDR.
- **Brasil por Padrao:** Configuracao inicial autoriza exclusivamente o Brasil (`GEOIP_ALLOWED_COUNTRIES=BR`) e rede local (`LAN`).
- **Precedencia de Regras:** Whitelist > Blacklist > GeoIP Country Filter > Unknown Country Policy.
- **Isolamento LAN vs Cloudflare:** Toggle `EXTERNAL_ACCESS_ENABLED` para restringir trafego somente a LAN quando desativado.

### Seguranca Multicamadas e Mitigacao de Ataques (Fase 5)
- **Sliding-Window Rate Limiter:** Limite de 240 req/min por IP com banimento progressivo de 300 segundos.
- **Protecao de WebSocket:** Limite de 60 mensagens por segundo por socket, dropando pacotes de flood com codigo 1008.
- **Mitigacao de DNS Rebinding e Intermediarios:** Validacao estrita de cabecalho `Host` e aceitacao de `CF-Connecting-IP` apenas de CIDRs Cloudflare confiaveis.
- **Eliminacao de Refletores NTP/UDP:** Nenhuma porta UDP desnecessaria exposta na rede.

### Monitoramento Real de Recursos e Meta 0% CPU (Fases 6, 7 e 8)
- **Monitoramento Estrito da Arvore de Processos:** Metricas de CPU e RAM calculadas exclusivamente sobre `Aion Web Port.exe`, `node.exe`, `Aion.bin` e `python.exe`, eliminando a exibicao erronea do consumo do computador inteiro.
- **0% de CPU em Idle:** Eliminacao de repinturas continuas a 30 FPS no launcher; uso de `request_repaint_after` adaptativo (1000ms em idle, 200ms ativo) e polling de 1500ms.
- **Logs Operacionais Estruturados:** Emissao em tempo real com IDs correlacionados (`[PLAYER_CONNECTED]`, `[QUEUE_ENTERED]`, etc.) gravados em `logs/aion_web_port.log`.

### Dashboard Web Expandido e Stream TV (Fases 9 e 10)
- **Dock Navbar Superior Centralizada:** Acesso via navegador (`http://localhost:3000/admin`) com 10 modulos: Overview, Players, Stream TV, Queue, Network, Security, Processes, Analytics, Logs, Settings.
- **Stream TV On-Demand:** Grade de jogadores (10 por linha, 5 colunas) com preview adaptativo leve (1-10 FPS) e expansao em alta definicao (ate 30 FPS em 1080p).
- **Protecao da Jogabilidade:** Transmissao consome 0% de CPU quando o painel esta fechado; suspensao automatica se houver sobrecarga do host.

### Zero-Downtime Restart e Hot Reload (Fases 11 e 15)
- **Reinicializacao Segura sem Queda:** Health check na nova instancia antes do switch atomico, com rollback automatico em caso de falha.
- **Hot Reload Dinamico do `.env`:** Parametros de GeoIP, limites de jogadores, rate limits e firewall aplicados instantaneamente em runtime via `fs.watch`.

### Supressao de Janela do Aion e Windows Job Objects (Fases 13 e 14)
- **Correcao da Janela Grafica com `-webPort`:** Implementada interceptacao nativa Win32 em C++ na `version.dll` (`zzCreateWindowExA/W`, `zzShowWindow`, `zzSetWindowPos`) e no DirectX 9 (`zzCreateDevice` com `Windowed = TRUE`), redirecionando a viewport para coordenadas offscreen `(-32000, -32000)` e suprimindo `SW_SHOW`, enquanto `zzPresent` continua alimentando a memoria compartilhada a 120 FPS sem abrir janelas no monitor do servidor.
- **Reserva Atomica e Anti-Theft na Fila FIFO:** Adicionado controle rigoroso com `promotedTickets` no `SessionManager`, impedindo que novos jogadores sem ticket roubem a vaga de um jogador promovido durante a janela de reserva de 30 segundos.
- **Calculo Real de CPU da Arvore de Processos:** Metricas operacionais em `/api/admin/metrics` calculadas via delta de microssegundos com `process.cpuUsage()` e `process.hrtime()`, eliminando valores simulados.
- **Windows Job Objects (`Local\AionWebPortJobGroup`):** Flag `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` garante terminacao coordenada no fechamento pelo Tray Icon, impedindo processos zumbis ou orfaos.
