# Referência Completa de Configuração (`.env`) — AION WEB PORT / AION WEB ENGINE

Este documento descreve detalhadamente cada uma das variáveis de configuração suportadas pelo **ConfigManager** e carregadas através do arquivo `.env` no **Host Web Port**.

> [!IMPORTANT]
> - **Diretriz Permanente:** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`.
> - **BYOC Apenas no Desenvolvimento e Fases Oficiais:** O modelo BYOC local aplica-se **apenas durante o desenvolvimento** (mantendo zero ativos proprietários no Git). Na evolução de produção: `1 - Fazer a portabilidade web funcionar 100%`; `2 - Modificar para que só o HOST precise do CLIENT`; `3 - Garantir que o jogador final só precisará acessar a URL para jogar.`; `4 - Garantir que o web port esteja funcionando normalmente como mmorpg, igual era no cryengine windows, só que 100% no navegador` (gerenciamento centralizado de sessões pelo Host Web Port para cada navegador remoto).

---

## 1. Variáveis de Sistema e Servidor

| Variável | Tipo | Padrão | Descrição |
| :--- | :---: | :---: | :--- |
| `NODE_ENV` | String | `production` | Ambiente de execução (`production` ou `development`). |
| `PORT` | Número | `3000` | Porta TCP local onde o servidor HTTP/WebSocket escutará. |
| `AUTO_START_APPLICATION` | Booleano | `false` | Se `true`, inicia o motor automaticamente ao ligar o processo. |
| `AUTO_START_WEB_SERVER` | Booleano | `false` | Se `true`, inicia o listener HTTP/WS automaticamente. |

---

## 2. Capacidade e Controle de Sessões

| Variável | Tipo | Padrão | Descrição |
| :--- | :---: | :---: | :--- |
| `MAX_PLAYERS` | Número | `100` | Limite máximo de jogadores conectados simultaneamente. Excedentes entram na fila de espera. |
| `MAX_SESSIONS_PER_DEVICE` | Número | `3` | Quantidade máxima de sessões permitidas por dispositivo (fingerprint de navegador). |
| `AION_SESSION_LEASE_MS` | Número | `15000` | Duração do lease de sessão (em milissegundos). A cada intervalo o cliente deve enviar heartbeat. |
| `AION_SESSION_SECRET` | String | — | Segredo criptográfico utilizado na assinatura dos tokens JWT de sessão. |
| `AION_RECONNECT_GRACE_MS` | Número | `30000` | Janela de tolerância para reconexão em caso de queda de rede antes de liberar a vaga. |

---

## 3. Firewall Geográfico (GeoIP)

| Variável | Tipo | Padrão | Descrição |
| :--- | :---: | :---: | :--- |
| `GEOIP_ENABLED` | Booleano | `true` | Ativa a filtragem de conexões por país de origem. |
| `GEOIP_ALLOWED_COUNTRIES` | String | `BR` | Lista de códigos ISO de países permitidos separados por vírgula. |
| `GEOIP_BLOCKED_COUNTRIES` | String | — | Lista de códigos de países expressamente bloqueados. |
| `GEOIP_ALLOW_UNKNOWN_COUNTRY` | Booleano | `false` | Define se IPs não mapeados na base GeoIP devem ser aceitos. |
| `EXTERNAL_ACCESS_ENABLED` | Booleano | `false` | Define se o acesso externo além da rede local (LAN) está habilitado. |
| `IP_ALLOWLIST` | String | — | Lista de endereços IP individuais com permissão irrestrita. |
| `IP_BLACKLIST` | String | — | Lista de endereços IP bloqueados imediatamente. |

---

## 4. Segurança, WAF e Limitação de Taxa

| Variável | Tipo | Padrão | Descrição |
| :--- | :---: | :---: | :--- |
| `SECURITY_ENABLED` | Booleano | `true` | Ativa o escudo de proteção WAF. |
| `RATE_LIMIT_ENABLED` | Booleano | `true` | Ativa a limitação de requisições por janela deslizante. |
| `MAX_REQUESTS_PER_MINUTE` | Número | `240` | Máximo de requisições HTTP permitidas por IP a cada 60 segundos. |
| `WEBSOCKET_RATE_LIMIT` | Número | `60` | Máximo de mensagens WebSocket permitidas por segundo. |
| `MAX_CONNECTIONS_PER_IP` | Número | `20` | Conexões simultâneas máximas permitidas a partir do mesmo IP. |
| `BLOCK_DURATION` | Número | `300` | Duração do banimento temporário em segundos após violação de segurança. |
| `ADMIN_ACCESS_LAN_ONLY` | Booleano | `true` | Restringe endpoints `/api/admin/*` exclusivamente à rede local ou token. |
| `AION_ADMIN_SECRET` | String | — | Token estático para autenticação de administradores remotos via header `Bearer`. |

---

## 5. Diretório de Cliente no Host e Conexão de Jogo (`AION_CLIENT_PATH` & `/ws/aion`)

| Variável | Tipo | Padrão | Descrição |
| :--- | :---: | :---: | :--- |
| `AION_CLIENT_PATH` | Caminho | — | Diretório raiz da instalação do cliente AION no Host (BYOC apenas durante o desenvolvimento; a partir da Fase 2, somente o Host precisa do cliente, servindo fatias `.pak` via HTTP `Range 206` para os navegadores remotos que acessam apenas a URL). |
| `AION_CLIENT_PROFILE` | String | `auto` | Seleciona adaptador de compatibilidade por versão do cliente (`auto`, `classic_5_0`, `aion_4_8`). |
| `AION_LOGIN_HOST` | String | `127.0.0.1` | Host allowlisted de destino TCP para o LoginServer no proxy `/ws/aion`. |
| `AION_LOGIN_PORT` | Número | `2106` | Porta TCP do LoginServer (padrão 2106). |
| `AION_GAME_HOST` | String | `127.0.0.1` | Host allowlisted de destino TCP para o GameServer no proxy `/ws/aion`. |
| `AION_GAME_PORT` | Número | `7777` | Porta TCP do GameServer (`7777` padrão; `7778` também aceita na allowlist). |
| `AION_ALLOW_LOOPBACK_TEST_PORTS` | Booleano | `false` | Em ambiente de testes (`NODE_ENV=test` ou `'1'`), libera portas efêmeras em loopback para `/ws/aion`. |
| `AION_LANG_PARAM` | String | `-lang:BRA` | Idioma L10N preferencial montado sobre `Data/` e `Textures/` pela VFS Web. |
| `AION_CC_PARAM` | String | `-cc:2` | Código de país passado ao protocolo de autenticação pelo perfil de cliente. |

---

## 6. Auto-Updater Oficial do GitHub

| Variável | Tipo | Padrão | Descrição |
| :--- | :---: | :---: | :--- |
| `AUTO_UPDATE_ENABLED` | Booleano | `false` | Habilita a verificação periódica de atualizações no GitHub. |
| `UPDATE_GITHUB_OWNER` | String | `kamidaki` | Proprietário oficial do repositório no GitHub. |
| `UPDATE_GITHUB_REPOSITORY` | String | `AION-WEB-ENGINE` | Nome oficial do repositório. |
| `UPDATE_GITHUB_CHANNEL` | String | `stable` | Canal de atualização (monitora tags `webport-v*`). |
| `UPDATE_CHECK_INTERVAL` | Número | `3600` | Intervalo de verificação em segundos. |
| `UPDATE_BACKUP_ENABLED` | Booleano | `true` | Cria backup dos arquivos antes de aplicar atualizações. |

---

## 7. Otimização AFK (Inatividade)

| Variável | Tipo | Padrão | Descrição |
| :--- | :---: | :---: | :--- |
| `AFK_IDLE_ENABLED` | Booleano | `true` | Habilita overlay e economia de recursos por inatividade. |
| `AFK_IDLE_TIMEOUT` | Número | `30` | Tempo em minutos sem input para ativação do estado ocioso. |
| `AFK_IDLE_OVERLAY_OPACITY` | Número | `0.80` | Nível de escurecimento visual durante o modo AFK. |
