# Política de Privacidade e Proteção de Dados — AION WEB ENGINE

<p align="center">
  <a href="./PRIVACY.md"><img src="https://img.shields.io/badge/Idioma-Portugu%C3%AAs_Brasil_(Padr%C3%A3o)-10b981?style=for-the-badge&logo=markdown&logoColor=white" alt="PT-BR Padrão" /></a>
  <a href="../en/legal/PRIVACY.md"><img src="https://img.shields.io/badge/Language-English_(Optional)-3b82f6?style=for-the-badge&logo=markdown&logoColor=white" alt="EN Optional" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/LGPD-Lei_n%C2%BA_13.709%2F2018-10b981?style=flat-square" alt="LGPD" />
  <img src="https://img.shields.io/badge/GDPR-EU_2016%2F679-3b82f6?style=flat-square" alt="GDPR" />
  <img src="https://img.shields.io/badge/CCPA-California_Privacy-6366f1?style=flat-square" alt="CCPA" />
  <img src="https://img.shields.io/badge/Telemetria_Externa-ZERO_(100%25_Local)-0ea5e9?style=flat-square" alt="Zero Telemetria" />
</p>

> [!IMPORTANT]
> **PRINCÍPIO DE *PRIVACY BY DESIGN* E ZERO TELEMETRIA EXTERNA:**  
> O **AION WEB ENGINE** foi projetado sob o princípio estrito de minimização de dados e execução local. O código-fonte distribuído neste repositório **não contém rastreadores ocultos, não coleta dados pessoais para servidores de terceiros e não comercializa informações de usuários**.

<p align="center">
  <img src="../../assets/svg/divider.svg" alt="Divider" width="100%" />
</p>

## 1. Conformidade Legal Internacional

Esta Política de Privacidade estabelece de forma transparente como os dados técnicos são processados durante o uso do código-fonte do **AION WEB ENGINE**, do painel **Aion Web Port** e dos canais comunitários associados, em estrita observância à:
- **LGPD (Lei Geral de Proteção de Dados Pessoais — Lei Federal nº 13.709/2018 — Brasil)**;
- **GDPR (Regulamento Geral sobre a Proteção de Dados — Regulamento UE 2016/679 — União Europeia)**;
- **CCPA (California Consumer Privacy Act — Estados Unidos)**.

---

## 2. Arquitetura de Fluxo de Dados e Fronteira de Privacidade

```mermaid
%%{init: {'theme': 'dark', 'themeVariables': { 'primaryColor': '#0f172a', 'primaryTextColor': '#f8fafc', 'primaryBorderColor': '#10b981', 'lineColor': '#38bdf8'}}}%%
flowchart TB
    subgraph LocalUser["AMBIENTE DO NAVEGADOR DO JOGADOR (ACESSO PELA URL)"]
        IDB["IndexedDB / OPFS<br/>Cache de Fatias .pak e Shaders Validados (SHA-256)"]
        Session["Memória Volátil de Sessão<br/>Estado WebGPU / WebGL 2.0 + Buffer de Entrada"]
    end

    subgraph LocalHost["AMBIENTE DO HOST WEB PORT (GERENCIADOR DE SESSÕES)"]
        Metrics["Telemetria Operacional Local (127.0.0.1)<br/>CPU, RAM, Latência de Rede e Saúde de Sessões"]
        Logs["Logs Operacionais Locais<br/>logs/ (Ignorados pelo .gitignore)"]
    end

    subgraph External["SERVIÇOS EXTERNOS DE TERCEIROS (RASTREADORES / ANALYTICS)"]
        Trackers["Servidores de Telemetria / Ads / Analytics"]
    end

    IDB <==>|"Validação de Hash SHA-256"| LocalHost
    Session <==>|"WebSocket Binário Efêmero"| LocalHost
    LocalHost -.->|"BLOQUEADO: ZERO ENVIO DE DADOS"| Trackers
```

---

## 3. Matriz de Processamento de Dados

| Categoria de Dado | Onde é Processado | Retenção | Compartilhamento Externo | Finalidade Técnica |
| :--- | :--- | :--- | :---: | :--- |
| **Cache de Ativos (`.pak` / `.wasm`)** | `IndexedDB` / `OPFS` do navegador do próprio usuário | Até limpeza manual pelo usuário no navegador | **Nenhum** | Evitar retransferência de pacotes e validar integridade via SHA-256. |
| **Métricas de Hardware (`CPU`, `RAM`, `I/O`)** | Loopback local (`127.0.0.1`) no `Aion Web Port` | Efêmera em memória (`60` amostras) | **Nenhum** | Exibir gráficos de saúde operacional para o administrador local. |
| **Pacotes de Autenticação do Jogo** | Memória volátil entre o navegador e o emulador configurado pelo operador | Efêmera (durante a sessão TCP/WS ativa) | **Nenhum** | Permitir o *handshake* padrão `LoginServer (2106)` / `GameServer (7777)`. |
| **Metadados Públicos de Commit e PR** | Repositório público do GitHub (`kamidaki/AION-WEB-ENGINE`) | Permanente no histórico Git público | Público no GitHub | Auditoria de contribuições técnicas e liberação opcional no Discord (`Discord-User`). |

---

## 4. Armazenamento Local no Navegador (`IndexedDB`, `OPFS` e `CacheStorage`)

> [!NOTE]
> O cliente web utiliza exclusivamente tecnologias nativas de armazenamento do navegador (`IndexedDB`, *Origin Private File System* e `CacheStorage`) para guardar fatias de arquivos `.pak` validadas por hash `SHA-256`. Nenhum *cookie* de rastreamento publicitário ou *fingerprinting* comportamental externo é utilizado. Diretriz permanente: `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`.

O usuário pode remover integralmente todos os dados armazenados localmente a qualquer instante limpando os dados do site nas configurações do navegador ou executando no console de desenvolvedor:

```javascript
indexedDB.deleteDatabase('aion_asset_cache_v1');
```

---

## 5. Direitos dos Titulares de Dados (Art. 18 da LGPD e Arts. 15–22 do GDPR)

Como o **AION WEB ENGINE** não mantém banco de dados centralizado de usuários finais:
1. **Autonomia Total Local:** Todos os logs, caches e configurações gerados na sua máquina pertencem exclusivamente a você e podem ser apagados diretamente no seu sistema operacional ou navegador.
2. **Dados em Plataformas de Terceiros (GitHub e Discord):** Caso você interaja com o repositório no GitHub ou com o servidor no Discord, seus dados de perfil público seguem as respectivas políticas da *GitHub, Inc.* e da *Discord Inc.*
