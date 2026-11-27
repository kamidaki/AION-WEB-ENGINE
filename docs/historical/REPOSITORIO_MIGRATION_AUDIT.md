# AUDITORIA DE GOVERNANÇA E CONSOLIDAÇÃO ESTRUTURAL DO REPOSITÓRIO
## AION WEB ENGINE — Registro Histórico de Estruturação e Padronização

> [!NOTE]
> Este registro preserva o histórico de consolidação de governança, estruturação modular de diretórios, Launcher Rust (`Aion Web Port.exe`), design system Sheikah/Obsidian e higienização de ativos do repositório `https://github.com/kamidaki/AION-WEB-ENGINE`. A arquitetura vigente do motor (CryEngine C/C++ compilada para WebAssembly + WebGPU/WebGL2 + `/ws/aion`) encontra-se detalhada em [architecture.md](../architecture.md), [architecture-decisions.md](../architecture-decisions.md), [validation-matrix.md](../validation-matrix.md) e na auditoria completa em [DOC/README.md](../../DOC/README.md).
> - **Diretriz Permanente:** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`.
> - **Escopo do BYOC e Fases Oficiais:** O modelo BYOC (*Bring Your Own Client*) aplica-se **apenas durante o desenvolvimento** (mantendo zero ativos proprietários no Git). As 4 fases oficiais são: `1 - Fazer a portabilidade web funcionar 100%`; `2 - Modificar para que só o HOST precise do CLIENT`; `3 - Garantir que o jogador final só precisará acessar a URL para jogar.`; `4 - Garantir que o web port esteja funcionando normalmente como mmorpg, igual era no cryengine windows, só que 100% no navegador` (todos os jogadores abrem apenas a URL para jogar, enquanto o Host Web Port realiza todo o gerenciamento isolado de sessões para cada navegador remoto).

---

## 1. Matriz de Padronização do Repositório

| Componente | Ação Executada | Destino / Justificativa |
| :--- | :--- | :--- |
| `.github` | Consolidado e Automatizado | Workflows proporcionais (`docs-only` Fast-Track vs código), Bot Revisor/Auto-Approve (`pr_bot.js`), Autofix (`pr_autofix.py`) e templates estruturados. |
| `.gitignore` | Blindado | Bloqueio estrito de `.env`, AppData, logs e qualquer binário ou `.pak` proprietário, preservando apenas a exceção de layout XML `z_UI_WebPort.pak`. |
| Governança (`LICENSE`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `SUPPORT.md`, `CONTRIBUTING.md`) | Atualizado | Políticas claras de idioma PT-BR, *AS-IS*, zero ativos proprietários no Git, BYOC restrito ao desenvolvimento e fluxo ágil de Pull Requests. |
| Documentação Técnica (`docs/` e `DOC/`) | Modularizada | Organização temática em `docs/` e auditoria completa de engenharia e roadmap em `DOC/`. |
| UI Customizada (`z_UI_WebPort.pak`) | Mantida em `docs/distribution/ui-custom/` | Pacote exclusivo de layouts XML UTF-16LE adaptados para viewport de navegador. |
| `GitHubUpdater.js` | Padronizado | Repositório `kamidaki/AION-WEB-ENGINE`, filtro exclusivo de tags estáveis `webport-v*` e validação SHA-256. |
| `.env.example` | Sanitizado | Variáveis genéricas e seguras, livres de credenciais ou caminhos privados de máquina local. |

---

## 2. Divisão de Responsabilidades entre Camadas Ativas

1. **Runtime WebAssembly + WebGPU/WebGL2 (`engine-wasm/` + `public/`):**
   - Compilação direta dos subsistemas C/C++ da CryEngine para `aion_cryengine.wasm` executando localmente no navegador do jogador, com renderização via `WebGPUBackend.js` / `WebGL2Backend.js`, UI XML nativa (`CryUiRenderer.js`) e criptografia de pacotes AION (`AionNetAion.cpp`).
2. **Host Web Port (`server/`):**
   - Servidor Node.js HTTP/WebSocket responsável por gerenciar sessões isoladas para cada navegador remoto (`SessionManager.js`), fila FIFO, WAF/GeoIP (`SecurityShield.js`, `GeoIPService.js`), entrega VFS sob demanda HTTP `Range 206` (`ClientVfsService.js`) e relay binário `/ws/aion` (`AionWsTcpProxy.js`).
3. **Launcher Administrativo Opcional (`launcher/` -> `Aion Web Port.exe`):**
   - Interface nativa em Rust (`eframe/egui`) para supervisão opcional do servidor Host Node.js, Job Objects de memória/CPU, webhooks Discord e edição segura de `.env`.
4. **Ferramentas Offline de Suporte (`server/PakExtractor.py` e `server/customize_ui.py`):**
   - Scripts Python mantidos exclusivamente para inspeção offline e empacotamento de layouts XML durante o desenvolvimento, sem participação no runtime de produção.

---

## 3. Consolidação de Experiência em Navegador e Dispositivos Móveis

- ** Viewport Limpa e Tela Cheia (`#btn-fullscreen-toggle`):** Alternância vetorial de tela cheia sem sequestro forçado de ponteiro, preservando `Alt+Tab`, `F11` e `Escape`, e liberando entradas automaticamente em eventos `blur`.
- **Resiliência de Rede:** Monitoramento ativo com backoff exponencial e jitter (`1.5s` a `12s`) contra efeito manada (*thundering herd*).
- **Identidade Visual Administrativa:** Paleta escura (`#070b10`), realces ciano (`#00e5ff`) e dourado (`#e5b042`), zero emojis e zero arte ASCII em todo o repositório.
- **Controles Táteis Mobile (`MobileControls.js`):** Joystick analógico virtual 360 graus, zona tátil de câmera com pinça de zoom e atalhos rápidos em modo paisagem.
- **Cursores Autênticos (`CursorManager.js`):** 68 cursores extraídos de `cursor.pak` com hotspots CSS calibrados.
