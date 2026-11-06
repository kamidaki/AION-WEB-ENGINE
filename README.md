# AION WEB ENGINE — Motor Web Oficial & Browser Port
## Infraestrutura de Portabilidade Web, Runtime Desacoplado & Painel Administrativo

<p align="center">
  <img src="https://img.shields.io/badge/AION-WEB_ENGINE-0ea5e9?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Aion Web Engine" />
  <img src="https://img.shields.io/badge/Vers%C3%A3o-v1.0.1_Est%C3%A1vel-10b981?style=for-the-badge&logo=github&logoColor=white" alt="v1.0.1 Stable" />
  <img src="https://img.shields.io/badge/Distribui%C3%A7%C3%A3o-BYOC_(Bring_Your_Own_Client)-f59e0b?style=for-the-badge&logo=shield&logoColor=white" alt="BYOC" />
  <img src="https://img.shields.io/badge/Idioma_Oficial-Portugu%C3%AAs_Brasil-6366f1?style=for-the-badge&logo=markdown&logoColor=white" alt="PT-BR" />
</p>

<p align="center">
  <a href="#arquitetura"><img src="https://img.shields.io/badge/Render-WebGPU_%2F_WebGL2-blue?style=flat-square" alt="WebGPU" /></a>
  <a href="#segurança-e-limitações"><img src="https://img.shields.io/badge/Firewall-GeoIP_Brasil_(BR)-emerald?style=flat-square" alt="GeoIP BR" /></a>
  <a href="#suporte-e-garantia"><img src="https://img.shields.io/badge/Suporte-COMO_%C3%89_(AS--IS)-red?style=flat-square" alt="AS-IS" /></a>
  <a href="https://discord.gg/Sjdrsg3gcb"><img src="https://img.shields.io/badge/Discord-Acesso_por_PR-5865F2?style=flat-square&logo=discord&logoColor=white" alt="Discord" /></a>
</p>

> [!IMPORTANT]
> **DECLARAÇÃO DE NATUREZA DO PROJETO E POLÍTICA BYOC (BRING YOUR OWN CLIENT):**  
> O **AION WEB ENGINE** é uma infraestrutura de pesquisa e engenharia de software voltada à portabilidade de clientes MMORPG legados diretamente para navegadores modernos (via WebGPU, WebGL 2.0 e WebSocket).  
> **ESTE REPOSITÓRIO NÃO FORNECE NEM DISTRIBUI CLIENTES DE JOGO, EMULADORES, DLLs PROPRIETÁRIAS OU DADOS DE SERVIDORES.**  
> Cada usuário e desenvolvedor é estritamente responsável por utilizar seu próprio cliente Aion Classic e seu próprio emulador (*Bring Your Own Client*).

---

## 1. Visão Geral e Arquitetura

O AION WEB ENGINE desacopla o motor de apresentação gráfica, a telemetria do processo hospedeiro e a orquestração de rede, viabilizando a execução fluida no navegador sem necessidade de streaming de vídeo comprimido.

```mermaid
flowchart LR
    Browser["Navegador Web<br/>(WebGPU / WebGL2)"] <-->|"WebSocket RPC<br/>Input & Scene"| Server["Servidor Node.js<br/>(Aion Web Engine :3000)"]
    Server <-->|"Process Host Bridge<br/>version.dll Dual Mode"| Host["Processo Hospedeiro<br/>(Aion.bin -webPort)"]
    Host <-->|"Protocolo TCP Padrão<br/>Login: 2106 / Game: 7778"| Emulator["Emulador Externo<br/>(LoginServer / GameServer)"]
```

### Principais Pilares Arquiteturais:
1. **Render Abstraction Layer (RAL):** Renderização direta no navegador utilizando pipeline WebGPU nativo com fallback automático para WebGL 2.0.
2. **Entrada de Latência Zero (Zero-Delay Bridge):** Mapeamento direto de coordenadas de tela e eventos de teclado/mouse via WebSocket para o processo hospedeiro.
3. **Lock Estrito de Sessão Única:** Proteção contra sessões duplicadas (`ERR_SESSION_ALREADY_ACTIVE`), evitando clonagem de contas e múltiplas abas simultâneas.
4. **Modo Dual da Version.dll:** Permite ao cliente funcionar tanto no modo convencional desktop (quando aberto diretamente) quanto em modo `-webPort` (janela offscreen, supressão de crashes por logout individual).

---

## 2. Galeria de Screenshots Reais da Aplicação

### 2.1 Interface do Jogador no Navegador
Acesso direto via navegador moderno com suporte a aceleração por hardware, sem download de instaladores:

<p align="center">
  <img src="docs/assets/screenshots/browser_player_viewport.png" alt="Interface do Jogador no Navegador" width="90%" />
</p>

---

### 2.2 Launcher Portátil GUI (Rust / egui)
Executável administrativo nativo compilado em Rust para orquestração da infraestrutura local, governança de recursos do sistema operacional (Job Objects no Windows com teto de 10 GB de RAM e controle de taxa de CPU a 95%, e cgroups v2 no Linux), limite de contas por máquina física e painel administrativo 100% incorporado com estrita conformidade ao [Manual de Identidade Visual (`DESIGN_SYSTEM_VISUAL.md`)](DESIGN_SYSTEM_VISUAL.md):

<p align="center">
  <img src="docs/assets/screenshots/launcher_gui.png" alt="Launcher GUI do Aion Web Port" width="90%" />
</p>

---

### 2.3 Dashboard Administrativo — Visão Geral (Overview)
Monitoramento em tempo real de consumo de CPU/RAM da árvore de processos, jogadores online e vazão de rede:

<p align="center">
  <img src="docs/assets/screenshots/admin_dashboard_overview.png" alt="Dashboard Administrativo Overview" width="90%" />
</p>

---

### 2.4 Gerenciamento de Jogadores Conectados
Controle de sessões ativas, endereços IP, país de origem, duração de conexão e desconexão administrativa forçada:

<p align="center">
  <img src="docs/assets/screenshots/admin_dashboard_players.png" alt="Gerenciamento de Jogadores" width="90%" />
</p>

---

### 2.5 Stream TV: Monitoramento Visual Multi-Sessão
Matriz visual para acompanhamento simultâneo do viewport de sessões ativas:

<p align="center">
  <img src="docs/assets/screenshots/admin_dashboard_stream_tv.png" alt="Stream TV" width="90%" />
</p>

---

### 2.6 Monitoramento de Recursos e Árvore de Processos
Acompanhamento exclusivo dos processos filhos do motor (`node.exe`, `Aion.bin`, workers Python) com telemetria exata de hardware:

<p align="center">
  <img src="docs/assets/screenshots/admin_dashboard_processes.png" alt="Árvore de Processos e Recursos" width="90%" />
</p>

---

### 2.7 Console de Eventos e Auditoria de Logs
Histórico operacional em formato JSON estruturado com filtros por severidade (`INFO`, `WARN`, `SECURITY`):

<p align="center">
  <img src="docs/assets/screenshots/admin_dashboard_logs.png" alt="Console de Logs" width="90%" />
</p>

---

### 2.8 Configuração Dinâmica do Servidor (`.env`)
Ajuste imediato de limites de jogadores, firewall GeoIP, tempos de AFK e portas de rede via interface administrativa:

<p align="center">
  <img src="docs/assets/screenshots/admin_dashboard_settings.png" alt="Configurações do Servidor" width="90%" />
</p>

---

## 3. Modelo BYOC (Bring Your Own Client)

O **AION WEB ENGINE** adota oficialmente a política **BYOC**:
- **O que fornecemos:** O motor web, os scripts de orquestração Node.js, o Launcher Rust compilado, os testes técnicos e a documentação de interoperabilidade.
- **O que NUNCA fornecemos:**
  - Arquivos de instalação do cliente Aion (arquivos `.pak`, texturas, áudios, modelos).
  - Executáveis e binários proprietários (`Aion.bin`, `Game.dll`, `CrySystem.dll`).
  - Emuladores de servidor (Java ou C++).
  - Bancos de dados de jogo ou contas de usuários.

> [!WARNING]
> Cada operador deve obter seu próprio cliente e emulador de forma legítima, respeitando os direitos autorais aplicáveis.

---

## 4. O Port é a Referência de Arquitetura

O AION WEB ENGINE define o padrão de referência para operação web. **Clientes e emuladores externos devem se adaptar ao motor, e não o inverso.**

- É estritamente vedada a submissão de Pull Requests que descaracterizem o motor para atender particularidades de emuladores privados.
- Para entender os requisitos técnicos de integração com o emulador, consulte:
  - [`docs/reverse-engineering/EMULATOR_COMPATIBILITY.md`](docs/reverse-engineering/EMULATOR_COMPATIBILITY.md)
  - [`docs/reverse-engineering/VERSION_DLL.md`](docs/reverse-engineering/VERSION_DLL.md)

---

## 5. Política Geográfica e Limitação Regional

Por padrão, o AION WEB ENGINE restringe conexões de rede a endereços IP originados do **Brasil (BR)** e sub-redes locais (LAN):
- O projeto atual foca na comunidade brasileira. Conexões internacionais não autorizadas recebem `HTTP 403 Forbidden`.
- Operadores que desejem liberar outros países podem ajustar a variável `GEOIP_ALLOWED_COUNTRIES` no arquivo `.env`.

---

## 6. Instalação e Execução Rápida

### Requisitos:
- Windows 10/11 ou Windows Server x64.
- Node.js 20 LTS ou superior.
- Python 3.10 ou superior.

### Comandos:
```powershell
# 1. Clonar repositório
git clone https://github.com/kamidaki/AION-WEB-ENGINE.git
cd AION-WEB-ENGINE

# 2. Instalar dependências
npm install

# 3. Configurar ambiente
Copy-Item .env.example .env
# Edite o .env informando o caminho do seu cliente: AION_CLIENT_PATH=C:\MeuAion

# 4. Validar integridade
npm test

# 5. Iniciar motor
npm start
```

Acesse no navegador ou use a GUI nativa:
- **Área do Jogador:** `http://127.0.0.1:3000/` (ou pela LAN `http://lostacademygroup:3000`)
- **Dashboard Administrativo:** Integrado nativamente no executável `Aion Web Port.exe` (com fallback web opcional em `http://127.0.0.1:3000/admin`)

---

## 7. Sistema de Auto-Atualização Oficial (GitHubUpdater)

O executável inclui suporte ao motor `GitHubUpdater`, que consulta lançamentos estáveis no repositório oficial `kamidaki/AION-WEB-ENGINE`.

- **Canal Estável:** Monitora exclusivamente tags no formato `webport-vMAJOR.MINOR.PATCH` (ex: `webport-v1.0.0`).
- **Versões Pré-Lançamento:** Tags de desenvolvimento (`dev-*`), testes (`test-*`) ou candidatas (`rc-*`) são ignoradas pelo canal estável.
- **Segurança:** Todas as atualizações realizam validação SHA-256 via manifesto e possuem mecanismo de rollback automático em caso de falha.
- **Proteção Durante o Jogo:** Se houver jogadores online, a atualização é automaticamente postergada para evitar interrupções.

---

## 8. Documentação Técnica Completa

| Categoria | Documento | Finalidade |
| :--- | :--- | :--- |
| **Arquitetura** | [`docs/architecture/ARCHITECTURE.md`](docs/architecture/ARCHITECTURE.md) | Detalhamento do motor e renderizador. |
| **Design System** | [`DESIGN_SYSTEM_VISUAL.md`](DESIGN_SYSTEM_VISUAL.md) | Manual oficial e permanente de identidade visual e UI (Dark Obsidian Glassmorphism). |
| **Instalação** | [`docs/installation/INSTALLATION.md`](docs/installation/INSTALLATION.md) | Guia completo de primeiro setup. |
| **Configuração** | [`docs/installation/CONFIGURATION.md`](docs/installation/CONFIGURATION.md) | Dicionário de todas as variáveis do `.env`. |
| **Integração Web** | [`docs/integration/EXISTING_WEBSITE.md`](docs/integration/EXISTING_WEBSITE.md) | Guia passo a passo com Cloudflare Proxy. |
| **Emulador & DLL** | [`docs/reverse-engineering/EMULATOR_COMPATIBILITY.md`](docs/reverse-engineering/EMULATOR_COMPATIBILITY.md) | Contrato Java e exemplos de integração. |
| **Version.dll** | [`docs/reverse-engineering/VERSION_DLL.md`](docs/reverse-engineering/VERSION_DLL.md) | Hooks C++ e modos de execução. |
| **UI Customizada** | [`docs/distribution/ui-custom/README.md`](docs/distribution/ui-custom/README.md) | Pacote de interface `z_UI_WebPort.pak`. |
| **Testes** | [`docs/testing/TESTING.md`](docs/testing/TESTING.md) | Suíte de testes automatizados (75 testes). |
| **Releases** | [`docs/releases/RELEASE_PROCESS.md`](docs/releases/RELEASE_PROCESS.md) | Fluxo oficial de versionamento e publicação. |
| **Rede & Cloudflare** | [`docs/networking/CLOUDFLARE.md`](docs/networking/CLOUDFLARE.md) | Ingress com túneis Argo e proteção WAF. |
| **Perfis & Idiomas** | [`docs/profiles/COMPATIBILITY_PROFILES.md`](docs/profiles/COMPATIBILITY_PROFILES.md) | Compatibilidade de clientes e parâmetros de idioma. |
| **Governança** | [`docs/governance/GOVERNANCE.md`](docs/governance/GOVERNANCE.md) | Regras da comunidade e Discord. |

---

## 9. Suporte e Garantia

O **AION WEB ENGINE** é fornecido estritamente **"COMO É" (*AS-IS*)**, sem garantias de qualquer natureza.  
A equipe de mantenedores **não concede suporte técnico individual** para instalação, emuladores particulares ou clientes customizados. Para detalhes, leia [`SUPPORT.md`](SUPPORT.md).

---

## 10. Contribuição e Licença

- **Idioma Obrigatório:** Todas as contribuições, issues e revisões devem ser em **Português (Brasil)**. Consulte [`CONTRIBUTING.md`](CONTRIBUTING.md).
- **Código de Conduta:** Consulte [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md).
- **Licença:** Distribuído sob os termos da [Licença de Pesquisa Não Comercial e Educacional](LICENSE).
