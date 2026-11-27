# 04 — Diagnóstico Visual e Funcional Comparativo (Cliente Windows Nativo vs. Web Port)

Este documento cruza tela por tela as **8 capturas reais do cliente Windows 64-bit nativo (`Aion.bin`)** em `D:\GameForge\aionclassic\Screenshot\Aion0000.jpg`–`Aion0007.jpg` com as capturas E2E do Web Port (`step_4.png` a `step_16_shot_1_in_world_1280x800.png`) e registra o que **já foi solucionado pelos commits recentes (`PR #1` `7d15a24` e `PR #2` `b28af59` / `cf1e718`)** vs. o que permanece pendente para 100% de fidelidade no navegador (`"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`).

---

## 1. Tela 1 — Login (`Aion0007.jpg` Nativo vs. Login Web Port)

| Aspecto Auditado | Executável Windows Nativo (`Aion0007.jpg`) | Estado Atual no Web Port | Causa-Raiz Exata no Código & Correção |
| :--- | :--- | :--- | :--- |
| **Iluminação Atmosférica & Bloom / Glare** | Feixes luminosos dourados intensos atravessando as copas das árvores (`CREGlare` + billboards aditivos de god-rays + partículas de pólen/poeira flutuando). | Floresta 3D `Camera_Login_07` carrega corretamente, mas sem passe de Bloom/Glare HDR e com emissores de partículas procedurais simplificados. | `XRenderD3D9` possui `CREGlare` + `D3DHDRRender.cpp`; `WebGPUBackend.js` renderiza em `rgba8` direto na swapchain sem FBO HDR `rgba16float` + mip-chain bloom downsample/upsample, e `VfxParticleSystem.js` não lê texturas/curvas reais dos `.prt` de `login_screen`. |
| **Barra Inferior & Rodapé Legal NCSOFT** | Faixa escura translúcida no rodapé com botões `Créditos`, `Opções`, `Sair` ancorados à direita e texto centralizado `Copyright (C) NCSOFT Corporation. All Rights Reserved.` | Campos de ID/Senha e botão `OK` posicionados via `UI_Login.xml`, porém faltam elementos secundários de rodapé/versão ou cortes de skin de borda. | [CryUiRenderer.js](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/public/js/ui/CryUiRenderer.js) filtra/simplifica nós estáticos do `ui_login.xml` sem renderizar todos os `<Static>` de rodapé e sem aplicar blending aditivo nos glows de hover dos botões. |

---

## 2. Tela 2 — Seleção de Servidor (`Aion0000/0001/0002/0004/0006.jpg` vs. `step_4.png` e `step_14.png`)

### Divergência Crítica #1: Cards Ilustrados Classic 5.0 vs. Tabela HTML Simples
- **No Cliente Windows Nativo (`Aion0000.jpg`, `Aion0004.jpg`)**:
  - Os 3 servidores (`Classic Remake: Brasil`, `Battle Royale: Brasil`, `Versão Oficial: Brasil`) aparecem como **grandes cartões verticais ilustrados lado a lado** com arte da Torre da Eternidade ao fundo, moldura dourada ornamentada no servidor selecionado, selo azul superior `"Último login"`, título dourado centralizado, texto descritivo do servidor no corpo do cartão (`"Servidor fiel ao Aion Classic, focado na experiência original..."`), ícone de silhueta humana + contagem de personagens criados (`0`, `1`, `2`), botão central `"Entrar no Servidor Selecionado"` e barra inferior (`Créditos`, `Opções`, `Reconectar`, `Sair`).
  - Quando um servidor está offline (`Aion0001.jpg`, `Aion0002.jpg`), o cartão exibe `"Não é possível conectar"` em cinza e abre um modal translúcido central (`"Não é possível conectar-se ao servidor selecionado."` + botão `Confirmar`).
- **No Web Port Atual (`step_4.png`)**:
  - Renderiza uma **janela retangular pequena com linhas horizontais simples de texto** (`Servidor | Personagens | Status` -> `Versão Oficial: Brasil | 6 | Disponível`), sem arte dos cartões, sem descrições, sem badge `"Último login"` e com botões `Conectar` / `Voltar` básicos.
- **Causa-Raiz no Código**:
  - [CryUiRenderer.js](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/public/js/ui/CryUiRenderer.js#L1320-L1479) (`renderServerSelectScreen`) constrói manualmente uma lista DOM customizada em vez de montar o layout Classic 5.0 de cartões (`v5_server_list` / `ui_serverselect.xml` + strings de descrição `STR_SERVER_DESC_*` e texturas de card em `textures/ui/`).

### Divergência Crítica #2: Vazamento da Cena 3D do Santuário ao Voltar para Servidores (`step_14.png`)
- **Observado em `step_14.png`**: Ao clicar em `"Reconectar"` a partir da Seleção de Personagem para voltar à Seleção de Servidor, **o fundo permanece no Santuário 3D com as pernas do personagem cortadas atrás do modal de servidores**, em vez de restaurar a floresta `Levels/login` (`Camera_Login_07`) como em `Aion0004.jpg` e `Aion0006.jpg`!
- **Causa-Raiz Exata no Código**:
  - Em [CryUiRenderer.js:1569-1577](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/public/js/ui/CryUiRenderer.js#L1569-L1577), o botão `select_server` chama `this.protocol.returnToServerSelect()` ou `this.renderServerSelectScreen(this._lastServers)` **sem invocar `this.onReturnToLogin?.()`**, de modo que `app.js` nunca restaura `this._loginSceneData` (`Camera_Login_07`) nem limpa `this._lastCharSelectCamKey`!

---

## 3. Tela 3 — Seleção de Personagem (`Aion0003.jpg` / `Aion0005.jpg` vs. `step_8.png` e `step_12.png`)

| Aspecto Auditado | Executável Windows Nativo (`Aion0003.jpg` Elyos / `Aion0005.jpg` Asmodian) | Estado Atual no Web Port (`step_8.png` / `step_12.png`) | Causa-Raiz Exata no Código |
| :--- | :--- | :--- | :--- |
| **Cenário 3D quando Conta tem 0 Personagens** | Mesmo com slots vazios, faz transição para o Santuário 3D de seleção. | Em `step_8.png` (0 personagens), o painel lateral de seleção abriu **sobre a floresta verde de Login** em vez de ir para o Santuário! | Em `app.js:1285` / `CryUiRenderer.js`, quando `characters.length === 0`, `selChar` é `null` e a resolução assíncrona dos PAKs da sala `login_c50_select` ou o preset de câmera não completou antes da renderização. |
| **Slots da Lista Lateral Direita (`8` slots)** | Mostra todos os **8 slots numerados**: os preenchidos têm **emblema colorido da classe** à esquerda, nome em destaque, classe e `Nível X` + zona atual (`Poeta`, `Ishalgen`); os vazios mostram molduras tracejadas com `"Click to create a character."`. | Em `step_8.png` mostra uma caixa vazia escura sem os 8 slots clicáveis; em `step_12.png` mostra texto simples sem o emblema circular da classe e sem os 7 slots vazios restantes. | `CryUiRenderer.js:1614–1685` itera apenas sobre `characters` existentes em vez de renderizar os 8 slots fixos (`0..7`) do `ui_select.xml` com os ícones de classe do atlas DDS. |
| **Armas Equipadas no Modelo 3D** | Em `Aion0003.jpg`, a Guerreira `Teste` segura/carrega sua espada visível equipada; em `Aion0005.jpg`, o Mago `Testando` exibe o tomo/orbe e túnica completa com cores ricas. | Em `step_12.png`, o personagem aparece de mãos vazias e sem armas nas costas. | `CryAnimationAion.cpp` tem **zero suporte a `IBoneAttachment`** — os itens de mão direita/esquerda (`visibleItems[0..1]`) de `SM_CHARACTER_LIST` não são anexados aos ossos `weapon_r` / `back_weapon_*`. |
| **Iluminação da Sala `login_c50_select`, Sombras de Pés e Reflexos no Mármore** | Piso do pedestal tem sombra de contato sob os pés, specular dourado quente nas colunas e céu azul suave com nuvens volumosas ao fundo. | Em `step_12.png`, o personagem flutua visualmente no pedestal por falta de sombra projetada/AO nos pés, e a luz ambiente fria achata os relevos dourados. | Falta de Shadow Map direcional + blob/contact shadow no pedestal e falta de lightmaps/ambient color específicos do `CH_CL_Select_LF`. |
| **2ª Senha de Segurança de Personagem (PIN Pad)** | Servidores oficiais/emuladores exigem `CM_CHARACTER_PASSKEY` (`0x0020`, `94` ocorrências na captura oficial) via teclado numérico virtual anti-keylogger antes de entrar no mundo quando ativo. | Não implementado em `AionNetAion.cpp` nem em `CryUiRenderer.js`. | Ausência dos opcodes `SM_CHARACTER_SELECT` (desafio passkey) + `CM_CHARACTER_PASSKEY`. |

---

## 4. Tela 4 — Criação e Customização de Personagem (`step_10_shot_1_step2_1280x800.png`)

1. **Tinting de Pele, Cabelo e Tintura de Equipamentos (`RESOLVIDO para Lobby/Local no PR #2` / Refinamento Restante)**:
   - **Avanço entregue no PR #2 (`b28af59` / `cf1e718`)**: `AionNetAion.cpp` agora decodifica os **76 bytes completos de `PlayerAppearance`** em `SM_CHARACTER_LIST` (`skinRGB`, `hairRGB`, `eyeRGB`, `lipRGB`, `face`, `hair`, etc.) e `dyeColor` por item equipado; `WebGPUBackend.js` e `WebGL2Backend.js` carregam `<diffuse>_mask.dds` (`t_tintmask`) aplicando tinting em GPU, além de preservar 10 slots esqueléticos fixos e reancorar `Hair_Root -> Bip01 Head`! Isso corrige os personagens pálidos/sem cabelo na Seleção de Personagem e no jogador local em jogo.
   - **Refinamento restante**: Estender o mesmo tinting para jogadores remotos (`SM_PLAYER_INFO`), adicionar especular anisotrópico Kajiya-Kay no cabelo + Half-Lambert SSS na pele e conectar a atualização em tempo real dos seletores de cor na tela de Criação.
2. **Etapa de Customização Facial e Corporal Interativa na Criação (`WriteZeros(49)` — PENDENTE)**:
   - Em [CryUiRenderer.js](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/public/js/ui/CryUiRenderer.js), o wizard vai de Raça (Passo 1) -> Classe/Gênero (Passo 2) -> Nome (Passo 3), **ainda omitindo a interface interativa dos presets de rosto, cabelo, voz, tatuagem, paletas RGB e os 36 sliders de proporção corporal/facial (`ui_create.xml`: `custom_preset`, `custom_face`, `custom_body`)**.
   - Em [AionNetAion.cpp](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/src/AionNetAion.cpp), `BuildCmCreateCharacter` ainda grava cores padrão e `w.WriteZeros(49)` até que os controles da UI alimentem a struct de 76 bytes.

---

## 5. Tela 5 — Em Jogo / Mundo Aberto (`step_16_shot_1_in_world_1280x800.png` — Sanctum)

A captura `step_16` mostra o personagem dentro de **Sanctum** a `120 FPS` no WebGPU. Após o **PR #1** (que corrigiu os sub-materiais globais `0x0747` da arquitetura `.cgf`, filtrou envelopes invisíveis `NoDraw`, removeu a sobreposição grossa/fina do terreno e ativou `DetailTexture` por `SurfaceType`) e o **PR #2** (que ativou `cullBackPipeline` em malhas opacas de face única e mipmaps RGBA em CPU para texturas do personagem), permanecem **7 itens visuais/funcionais para fechar 100%**:

1. **Colisão de Câmera Inexistente**: Uma coluna gigante de Sanctum ocupa toda a lateral esquerda da tela porque a câmera orbital não faz raycast (`RayWorldIntersection`) do pescoço do personagem até o olho da câmera para recuar o zoom diante de obstáculos (`EntityCamera.cpp`).
2. **Shimmering / Moiré no Piso de Ladrilhos de Sanctum (Texturas BCn de Mundo)**: Enquanto o `PR #2` gerou mipmaps RGBA em CPU para texturas de personagens, as texturas comprimidas BCn de arquitetura/piso em [DdsDecoder.cpp](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/engine-wasm/src/DdsDecoder.cpp) ainda carregam **apenas o Mip Level 0 (`mipLevelCount: 1`)**, exigindo upload dos mips nativos `1..N` já contidos nos `.dds` para habilitar filtro trilinear + anisotrópico 16x no cenário!
3. **Retrato do Jogador Preto (Canto Superior Esquerdo)**: O círculo do avatar ao lado das barras de HP/MP (`basic_status_dialog.xml`) está totalmente preto porque não há renderização offscreen de busto 3D nem ícone de classe/retrato atribuído ao widget `char_face`.
4. **Minimapa / Radar Transparente e Texto Sobreposto (Canto Superior Direito)**: O anel do `radar_dialog.xml` não renderiza a textura ortográfica do mapa (`Levels/<map>/radar_map.dds` rotacionada pelo yaw da câmera + marcadores de NPCs/quests), e o nome `"Sanctum"` colide com as coordenadas `"1336,1511"`.
5. **Quickbars Inferiores Totalmente Vazias**: Os 12 slots de skills (`1..=`) estão vazios porque `SM_SKILL_LIST`, `SM_INVENTORY_INFO` e `SM_CUSTOM_SETTINGS` / `CM_UI_SETTINGS` não foram implementados.
6. **NPCs Estáticos em Pose Dura (`Guard`, `Phosphor`, `Leto`)**: Os NPCs aparecem com nameplates legíveis, mas imóveis (sem `.caf` de `idle01` rodando em esqueleto próprio) e sem ícones de Quest azul/dourado sobre a cabeça (`SM_NEARBY_QUESTS`).
7. **Ausência de Sombras Projetadas no Mundo**: Nem o jogador, nem os NPCs, nem as árvores e balaustradas de Sanctum projetam sombra no chão, retirando a noção de ancoragem espacial.
