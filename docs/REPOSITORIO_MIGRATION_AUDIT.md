# AUDITORIA COMPARATIVA E PLANO DE MIGRAÇÃO OFICIAL DO REPOSITÓRIO
## AION WEB ENGINE — Registro Histórico Pré-Reorientação (`OBSOLETO` como Arquitetura Atual)

> [!WARNING]
> **DOCUMENTO HISTÓRICO (NOVEMBRO/2026 — SUPERADO PELA REORIENTAÇÃO WASM/WEBGPU):**  
> As seções abaixo (`85/85 Testes`, `Aion.bin -webPort`, `aion_bridge.exe` e streaming JPEG compartilhado) documentam o snapshot inicial de migração de novembro de 2026 e foram formalmente classificadas como **`OBSOLETO`**. A arquitetura vigente (CryEngine C++ compilada para WebAssembly + WebGPU/WebGL2 + `/ws/aion`) encontra-se em [architecture.md](./architecture.md), [architecture-decisions.md](./architecture-decisions.md) e [validation-matrix.md](./validation-matrix.md).

**Data da Auditoria:** 05 de Novembro de 2026  
**Repositório Oficial:** `https://github.com/kamidaki/AION-WEB-ENGINE`  
**Origem das Configurações Legadas:** `Aion Classic - Cloud Port`  
**Novo Projeto Oficial (Destino):** `AION CLASSIC - BROWSER PORT`  
**Repositório do Emulador / version.dll:** `AION CLASSIC 5.0 - EMULADOR`  
**Local do Backup Pré-Migração:** `MIGRATION_BACKUP_20261105`

---

## 1. Auditoria Comparativa dos Projetos

### 1.1 Projeto Antigo (`Aion Classic - Cloud Port`)
- **Git & GitHub:**
  - Remote: `https://github.com/kamidaki/AION-WEB-ENGINE.git`
  - Branch principal: `main` (commit `731e97f673b01000b613c075353f45ebe5017a22`)
  - Tag legada: `v1.0.0-alpha` (`8a5d0d087fb80dd2e3e08ae92155fe72652ea921`)
  - Releases remotas: Release legada ID `421985845` vinculada a `v1.0.0-alpha`.
  - Configurações em `.github`:
    - `CODEOWNERS` (governança @kamidaki)
    - `PULL_REQUEST_TEMPLATE.md` (critérios rigorosos, PT-BR obrigatório)
    - `ISSUE_TEMPLATE/bug_report.md` e `config.yml`
- **Políticas e Governança:**
  - `LICENSE`: Licença de pesquisa educacional não comercial, cláusulas estritas de BYOC (Bring Your Own Client).
  - `CODE_OF_CONDUCT.md`: Código de Conduta Contributor Covenant 2.1 adaptado para Português Brasil.
  - `CONTRIBUTING.md`: Idioma estritamente PT-BR, convenções de commits, regras de clean-room.
  - `SECURITY.md`: Política de reporte responsável de vulnerabilidades, escopo do WAF e GeoIP.
  - `SUPPORT.md`: Fornecimento estritamente "COMO É" (*AS-IS*), sem suporte técnico para emuladores ou clientes de terceiros.
- **Documentação Legada (`docs/`):**
  - Modularizada em `development/`, `installation/`, `legal/` e espelho em inglês `docs/en/`.
  - Referenciava a pilha antiga (Wasm/Emscripten, `aioncloud.properties`, Cloud Manager legado).
- **Código e Binários:**
  - Executável legado `Aion Game Cloud.exe`.
  - Arquivos obsoletos de compilação Emscripten e testes Wasm.

### 1.2 Novo Projeto (`AION CLASSIC - BROWSER PORT`)
- **Arquitetura Atual:**
  - Motor Node.js de alta performance (`server/AionHostEngine.js`, `server/AppDataManager.js`, `server/ConfigManager.js`, `server/GeoIPService.js`, `server/GitHubUpdater.js`).
  - Launcher portátil nativo em Rust (`launcher/`, compilando para `Aion Web Port.exe` com eframe/egui).
  - Web client moderno (`public/` com renderização WebGPU/WebGL2, áudio WebAudio, input bridge e dashboard administrativo em `/admin`).
  - Suporte à `version.dll` em modo dual (Modo Windows convencional e Modo WebPort offscreen).
- **Estado dos Testes:**
  - Suite de testes completa com 68 testes unitários e de integração E2E (`npm test` com 100% de sucesso).
- **Pendências Identificadas na Raiz:**
  - Acúmulo de arquivos `.md` avulsos de planejamento, relatórios temporários e tarefas concluídas na raiz do projeto.
  - Ausência de `.git` inicializado e ausência de `.github` consolidado no novo diretório.
  - `.env` na raiz continha caminhos locais da máquina de desenvolvimento e segredos locais.
  - `GitHubUpdater.js` estava configurado de forma incompleta (chamava apenas `/releases/latest` sem filtragem pelo prefixo oficial `webport-v*` e sem ignorar prereleases).
  - Falta do pacote customizado de UI autorizado (`z_UI_WebPort.pak`) em `docs/distribution/ui-custom/`.
  - Ausência de screenshots reais da aplicação compilada para o README.

---

## 2. Matriz de Decisão da Migração

| Componente | Origem | Ação | Destino / Justificativa |
| :--- | :--- | :--- | :--- |
| `.git` e Histórico | Repositório Remoto | **Reinicializar** | Iniciar histórico Git limpo a partir de commit inicial consolidado; remover tags e releases obsoletas. |
| `.github` | Antigo + Modelos Aprimorados | **Migrar & Atualizar** | Preservar `CODEOWNERS`, templates e adicionar workflows de validação sem segredos sensíveis. |
| `.gitignore` | Antigo | **Migrar & Atualizar** | Atualizar para o novo ecossistema Node/Rust, protegendo `.env`, AppData, logs, garantindo exceção para o PAK autorizado. |
| Governança (`LICENSE`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `SUPPORT.md`, `CONTRIBUTING.md`) | Antigo | **Migrar & Atualizar** | Preservar políticas inegociáveis (PT-BR, AS-IS, BYOC), atualizando referências técnicas para o Browser Port. |
| Raiz do Projeto | Novo | **Higienizar** | Limpar documentações avulsas da raiz. Apenas executável oficial `Aion Web Port.exe`, docs essenciais e estrutura modular. |
| Documentações Técnicas Relevantes | Novo + Antigo | **Consolidar em `docs/`** | Organizar em pastas temáticas (`architecture/`, `development/`, `installation/`, `networking/`, `integration/`, `reverse-engineering/`, `testing/`, `governance/`, `legal/`, `releases/`, `distribution/`). |
| Documentos Obsoletos (Planos, Prompts, Rascunhos) | Ambos | **Descartar** | Exclusão definitiva de checklists concluídos e logs transitórios de engenharia. |
| UI Customizada (`z_UI_WebPort.pak`) | Cliente Local | **Migrar para `docs/distribution/ui-custom/`** | Única exceção autorizada para distribuição de UI, acompanhada de manual técnico. |
| `GitHubUpdater.js` | Novo | **Aprimorar** | Configurar repositório `kamidaki/AION-WEB-ENGINE`, filtro exclusivo de tags `webport-v*`, ignorar prereleases e validação de integridade. |
| `.env.example` | Novo | **Padronizar** | Variáveis genéricas e seguras, livres de dados de infraestrutura privada ou caminhos locais. |
| `README.md` | Ambos | **Reconstruir Integralmente** | README profissional, em conformidade com BYOC, contendo screenshots reais das interfaces em funcionamento. |
| `version.dll` no Emulador | `AION CLASSIC 5.0 - EMULADOR` | **Sincronizar & Push** | Atualizar documentação e confirmar implementação do modo WebPort sem sobrescrever histórico do emulador. |

---

## 3. Preservação Administrativa do GitHub

A substituição do branch remoto `main` e a remoção das tags/releases legadas são efetuadas sem interferir em:
1. Configurações administrativas do repositório no GitHub.
2. Configurações de branch protection (se ativas).
3. Configurações de colaboradores e permissões de acesso.
4. Políticas de moderação e segurança.

---

## 4. Cronograma de Execução

1. **Backup Concluído:** Backup dos metadados salvo em `MIGRATION_BACKUP_20261105`.
2. **Fase 1:** Migração de `.github`, governança e inicialização do novo Git com remote oficial.
3. **Fase 2:** Reorganização e higienização estrutural de `docs/` e remoção de arquivos avulsos da raiz.
4. **Fase 3 & 4:** Consolidação BYOC e elaboração de manuais de compatibilidade Java/C++.
5. **Fase 6:** Inclusão do PAK autorizado em `docs/distribution/ui-custom/`.
6. **Fase 9:** Redação completa do manual de integração com websites existentes (`EXISTING_WEBSITE.md`).
7. **Fase 10 & 11:** Auditoria de segurança, sanitização de `.env.example`, validação de `.gitignore` e Actions.
8. **Fase 12:** Atualização e testes do `GitHubUpdater.js`.
9. **Fase 13:** Captura de screenshots reais e reconstrução do `README.md`.
10. **Fase 14 & 15:** Compilação do executável final, geração do manifesto, publicação da release inicial estável `webport-v1.0.0` e documentação de release process.
11. **Fase 16:** Sincronização, commit e push preservando histórico no repositório do emulador.
12. **Fase 17 & 18:** Auditoria final e texto de divulgação no Discord.

---

## 5. Auditoria da Migração Arquitetural Python -> Rust & Reestruturação Visual Zelda BOTW

**Data da Atualização:** 07 de Novembro de 2026  
**Status da Validação:** 85/85 Testes Aprovados (`npm test` 100% verde)

### 5.1 Inventário Completo e Avaliação Técnica dos Componentes Python (Requisito 6.1 & 6.2)

| Componente / Módulo | Função Atual | Dependências | Motivo Original de Uso | Impacto Arquitetural | Possibilidade de Migração | Benefícios Esperados | Riscos | Complexidade | Decisão Arquitetural |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`launch_game.py`** | Inicialização do executável Aion Classic (`bin64/Aion.bin`), injeção de parâmetros (`-webPort`, IP/porta do emulador), associação a Job Object Win32 e reporte de PID. | Python 3, `ctypes`, `subprocess`, Win32 API (`kernel32.dll`). | Prototipagem rápida de subprocessos e chamadas Win32 via ctypes. | Alto (ponto único de inicialização do cliente host; introduzia overhead de 150-300ms de startup do interpretador). | **100% Viável (Concluída)** | Redução de latência de inicialização para <5ms, eliminação de dependência do interpretador Python na máquina host, gerenciamento seguro de Job Objects com terminação em cascata garantida. | Baixo (Win32 `CreateProcessW` e `CreateJobObjectW` são APIs nativas maduras). | Média | **Migrado para Rust (`aion_bridge launch`)** |
| **`window_input.py`** | Injeção de eventos de mouse (movimento, botões esquerdo/direito/meio, scroll) e teclado (keydown/keyup) via Win32 `PostMessageW` e hardware mouse events, operando em modo daemon via stdin ou execução avulsa. | Python 3, `ctypes`, `json`, `sys`, Win32 `user32.dll`. | Facilidade de parsing de JSON e script acionado pelo Node.js. | Crítico (canal primário de input do jogador; execução avulsa criava overhead de criação de processo de 50-80ms por tecla/clique). | **100% Viável (Concluída)** | Zero latência de despacho (execução nativa em thread Rust com `PostMessageW` direto), eliminação de processos zumbis, streaming de input bidirecional por pipe com consumo nulo de CPU em repouso. | Mínimo (mapeamento estrito de VK codes e mensagens Win32). | Média | **Migrado para Rust (`aion_bridge input`)** |
| **`window_capture.py`** | Leitura de buffer de vídeo da memória compartilhada (`AION_WEB_PORT_FRAME_SHM`) ou captura GDI de janela, compressão JPEG e emissão para stdout. | Python 3, `ctypes`, `mmap`, `PIL`/`Pillow` ou fallback PPM/JPEG. | Prototipagem rápida de mmap e manipulação de imagem. | Alto (alimenta o stream de fallback do engine; encoding JPEG em Python consumia 15-25% de CPU por frame). | **100% Viável (Concluída)** | Compressão JPEG multithread acelerada em Rust via crate `image`, mapeamento direto de memória compartilhada Win32 (`OpenFileMappingW`, `MapViewOfFile`), throughput de 60-120 FPS com consumo de CPU <2%. | Baixo (memória compartilhada padrão Windows). | Alta | **Migrado para Rust (`aion_bridge capture`)** |
| **`PakExtractor.py`** | Descompactação offline de arquivos `.pak` da CryEngine (`Textures.pak`, `Objects.pak`, `Levels.pak`), extração de mapas de altura `.h32` e malhas `.cgf`. | Python 3, `struct`, `zlib`, `os`. | Utilização pontual durante a fase de setup/build para extração de assets originais (BYOC). | Baixo no runtime (executado estritamente offline como rotina de extração prévia). | Viável, mas redundante | Centralização do ferramental. | Incompatibilidade de parsing de formatos legados se reescrito sem necessidade. | Alta | **Retido em Python como Ferramenta Offline (Justificativa: Não integra o ciclo de vida web do servidor; execução única pré-deploy)** |
| **`customize_ui.py`** | Script utilitário offline para empacotar modificações visuais e injetar a interface customizada `z_UI_WebPort.pak`. | Python 3, `zipfile`, `os`. | Scripts de automação de build e distribuição de mods. | Nulo no runtime (ferramenta exclusiva de desenvolvimento e empacotamento). | Viável | Automação unificada de release. | Risco de corromper CRC de arquivos PAK legados da NCSoft. | Baixa | **Retido em Python como Ferramenta de Build/Dev (Justificativa: Ferramenta de suporte ao desenvolvedor, ausente no runtime de produção)** |

### 5.2 Centralização Arquitetural em Rust

Conforme diretriz do Requisito 6.2, **Rust é agora o núcleo de alta performance e centralizado da aplicação**:
1. **Launcher & Bridge Nativo (`launcher/src/bridge_main.rs` -> `server/native/aion_bridge.exe`):**
   - Incorpora o gerenciador de processos com Windows Job Objects (`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`), impedindo processos órfãos (`Aion.bin`) caso o servidor web caia.
   - Fornece o motor de injeção de input com zero latência via `aion_bridge input --daemon`.
   - Implementa o leitor de memória compartilhada com codec JPEG Rust de alta performance via `aion_bridge capture`.
2. **Camadas Auxiliares Justificadas:**
   - **Node.js (`server/server.js`, `server/AionHostEngine.js`):** Atua como servidor web HTTP/WebSocket de orquestração de rede, autenticação single-session e firewall GeoIP, chamando diretamente o binário Rust `aion_bridge.exe`.
   - **Frontend Browser Port (`public/`):** Executa a interface Sheikah BOTW em HTML5/CSS3/ES6 com aceleração WebGPU/WebGL2 e Virtual Gamepad tátil.
   - **Scripts Python Retidos:** Restritos a `server/PakExtractor.py` e `server/customize_ui.py`, mantidos estritamente como ferramentas offline de suporte ao desenvolvedor sem qualquer interferência no tempo de execução ou na disponibilidade do serviço.

### 5.3 Correções Críticas de Interação e Fullscreen (Fase 1)
- **Desacoplamento do Ícone de Configurações:** Removidos containers, cartões, fundos e molduras. O botão `#btn-settings-corner` agora é um ícone avulso na quina inferior esquerda com `pointer-events: auto`.
- **Botão Dedicado de Fullscreen:** Adicionado `#btn-fullscreen-toggle` com ícones vetoriais SVG alternando entre estado de entrada (`#icon-fullscreen-enter`) e saída (`#icon-fullscreen-exit`).
- **Eliminação da Armadilha de Mouse & Fullscreen Forçado:** Removida a captura automática de ponteiro e entrada em tela cheia ao clicar no canvas do jogo. Teclas de sistema (`Alt+Tab`, `F11`, `Escape`) são preservadas e o mouse é liberado ao perder o foco da janela (`blur`).
- **Camada HUD e z-index:** O container `#corner-controls-bar` opera com `pointer-events: none` e `z-index: 1000`, assegurando que os botões do HUD permaneçam visíveis e interativos em tela cheia sem que o canvas capture indevidamente seus cliques.

### 5.4 Resiliência e Reconexão Sheikah (Fase 2)
- **ConnectionMonitor:** Monitoramento contínuo da integridade HTTP `/api/game/status` e WebSocket.
- **Backoff Exponencial com Jitter:** Intervalos graduais (1.5s a 12s) protegendo o cliente contra tempestades de reconexão (*thundering herd*).
- **Interface Sheikah Terminal:** Tela de desconexão integrada com estados visuais claros (Tentando reconectar, Falha permanente, Reconectado) e botão de retentativa manual.

### 5.5 Reestruturação Visual Zelda BOTW (Fase 3)
- Paleta inspirada na tecnologia Sheikah: fundo azul ardósia profundo (`#070b10`), ciano Sheikah brilhante (`#00e5ff`), dourado de santuário (`#e5b042`).
- Geometria limpa com cantoneiras ornamentais (`sheikah-corner`), anéis pulsantes e tipografia clássica (Cinzel para títulos e Inter para leitura de dados).
- Zero emojis em todo o código-fonte, HTML, CSS e documentação.

### 5.6 Controles Mobile Touchscreen (Fase 4)
- Virtual Gamepad completo (`MobileControls.js`): joystick analógico 360° com cálculo polar e zona morta de 15%.
- Zona táctil de câmera com controle de sensibilidade e gestos de zoom.
- Botões tácteis dedicados (Ataque, Pulo, Seleção de Alvo, Interação e 3 atalhos de habilidades).
- Bloqueador e trava de orientação paisagem (`landscape`).

### 5.7 Cursores Autênticos Aion Classic (Fase 5)
- Extração de todos os 68 cursores originais de `cursor.pak` e conversão fiel de DDS para PNG 32x32 com canal alfa íntegro.
- Gerenciador dinâmico de cursores (`CursorManager.js`) mapeando estados in-game com *hotspots* CSS precisos (básico `2 2`, ataque `2 2`, mover `16 16`, etc.), isolando a interface web de herdar cursores in-game.

