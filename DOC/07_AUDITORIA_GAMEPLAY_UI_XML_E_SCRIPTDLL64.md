# 07 — Arquitetura Clean-Room de Gameplay Completo (`Game.dll` + `ScriptDLL64.dll`) e UI XML Integral

Como o binário nativo `Game.dll` (`31,7 MB`) possui apenas `3%` de código-fonte reconstruído em `Códigos bin64` e `ScriptDLL64.dll` (`21,7 MB`) não possui código-fonte C++ disponível, atingir **100% de paridade jogável na Web** exige uma **arquitetura Clean-Room 100% orientada aos arquivos XML/binários originais dos `.pak` servidos pelo Host Web Port + pacotes oficiais Classic 5.0**.

> [!IMPORTANT]
> - **Diretriz Permanente:** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`.
> - **Objetivo Final (Fases 1 a 4):** BYOC aplica-se apenas durante o desenvolvimento. Em produção, somente o Host mantém os arquivos do cliente, o jogador final abre apenas a URL no navegador e o jogo opera 100% como MMORPG nativo em WebAssembly/WebGPU com sessões gerenciadas pelo Host Web Port.

Este volume especifica como construir cada sistema de gameplay e cada tela de UI faltante sem depender de código fechado.

---

## 1. Indexador Nativo de Catálogos em WASM (`ClientCatalogsAion.cpp`)

Toda a lógica do cliente Aion é guiada pelas tabelas de dados já presentes dentro de `Data/*.pak` e `L10N/BRA/Data/*.pak`. Em vez de parsear centenas de megabytes de XML em JavaScript (o que estouraria a memória JS), deve-se criar um módulo C++ `ClientCatalogsAion.cpp` no `engine-wasm` que lê o Binary XML `0x80` e indexa tabelas `unordered_map` compactas sob demanda:

| Catálogo nos `.pak` | Arquivos Originais | Estrutura Indexada em C++/WASM | Sistemas Alimentados |
| :--- | :--- | :--- | :--- |
| **Skills & Chains** | `skills/skills*.xml`, `skills/skill_tree.xml`, `skills/skill_learns.xml` | `SkillTemplate`: `id`, `nameStrId`, `iconDds`, `castTimeMs`, `cooldownMs`, `rangeM`, `costMp/Dp/Hp`, `targetType`, `animName`, `vfxCast`, `vfxHit`, `chainPreSkillId`, `chainWindowMs` | Quickbars, Castbar, Grafo de Chain Skills (proc piscando!), Livro `K`, alcance de ataque. |
| **Itens & Sets** | `items/client_items_armors.xml`, `_weapons.xml`, `_misc.xml`, `item_sets.xml` | `ItemTemplate`: `id`, `nameStrId`, `iconDds`, `equipSlotMask`, `meshPathM/F`, `materialId`, `quality` (Common..Mythic), `dyeable`, `usable`, `stats[]` | Inventário `I`, Perfil `P`, anexos 3D de armas/armaduras, tooltips ricos, loot e broker. |
| **NPCs, Monstros & Lojas** | `npcs/npc_clients.xml`, `npc_shoplist.xml`, `goodslist.xml`, `tribe_relation.xml` | `NpcTemplate`: `id`, `nameStrId`, `titleStrId`, `meshDir`, `scale`, `boundRadius`, `cursorType` (talk/attack/loot/shop), `tribe`, `grade` (Normal/Elite/Hero/Legendary) | Moldura de Target (borda Elite/Boss!), hostilidade por tribo, cursor contextual, lojas. |
| **Quests & Scripts (`ScriptDLL64`)** | `quest/quest.xml`, `squest/*.xml`, `HTMLPages/*.xhtml` | `QuestTemplate`: `id`, `nameStrId`, `minLevel`, `category` (Campaign/Standard/WorkOrder), `startNpcIds[]`, `steps[]`, `rewards[]`, `selectRewards[]` | Diário `J`, ícones azuis/amarelos sobre NPCs, tracker lateral e diálogos HTML interativos! |
| **Mapas, Zonas & Voo** | `world/worldid.xml`, `zonemap.xml`, `fly_path.xml`, `windstreams.xml` | `ZoneMapDef`: `worldId`, `ddsMapTex`, `worldSize`, `offsetX/Y`, `subzones[]`, `windstreams[]`, `teleporters[]` | Minimapa Radar, Mapa Mundial `M`, Windstreams e transporte aéreo entre vilas. |

---

## 2. Substituição Clean-Room da `ScriptDLL64.dll` (Motor de Diálogos XHTML & Quests)

A análise forense REA (`ev_354ae07a0ee27417fb25ec05975eee2667824ddd59353196cd8f5d538706ec6f`) demonstrou que no cliente o papel visível da `ScriptDLL64.dll` reside na amarração entre **diálogos XHTML de NPCs (`L10N/BRA/Data/HTMLPages/*.xhtml`)** e transições de páginas de quest:
1. Quando o jogador clica com o botão direito em um NPC, o cliente envia `CM_SHOW_DIALOG` (`0xFFFC`, `targetObjectId`).
2. O GameServer responde `SM_DIALOG_WINDOW` (`0x003C`: `targetObjId`, `dialogId`, `questId`, `pageId`).
3. O cliente resolve o arquivo `.xhtml` correspondente a `(npcName, pageId, questId)` dentro de `HTMLPages.pak`.
4. Os arquivos `.xhtml` da NCSOFT usam tags especiais de hiperlink e dicionário:
   - `[%dic:STR_DIC_...%]` -> traduzido via `AionXmlAion` StringTable;
   - `<a action="HACTION_QUEST_SELECT" param="1001">` ou `[%quest_summary:1001%]` -> ao clicar, envia `CM_DIALOG_SELECT` (`0xFFFE`: `targetObjId`, `dialogActionId`, `extendedRewardIndex`, `lastPage`, `questId`)!
5. Como o navegador já é o melhor motor XHTML/CSS do mundo, **um sanitizador e resolvedor de macros `[%...%]` de ~400 linhas em `CryUiRenderer.js` conectado ao `CM_DIALOG_SELECT` e `SM_QUEST_ACTION` reproduz 100% dos diálogos de NPCs, missões de campanha, recompensas selecionáveis, lojas, armazéns e teletransportadores sem precisar de uma única linha binária da `ScriptDLL64.dll`!**

---

## 3. Loop Completo de Combate, Skills, Chains e Movimento Aéreo

### 3.1 Máquina de Estados de Combate (`CombatController.js` + `AionNetAion.cpp`)
1. **Seleção e Auto-Attack**:
   - `Tab` cicla inimigos hostis no cone frontal (`<= 30m`) ordenados por distância; clique simples seleciona (`CM_TARGET_SELECT`); duplo clique ou tecla `C` / `Attack` aproxima até `weaponRange + targetBoundRadius` (pathing direto com desvio simples) e envia `CM_ATTACK` (`0x0033`) / postura de combate `CM_EMOTION` (`EMOTION_SWITCH_ARM`).
   - Ao receber `SM_ATTACK` (`0x0036`), toca a animação `.caf` de golpe no atacante, rastro `CryCharFxTrail` na arma, som de impacto `.ogg` e dispara números flutuantes de dano (branco normal, amarelo grande com shake em Crítico, texto `"Parry"` / `"Block"` / `"Dodge"`).
2. **Skills, Castbar, Chains (`SkillGraph`) e Ground-Target AoE**:
   - Pressionar `1..=` verifica cooldown (`SM_SKILL_COOLDOWN`), MP/DP, estado anormal (`Stun`/`Silence` em `SM_ABNORMAL_STATE`) e distância; envia `CM_CASTSPELL` (`0x0021`).
   - `SM_CASTSPELL` (`0x0021`) inicia animação de conjuração + VFX nas mãos + `cast_gauge_dialog.xml` (tanto para o jogador quanto na moldura do Target, permitindo interromper skills de bosses!).
   - **Sistema Icônico de Chain Skills do Aion**: quando `SM_CASTSPELL_RESULT` (`0x002B`) confirma acerto (ou quando `SM_ABNORMAL_STATE` ativa proc de `Stumble` / `Knockback` / `Aerial Thrust` / `Parry`!), o `SkillGraph` ilumina o botão de Chain correspondente e exibe o **atalho contextual central de reação (`chain_skill_dialog.xml`)** por `chainWindowMs`!
3. **Voo Livre (`PageUp`/`PageDown`), Gliding (`Barra de Espaço` no ar) e Windstreams**:
   - `PageUp` em zona permitida envia `CM_EMOTION` (`FLY`), abre o modelo `.chr` das asas no osso `wing`, troca física `PE_LIVING` para modo gravidade zero 3D (`R`/`F` sobe/desce) e drena a barra `fly_gauge01` sincronizada por `SM_FLY_TIME`.
   - Pressionar `Espaço` durante um salto ou queda ativa **Glide** (`moveTypeMask |= 0x04`), inclinando o vetor de queda com impulso frontal — mecânica central de travessia do Aion Classic!
   - Entrar num túnel de **Windstream** (`SM_WINDSTREAM`) interpola o personagem ao longo da curva spline lida pelo `CPathFileReader` (`FlyPathTable`) em alta velocidade.

---

## 4. Paridade Completa de UI XML Nativa (Lobby + In-Game)

### 4.1 Correções Obrigatórias no Lobby (`UI_Login`, `UI_ServerSelect`, `UI_Select`, `UI_Create`)
1. **`UI_ServerSelect`**: Renderizar os cartões verticais ilustrados Classic 5.0 (`Aion0000.jpg`), selo `"Último login"`, textos descritivos, contagem de personagens, modal de servidor indisponível (`Aion0001.jpg`) e chamar `this.onReturnToLogin?.()` sempre que entrar em `renderServerSelectScreen` para restaurar a floresta `Levels/login` (eliminando o bug de `step_14.png`).
2. **`UI_Select`**: Garantir transição imediata para `login_c50_select_01a.cgf` mesmo com `0` personagens (eliminando o bug de `step_8.png`), renderizar todos os **8 slots** com emblemas de classe e `"Click to create a character."`, anexar armas equipadas via `BoneAttachment` e implementar o modal numérico **Character Passkey (PIN de 6–8 dígitos)**.
3. **`UI_Create`**: Aproveitando o tinting `<diffuse>_mask.dds`, os 10 slots esqueléticos e o parser de 76B já entregues no `PR #2`, habilitar a etapa interativa completa de **Customização de Aparência (76 bytes)** (`ui_create.xml`: presets prontos, penteados `.cgf`, rostos, vozes `.ogg` de teste, paletas `skinRGB`/`hairRGB`/`lipRGB`/`eyeRGB`, tatuagens e os sliders de altura/proporção corporal), serializando todos os 56 bytes finais reais em `BuildCmCreateCharacter` em vez de `WriteZeros(49)`.

### 4.2 Janelas Essenciais de Gameplay In-World (`game_hud_s2` + `Data/UI/game/*.xml`)
- **HUD Permanente**:
  - Retrato 3D/ícone real em `basic_status_dialog` (eliminando o círculo preto de `step_16.png`);
  - **Radar Funcional**: canvas circular mascarado renderizando `Levels/<map>/radar_map.dds` rotacionado + pontos brancos (NPCs), verdes (Party), vermelhos (inimigos/Asmodians/Elyos), ícones de Quest e botão `M`; corrigir layout de `subzone_name` vs. coordenadas;
  - **4 Quickbars Completas** (`1..=`, `Alt+1..=`, `Ctrl+1..=`, barra flutuante) com drag-and-drop de skills/itens, contagem de poções, indicador de alcance (número vermelho fora de range), varredura radial de cooldown e persistência via `CM_UI_SETTINGS`.
- **Janelas Modais Arrastáveis (decodificadas via `AionXmlAion` `0x80`)**:
  - **`I` — Inventário / Cubo (`inventory_dialog.xml`)**: abas Itens / Quest / Especial, Kinah, Quna, ordenação automática, divisão de pilha (`Shift+Click`), descarte e expansão de cubo;
  - **`P` — Perfil / Equipamento (`status_dialog.xml`)**: viewport 3D do personagem com rotação + 17 slots de equipamento + abas de Atributos (`SM_STATS_INFO`), Títulos (`SM_TITLE_INFO`) e Abyss Rank (`SM_ABYSS_RANK`);
  - **`K` — Habilidades & Chains (`skill_dialog.xml`)**: abas Ativas, Passivas, Chains (diagrama visual de ramificação!) e Stigmas;
  - **`J` — Diário de Missões (`quest_dialog.xml`)** + Tracker transparente lateral direito com links clicáveis de localização (`[%pos:...]`);
  - **`M` — Mapa Mundial (`map_dialog.xml`)**: mapa vetorial/DDS de Atreia e da zona atual com neblina/marcadores de quests, membros da party e compartilhamento de posição no chat;
  - **Loot (`loot_dialog.xml` com botão `"Pegar Tudo"`), Loja NPC (`shop_dialog.xml`), Armazém (`warehouse_dialog.xml`), Broker (`broker_dialog.xml`), Grupo/Aliança, Legião (`G`) e Correio**.
