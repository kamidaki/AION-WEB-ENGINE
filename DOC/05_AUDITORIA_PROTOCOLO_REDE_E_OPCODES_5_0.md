# 05 — Auditoria Completa de Protocolo de Rede e Matriz de Opcodes Aion Classic 5.0

Este volume audita a pilha de rede do Web Port ([AionWsTcpProxy.js](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/server/AionWsTcpProxy.js) -> [AionProtocolClient.js](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/public/js/net/AionProtocolClient.js) -> [AionNetAion.cpp](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/src/AionNetAion.cpp)) frente ao catálogo oficial de pacotes capturados do cliente **Aion Classic 5.0** (`D:\AION CLASSIC 5.0 - EMULADOR\Ferramentas e Documentos\Opcodes Oficiais - Classic 5.0`).

> [!IMPORTANT]
> - **Diretriz Permanente:** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`.
> - **Modelo de Sessões por URL:** Todos os jogadores acessam o jogo apenas pela URL em seus navegadores (BYOC aplica-se somente durante o desenvolvimento; nas Fases 2–4 apenas o Host retém os arquivos do cliente), enquanto o **Host Web Port** (`SessionManager.js` + `AionWsTcpProxy.js`) isola e gerencia cada sessão WebSocket -> TCP individualmente para cada navegador remoto.

---

## 1. Diagnóstico Arquitetural da Camada de Rede Atual

### 1.1 O Que Já Está Sólido e Validado (Incluindo PR #2)
1. **Framing e Criptografia LoginServer (`:2106`)**: Blowfish ECB (chave inicial estática -> chave dinâmica de sessão recebida em `SM_INIT`), RSA-1024 de credenciais (`CM_LOGIN`), `CM_AUTH_GG`, `CM_SERVER_LIST`, `CM_PLAY` e reconexão limpa para troca de servidor funcionam perfeitamente em C++/WASM.
2. **Framing e Criptografia GameServer (`:7777` / `:7778`)**: A cifra XOR progressiva de 8 bytes da NCSOFT (combinando a semente dinâmica de 32 bits entregue em `SM_KEY` com a chave estática Classic `C7 D9 78 ...`) e a codificação/decodificação de opcodes wire (`DecodeGsServerOpcode` / `EncodeGsClientOpcode` — complemento bitwise `~op` ou tabela wire 5.0) operam com precisão binária.
3. **Decodificação Integral de `PlayerAppearance` (76 Bytes) em `SM_CHARACTER_LIST` (`PR #2` — `b28af59`)**: `AionNetAion.cpp` agora extrai todos os campos de customização (`voice`, `skinRGB`, `hairRGB`, `eyeRGB`, `lipRGB`, `face`, `hair`, `deco`, `tattoo`, `faceContour`, `expression`, `jawLine`, `forehead..height`) + `dyeColor` dos itens visíveis e os expõe via `aion_net_get_char_customization`.

### 1.2 Quatro Gargalos e Falhas Críticas em `AionNetAion.cpp` + `AionWsTcpProxy.js`

1. **Gargalo Severo de CPU/GC: `RebuildWorldEntitiesJson()` a Cada Pacote ([AionNetAion.cpp:950+](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/src/AionNetAion.cpp))**:
   - Sempre que chega um `SM_MOVE`, `SM_NPC_INFO`, `SM_PLAYER_INFO` ou `SM_DELETE`, o C++ reconstrói uma **string JSON gigante com todas as entidades visíveis do mapa** e o JavaScript faz `JSON.parse()` do array inteiro no frame!
   - Em um cerco do Abyss ou praça de Sanctum com `150` entidades movendo-se a `5 pacotes/s` cada (`750 pacotes/s`), isso gera **centenas de megabytes por minuto de lixo de strings UTF-8/JS**, causando travamentos de Garbage Collector.
   - **Solução Obrigatória**: Substituir `RebuildWorldEntitiesJson()` por um **Buffer Binário Compartilhado (SoA / Struct Array) na memória linear WASM** (`struct WasmEntitySnapshot` de `64 bytes` alinhados: `objectId`, `templateId`, `entityType`, `stateFlags`, `x, y, z`, `vx, vy, vz`, `destX, destY, destZ`, `heading`, `hpPct`, `animActionId`, `timestampMs`), lido em zero-copy pelo `AionScene.js` via `Float32Array` / `Uint32Array`!

2. **Interpolação Quebrada em `SM_MOVE` (`0x0037` / wire `0x002F`)**:
   - O pacote `SM_MOVE` do Aion (`18..31` bytes) carrega `x, y, z`, `heading`, `moveTypeMask` e, dependendo dos bits da máscara (`0xC0` movimento direcional, `0x20` mouse/destino, `0x04` glide/voo), carrega o **vetor destino `(x2, y2, z2)` ou vetor velocidade `(vx, vy, vz)`**.
   - Hoje `AionNetAion.cpp` lê apenas a posição inicial `(x, y, z)` e descarta `moveTypeMask` e `(x2, y2, z2)`, fazendo entidades remotas darem "teleportes" discretos em vez de correrem/voarem suavemente na velocidade exata até `(x2, y2, z2)`!

3. **Desconexão Silenciosa por Falta de Heartbeats Obrigatórios do Classic 5.0**:
   - Na captura oficial do Classic 5.0, o pacote #1 mais enviado pelo cliente em todo o jogo é **`CM_CLIENT_PING_STATE` (`0x0150` / wire `0x0222`, `1.404` ocorrências)** seguido de **`CM_TIME_CHECK` (`0x0012` / wire `0x00E0`, `106` ocorrências — resposta obrigatória ao `SM_TIME_CHECK` `0x0027` do servidor para validação anti-speedhack!)** e `CM_PROTOCOL_PING_ACK` (`0x0122`). Sem responder `SM_TIME_CHECK` -> `CM_TIME_CHECK`, emuladores com proteção de tempo ativa derrubam a conexão após alguns minutos!

4. **Ausência de Proxy para o `ChatServer` (`porta 10241` / canais LFG/Trade/Class)**:
   - O Aion Classic separa os canais globais abertos (`LFG / Procurando Grupo`, `Comércio`, canais de Classe) em um **ChatServer TCP dedicado** (`opcodes_chat_client_5.0.csv`: `CM_SIGNATURE_LOGIN` `0x4005`, `CM_JOIN_OPEN_CHANNEL` `0x4010`, `CM_PING` `0x00FF`; `opcodes_chat_server_5.0.csv`: `SM_SIGNATURE_LOGIN_RESULT` `0x4002`, `SM_JOINED_CHANNEL` `0x4011`, `SM_CHANNEL_CHATTING` `0x001A`). `AionWsTcpProxy.js` hoje só aceita `target=login` e `target=game`, devendo aceitar também `target=chat`.

---

## 2. Panorama Quantitativo de Cobertura de Opcodes Classic 5.0

| Servidor / Direção | Total Oficial Classic 5.0 | Implementados Hoje no WASM | Cobertura Atual (%) | Status |
| :--- | :---: | :---: | :---: | :--- |
| **LoginServer `SM_*` (S -> C)** | `11` | `8` | **72,7%** | Funcional (faltam apenas variantes secundárias de ban/kick). |
| **LoginServer `CM_*` (C -> S)** | `6` | `5` | **83,3%** | Funcional (`AUTH_GG`, `LOGIN`, `SERVER_LIST`, `PLAY`, `UPDATE_SESSION`). |
| **GameServer `SM_*` (S -> C)** | `322` | `27` (+8 de Login = 35 total) | **8,4% GS** (`10,8%` global) | **Crítico**: faltam `295` pacotes `SM_*` para cobrir todos os sistemas de jogo. |
| **GameServer `CM_*` (C -> S)** | `211` | `12` (+5 de Login = 17 total) | **5,7% GS** (`6,2%` global) | **Crítico**: faltam `199` pacotes `CM_*` de ações do jogador. |
| **ChatServer `SM_*` + `CM_*`** | `4` + `6` | `0` + `0` | **0,0%** | Pendente adicionar target `chat` no `/ws/aion`. |

---

## 3. Ranking de Prioridade Baseado em Frequência Real na Captura Oficial Classic 5.0

Os dados abaixo provêm diretamente da contagem real de pacotes em sessão de jogo do nível 1 ao 60 (`opcodes_game_server_5.0.csv` e `opcodes_game_client_5.0.csv`). Note como **os pacotes mais frequentes de todo o jogo ainda estão `MISSING`**:

### 3.1 Top 25 Pacotes `SM_*` Mais Frequentes no Jogo Real (Ocorrências Capturadas)

| Rank | Ocorrências | Hex Lógico | Wire 5.0 | Classe `SM_*` | Payload (B) | Status Atual | Sistema de Jogo Impactado |
| :-: | ---: | :---: | :---: | :--- | :---: | :---: | :--- |
| 1 | **`3.669`** | `0x0005` | `0x001D` | `SM_ATTACK_STATUS` | `24` | **FALTA** | Mudanças de HP/MP em dano de skill, ticks de DoT/HoT e números de dano flutuante! |
| 2 | **`2.788`** | `0x0036` | `0x002E` | `SM_ATTACK` | `27..33` | **FALTA** | Animações de auto-attack, crítico, esquiva, bloqueio, parry e dano branco! |
| 3 | `1.847` | `0x0037` | `0x002F` | `SM_MOVE` | `18..31` | Parcial | Movimento de entidades (falta ler vetor destino `x2,y2,z2` e velocidade/glide). |
| 4 | **`1.757`** | `0x0079` | `0x01E9` | `SM_AUTO_GROUP` | `29` | **FALTA** | Localizador automático de instâncias/dungeons e battlegrounds (Dredgion). |
| 5 | **`778`** | `0x0021` | `0x0031` | `SM_CASTSPELL` | `22` | **FALTA** | Início de conjuração de skill (animação de cast + barra de conjuração do jogador/alvo). |
| 6 | **`773`** | `0x002B` | `0x003B` | `SM_CASTSPELL_RESULT` | `28..88` | **FALTA** | Impacto da skill, projétil, alvos atingidos, efeitos aplicados, dash/stumble/knockback! |
| 7 | `692` | `0x000E` | `0x0006` | `SM_NPC_INFO` | `107..267` | Implementado | Spawn de monstros, guardas, vendedores e objetos coletáveis. |
| 8 | `521` | `0x0016` | `0x000E` | `SM_DELETE` | `5` | Implementado | Despawn de entidade fora de alcance ou morta. |
| 9 | **`504`** | `0x0025` | `0x003D` | `SM_EMOTION` | `11..15` | **FALTA** | **Essencial**: sacar/guardar arma, morrer (`DIE`), sentar, abrir asas (`FLY`), pousar (`LAND`), Windstream, loot! |
| 10 | `284` | `0x0003` | `0x0013` | `SM_STATUPDATE_HP` | `8` | Implementado | Atualização direta de HP do jogador. |
| 11 | `277` | `0x0019` | `0x0009` | `SM_SYSTEM_MESSAGE` | `12..72` | Implementado | Mensagens de sistema L10N com parâmetros (`%0`, `%1`). |
| 12 | **`262`** | `0x0032` | `0x0022` | `SM_ABNORMAL_EFFECT` | `20..158` | **FALTA** | Ícones e VFX de buffs/debuffs/stuns ativos nos alvos e entidades próximas. |
| 13 | **`197`** | `0x0028` | `0x0038` | `SM_LOOKATOBJECT` | `9` | **FALTA** | Rotação de cabeça/corpo de NPCs e jogadores em direção ao seu alvo atual. |
| 14 | `88` | `0x0029` | `0x0039` | `SM_TARGET_SELECTED` | `14` | Implementado | Confirmação de seleção de alvo + HP/MP do alvo. |
| 15 | **`87`** | `0x0033` | `0x0023` | `SM_SKILL_COOLDOWN` | `3..39` | **FALTA** | Relógio de recarga (cooldown) nos botões das quickbars. |
| 16 | **`73`** | `0x008D` | `0x0185` | `SM_PONG` | `2` | **FALTA** | Cálculo real de latência RTT (Ping ms) no HUD. |
| 17 | **`60`** | `0x0081` | `0x0191` | `SM_CUBE_UPDATE` | `2..12` | **FALTA** | Capacidade de slots do inventário (Cubo) e Kinah. |
| 18 | **`53`** | `0x0027` | `0x003F` | `SM_TIME_CHECK` | `16` | **FALTA** | Sincronia de relógio do servidor (exige resposta `CM_TIME_CHECK`). |
| 19 | `52` | `0x0001` | `0x0011` | `SM_STATS_INFO` | `412` | Implementado | Bloco completo de atributos primários e secundários do personagem (`P`). |
| 20 | **`52`** | `0x00CF` | `0x0147` | `SM_MANTRA_EFFECT` | `12` | **FALTA** | Auras de Mantra de Chanter em grupo. |
| 21 | **`47`** | `0x00F4` | `0x016C` | `SM_FLY_TIME` | `8` | **FALTA** | Atualização da barra de tempo de voo (`FP`). |
| 22 | **`45`** | `0x002C` | `0x0024` | `SM_SKILL_LIST` | `17..39` | **FALTA** | Lista completa de skills e passivas aprendidas pelo personagem (`K`). |
| 23 | **`37`** | `0x001D` | `0x0035` | `SM_INVENTORY_UPDATE_ITEM` | `15..45` | **FALTA** | Alteração de quantidade, slot, durabilidade ou encantamento de item no inventário. |
| 24 | **`32`** | `0x00B6` | `0x01AE` | `SM_ITEM_USAGE_ANIMATION` | `28` | **FALTA** | Uso de poções, pergaminhos, comida e pedras de retorno (Return/Teleport Scroll). |
| 25 | **`23`** | `0x0031` | `0x0021` | `SM_ABNORMAL_STATE` | `15..107` | **FALTA** | Máscara de estados anormais do próprio jogador (stun, silence, root, sleep, buffs). |

---

## 4. Agrupamento Completo dos Opcodes Faltantes por Domínio Funcional

Para organizar a implementação em ondas limpas em `AionNetAion.cpp` + `AionProtocolClient.js`, os pacotes restantes dividem-se em **8 pacotes de domínio**:

### Domínio A — Sincronia Vital, Sessão, Configurações de UI e Passkey
- **S->C**: `SM_TIME_CHECK` (`0x0027`), `SM_PONG` (`0x008D`), `SM_GAME_TIME` (`0x0026`), `SM_CUSTOM_SETTINGS` (`0x00B7`), `SM_UI_SETTINGS` (`0x001E`), `SM_PLAYER_STATE` (`0x0043`), `SM_PLAYER_REGION` (`0x00D8`), `SM_SECURITY_TOKEN` (`0x0102`), `SM_QUIT_RESPONSE` (`0x0062`), `SM_DIE` (`0x00C1`), `SM_RESURRECT` (`0x00C2`).
- **C->S**: `CM_CLIENT_PING_STATE` (`0x0150`), `CM_TIME_CHECK` (`0x0012`), `CM_PROTOCOL_PING_ACK` (`0x0122`), `CM_CLIENT_STATUS_HEARTBEAT` (`0x0225`), `CM_UI_SETTINGS` (`0x001A` — persiste quickbars e layout de janelas no banco do servidor!), `CM_CUSTOM_SETTINGS` (`0x000C`), `CM_CHARACTER_PASSKEY` (`0x0020`), `CM_MAY_QUIT` (`0x0004`), `CM_QUIT` (`0x0003`), `CM_REVIVE` (`0x0008`), `CM_MAC_ADDRESS` (`0x00D6`).

### Domínio B — Combate, Skills, Chains, Buffs, Stigma e Transformações
- **S->C**: `SM_ATTACK` (`0x0036`), `SM_ATTACK_STATUS` (`0x0005`), `SM_CASTSPELL` (`0x0021`), `SM_CASTSPELL_RESULT` (`0x002B`), `SM_SKILL_CANCEL` (`0x002A`), `SM_SKILL_LIST` (`0x002C`), `SM_SKILL_REMOVE` (`0x002D`), `SM_SKILL_ACTIVATION` (`0x002E` — toggle stances), `SM_SKILL_COOLDOWN` (`0x0033`), `SM_ABNORMAL_STATE` (`0x0031`), `SM_ABNORMAL_EFFECT` (`0x0032`), `SM_EMOTION` (`0x0025`), `SM_MOTION` (`0x0093`), `SM_LOOKATOBJECT` (`0x0028`), `SM_HEADING_UPDATE` (`0x0039`), `SM_TRANSFORM` (`0x003A`), `SM_MANTRA_EFFECT` (`0x00CF`), `SM_STIGMA_SKILL_REMOVE` (`0x002F`).
- **C->S**: `CM_ATTACK` (`0x0033` — auto-attack), `CM_CASTSPELL` (`0x0021` — `skillId`, `level`, `targetType`, `targetObjId` ou `x,y,z` ground target, `time`), `CM_EMOTION` (`0x003B`), `CM_MOTION` (`0x004F`), `CM_TOGGLE_SKILL_DEACTIVATE` (`0x0022`), `CM_REMOVE_ALTERED_STATE` (`0x0023` — clicar direito para remover buff), `CM_EQUIP_STIGMA` / `CM_REMOVE_STIGMA` (`0x003C`).

### Domínio C — Inventário (Cubo), Equipamentos, Uso de Itens, Armazém e Encantamento
- **S->C**: `SM_INVENTORY_INFO` (`0x001A` — inventário completo no login!), `SM_INVENTORY_ADD_ITEM` (`0x001B`), `SM_INVENTORY_UPDATE_ITEM` (`0x001D`), `SM_DELETE_ITEM` (`0x001C`), `SM_CUBE_UPDATE` (`0x0081`), `SM_ITEM_USAGE_ANIMATION` (`0x00B6`), `SM_ITEM_COOLDOWN` (`0x0067`), `SM_WAREHOUSE_INFO` (`0x00A7`), `SM_WAREHOUSE_ADD_ITEM` (`0x00A8`), `SM_WAREHOUSE_UPDATE_ITEM` (`0x00AA`), `SM_WAREHOUSE_DELETE_ITEM` (`0x00A9`).
- **C->S**: `CM_EQUIP_ITEM` (`0x002E`), `CM_MOVE_ITEM` (`0x00B4`), `CM_SPLIT_ITEM` (`0x00B5`), `CM_DELETE_ITEM` (`0x0027`), `CM_USE_ITEM` (`0x002D`), `CM_EQUIPMENT_CHANGE_USE` (`0x00F1` — troca rápida de set), `CM_MANASTONE` / `CM_GODSTONE_SOCKET` / `CM_SELECT_DECOMPOSABLE` (`0x00A9`).

### Domínio D — Diálogos de NPC, Missões (Quests), Cutscenes e Teleporte/Voo
- **S->C**: `SM_DIALOG_WINDOW` (`0x003C` — abre HTML dialog / loja / warehouse / flight teleport), `SM_QUEST_LIST` (`0x0047`), `SM_QUEST_COMPLETED_LIST` (`0x007A`), `SM_QUEST_ACTION` (`0x007B` — aceitar, atualizar passo, concluir, abandonar), `SM_NEARBY_QUESTS` (`0x007E` — ícones sobre NPCs!), `SM_PLAY_MOVIE` (`0x0069`), `SM_FLY_TIME` (`0x00F4`), `SM_WINDSTREAM` (`0x00A2`), `SM_WINDSTREAM_ANNOUNCE` (`0x00A3`), `SM_TELEPORT_MAP` (`0x00C3`), `SM_USE_OBJECT` (`0x00C4`).
- **C->S**: `CM_SHOW_DIALOG` (`0xFFFC` — clique direito no NPC!), `CM_DIALOG_SELECT` (`0xFFFE` — escolha de link/quest/recompensa no diálogo!), `CM_CLOSE_DIALOG` (`0xFFFD`), `CM_QUEST_SHARE` / `CM_DELETE_QUEST`, `CM_QUEST_TELEPORT` (`0x00C5`), `CM_PLAY_MOVIE_END` (`0x0051`), `CM_TELEPORT_SELECT` (`0x00B7`), `CM_TELEPORT_ANIMATION_DONE` (`0xFFE7`), `CM_WINDSTREAM` (`0x0046`), `CM_USE_OBJECT`.

### Domínio E — Loot de Monstros, Coleta (Gathering) e Crafting
- **S->C**: `SM_LOOT_STATUS` (`0x00CC` — brilho no corpo saquável), `SM_LOOT_ITEMLIST` (`0x00CD`), `SM_GATHER_STATUS` (`0x0022`), `SM_GATHER_UPDATE` (`0x0023`), `SM_RECIPE_LIST` (`0x00CF`), `SM_CRAFT_ANIMATION` (`0x00B4`), `SM_CRAFT_UPDATE` (`0x00B5`).
- **C->S**: `CM_START_LOOT` (`0x006A`), `CM_LOOT_ITEM` (`0x006B`), `CM_GATHER` (`0x0006`), `CM_CRAFT` (`0x00B0`), `CM_RECIPE_LIST` (`0x00B6`).

### Domínio F — Comércio NPC, Trade entre Jogadores, Loja Privada e Broker Global
- **S->C**: `SM_SELL_ITEM` (`0x003E`), `SM_TRADELIST` (`0x00FC`), `SM_EXCHANGE_REQUEST` / `SM_EXCHANGE_ADD_ITEM` / `SM_EXCHANGE_ADD_KINAH` / `SM_EXCHANGE_CONFIRMATION`, `SM_BROKER_SERVICE`, `SM_GLOBAL_TRADE_SALESLOG` (`0x0141`), `SM_QUNA_SHOP` / `SM_NPSHOP_GOODS`.
- **C->S**: `CM_BUY_ITEM` (`0x0036`), `CM_SELL_ITEM`, `CM_EXCHANGE_*`, `CM_BROKER_*`, `CM_GLOBAL_TRADE_SALESLOG` (`0x0101`), `CM_NPSHOP_GOODS_COUNT` (`0x00AA`).

### Domínio G — Social: Grupo (Party), Aliança, Legião (Guild), Amigos, Correio e Duelo
- **S->C**: `SM_GROUP_INFO` (`0x005A`), `SM_GROUP_MEMBER_INFO` (`0x005B`), `SM_ALLIANCE_INFO` (`0x00F5`), `SM_ALLIANCE_MEMBER_INFO` (`0x00F6`), `SM_AUTO_GROUP` (`0x0079`), `SM_LEGION_INFO` (`0x006E`), `SM_LEGION_MEMBERLIST` (`0x009D`), `SM_LEGION_UPDATE_EMBLEM`, `SM_FRIEND_LIST` (`0x0084`), `SM_FRIEND_STATUS` (`0x00E3`), `SM_MAIL_SERVICE` (`0x00A1`), `SM_DUEL` (`0x0099`), `SM_QUESTION_WINDOW` (`0x0034` — popups Sim/Não de invite/resurrect/duel!).
- **C->S**: `CM_INVITE_TO_GROUP`, `CM_GROUP_DISTRIBUTION`, `CM_AUTO_GROUP`, `CM_LEGION`, `CM_FRIEND_ADD` / `CM_FRIEND_DEL`, `CM_READ_MAIL` / `CM_SEND_MAIL`, `CM_DUEL_REQUEST`, `CM_QUESTION_RESPONSE` (`0x0035`).

### Domínio H — Abyss, Fortalezas (Siege), Rankings, Títulos, Pets e Instâncias
- **S->C**: `SM_ABYSS_RANK` (`0x00EC`), `SM_ABYSS_RANK_UPDATE` (`0x0088`), `SM_SIEGE_LOCATION_INFO` (`0x00D1`), `SM_INFLUENCE_RATIO` (`0x0055`), `SM_ARTIFACT_INFO`, `SM_RANK_LIST` (`0x0130`), `SM_RANKING_READY` (`0x01B5`), `SM_TITLE_INFO` (`0x00AF`), `SM_PET` (`0x0065`), `SM_INSTANCE_INFO` (`0x008C`).
- **C->S**: `CM_ABYSS_RANKING_PLAYERS`, `CM_RANKING_SUBSCRIBE` (`0x00F3`), `CM_TITLE_SET` (`0x009B`), `CM_PET` / `CM_PET_EMOTE`, `CM_INSTANCE_INFO` (`0x00C1`), `CM_SHOW_MAP` (`0x00D5`).
