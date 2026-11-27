# Auditoria Forense, Diagnóstico Arquitetural e Plano Diretor 100% Web — AION CLASSIC BROWSER PORT

> [!IMPORTANT]
> **DIRETRIZES ARQUITETURAIS PERMANENTES E ESCOPO DO PROJETO**
> - **Regra Absoluta:** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`
> - **Escopo do BYOC (*Bring Your Own Client*):** O uso de BYOC aplica-se **apenas durante o desenvolvimento** (garantindo zero arquivos proprietários no repositório Git).
> - **As 4 Macro-Fases Oficiais até Produção:**
>   1. `1 - Fazer a portabilidade web funcionar 100%`
>   2. `2 - Modificar para que só o HOST precise do CLIENT`
>   3. `3 - Garantir que o jogador final só precisará acessar a URL para jogar.`
>   4. `4 - Garantir que o web port esteja funcionando normalmente como mmorpg, igual era no cryengine windows, só que 100% no navegador`
> - **Operação Final:** Todos os jogadores abrirão apenas a URL no navegador para jogar o Aion portado 100% para web, e o **Host Web Port** realizará todo o gerenciamento isolado de sessões de jogo, fila, segurança e entrega sob demanda de dados para cada navegador remoto.

> **Fontes Primárias Cruzadas nesta Auditoria (`DOC/`)**
> 1. **Código-fonte atual do Web Port (atualizado até `cf1e718` — PR #1 e PR #2)**: `engine-wasm/` (C/C++ compilado via Emscripten para `public/wasm/aion_cryengine.wasm`, `1.641.431` bytes), `public/` (Runtime ES6 + RAL WebGPU/WebGL2 + UI XML + Rede), `server/` (Host Web Port: Gerenciador de Sessões + VFS HTTP Range 206 + Proxy Binário `/ws/aion`), e `launcher/` (Orquestrador Desktop em Rust `eframe/egui`).
> 2. **Árvore de código-fonte reconstruído da CryEngine 1 / Aion (`Códigos bin64`)**: `D:\AION CLASSIC 5.0 - EMULADOR\Ferramentas e Documentos\Códigos bin64` (`12` módulos, `744` arquivos `.c`/`.cpp`/`.asm`, `488.945` linhas de código excluindo `CryCommon`).
> 3. **Cliente Windows 64-bit Nativo Real (`bin64`) auditado via REA + Ghidra 12.1.4**: `D:\GameForge\aionclassic\bin64` (`Aion.bin`, `Game.dll`, `ScriptDLL64.dll`, `Cry3DEngine.dll`, `XRenderD3D9.dll`, `CryAnimation.dll`, `CryPhysics.dll`, `CryMovie.dll`, etc.) + capturas reais do cliente nativo (`D:\GameForge\aionclassic\Screenshot\Aion0000.jpg` a `Aion0007.jpg`).
> 4. **Catálogo Oficial de Opcodes do Aion Classic 5.0**: `D:\AION CLASSIC 5.0 - EMULADOR\Ferramentas e Documentos\Opcodes Oficiais - Classic 5.0` (`322` pacotes `SM_*` e `211` pacotes `CM_*` do GameServer, além de LoginServer e ChatServer).

---

## Nota sobre as Capturas de Tela Nativas vs. Web Port

A auditoria inspecionou diretamente as **8 capturas reais geradas pelo executável nativo `Aion.bin`** em `D:\GameForge\aionclassic\Screenshot\Aion0000.jpg`–`Aion0007.jpg` (contendo os servidores `Classic Remake: Brasil`, `Battle Royale: Brasil` e `Versão Oficial: Brasil`, Login, Seleção de Servidor, modal de indisponibilidade e Seleção de Personagem 3D no Santuário) e cruzou-as contra as capturas E2E do Web Port e contra os avanços entregues nos commits recentes (`PR #1` `7d15a24` e `PR #2` `b28af59` / `cf1e718`). Toda a análise comparativa está detalhada no Volume [04_DIAGNOSTICO_VISUAL_E_COMPARATIVO_NATIVO_VS_WEB.md](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/DOC/04_DIAGNOSTICO_VISUAL_E_COMPARATIVO_NATIVO_VS_WEB.md).

---

## Índice Mestre da Documentação (`DOC/`)

| Volume | Arquivo | Conteúdo Técnico Detalhado |
| :--- | :--- | :--- |
| **00** | [README.md](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/DOC/README.md) | Índice mestre, diretrizes das 4 fases URL-only, sumário executivo pós-PR #1/#2, scorecard quantitativo por subsistema e top 10 prioridades restantes. |
| **01** | [01_ESTADO_ATUAL_E_ARQUITETURA_REAL.md](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/DOC/01_ESTADO_ATUAL_E_ARQUITETURA_REAL.md) | Mapeamento ponta a ponta do estado atual (`engine-wasm`, `public/js`, `server`, `launcher`), modelo Host-Client -> Jogador via URL, VFS Range 206, memória WASM/VRAM e cenas. |
| **02** | [02_AUDITORIA_FORENSE_REA_E_BINARIOS_NATIVOS.md](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/DOC/02_AUDITORIA_FORENSE_REA_E_BINARIOS_NATIVOS.md) | Auditoria forense via **REA + Ghidra 12.1.4** dos 15 binários PE64 nativos (`bin64/`) vs. `aion_cryengine.wasm` (`1.641.431` B), hashes SHA-256, `evidence_id`s, imports/exports e classes RTTI (`25.231` classes em `ScriptDLL64.dll`). |
| **03** | [03_AUDITORIA_CODIGO_RECOMPILADO_CRYENGINE_WASM.md](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/DOC/03_AUDITORIA_CODIGO_RECOMPILADO_CRYENGINE_WASM.md) | Auditoria módulo a módulo de `Códigos bin64` vs. `engine-wasm/CMakeLists.txt`: o que foi compilado, os avanços de `PR #1`/`PR #2` em CGF/Animação, o que está compilado mas desconectado (`CryPhysics` `PE_LIVING`/`CTriMesh`) e o que falta incluir. |
| **04** | [04_DIAGNOSTICO_VISUAL_E_COMPARATIVO_NATIVO_VS_WEB.md](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/DOC/04_DIAGNOSTICO_VISUAL_E_COMPARATIVO_NATIVO_VS_WEB.md) | Diagnóstico visual tela por tela (Windows Nativo `Aion0000`–`Aion0007` vs. Web Port), registrando o que `PR #1` e `PR #2` já resolveram e as causas-raiz restantes. |
| **05** | [05_AUDITORIA_PROTOCOLO_REDE_E_OPCODES_5_0.md](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/DOC/05_AUDITORIA_PROTOCOLO_REDE_E_OPCODES_5_0.md) | Auditoria da camada de rede (`AionNetAion.cpp`, `AionProtocolClient.js`, `AionWsTcpProxy.js`), `PlayerAppearance` 76B já decodificada em `SM_CHARACTER_LIST`, gargalo `RebuildWorldEntitiesJson` e matriz completa dos opcodes Classic 5.0. |
| **06** | [06_AUDITORIA_RENDERIZACAO_WEBGPU_SHADERS_E_PERFORMANCE.md](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/DOC/06_AUDITORIA_RENDERIZACAO_WEBGPU_SHADERS_E_PERFORMANCE.md) | Diagnóstico de `WebGPUBackend.js`, `WebGL2Backend.js`, `ShaderVariantManager.js`, `DdsDecoder.cpp`, `TerrainH32.cpp` e `WorldStreamingManager.js` (tinting `_mask.dds`, `cullBackPipeline` e `uTerrainDetail` implementados vs. mipmaps BCn globais, sombras CSM, VisAreas e LRU de VRAM). |
| **07** | [07_AUDITORIA_GAMEPLAY_UI_XML_E_SCRIPTDLL64.md](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/DOC/07_AUDITORIA_GAMEPLAY_UI_XML_E_SCRIPTDLL64.md) | Arquitetura clean-room para substituir `Game.dll` (`31,7 MB`) e `ScriptDLL64.dll` (`21,7 MB`) na Web: combate, skills/chains, inventário/cubo, diálogos XHTML de quests, mapa/radar `.dds`, voo/glide, áudio dinâmico e UI XML completa. |
| **08** | [08_PLANO_DIRETOR_ETAPAS_E_METODOS_100_WEB.md](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/DOC/08_PLANO_DIRETOR_ETAPAS_E_METODOS_100_WEB.md) | Plano Diretor executável alinhado às **4 Macro-Fases Oficiais (URL-Only MMORPG)** e dividido em **8 Etapas de Engenharia** com critérios objetivos de aceite até 100% jogável no navegador. |

---

## Sumário Executivo: Qual é o Estado Real Hoje (Pós-PR #1 e PR #2)?

O **AION CLASSIC - BROWSER PORT** executa uma engine genuína diretamente no navegador via **WebAssembly (`aion_cryengine.wasm`, `1.641.431` B) + WebGPU/WebGL2**, alimentada sob demanda por fatias HTTP `Range 206` dos arquivos `.pak` hospedados no **Host Web Port** (com **BYOC restrito apenas ao desenvolvimento**) e conectada ao LoginServer (`:2106`) e GameServer (`:7777`) via proxy binário transparente (`/ws/aion`) com criptografia RSA-1024 + Blowfish ECB + cifra XOR rolling em C++/WASM.

Os commits recentes (**PR #1 `7d15a24`** e **PR #2 `b28af59` / `cf1e718`**) elevaram substancialmente a fidelidade visual de personagens, arquitetura e terreno:
- **Resolvido no PR #1 (`7d15a24`)**: Resolução global achatada de sub-materiais folha em `MTL_MULTI` (`0x0747`) para malhas `.cgf` (acabando com o colapso de prédios inteiros no sub-material `0`), filtragem de proxies invisíveis `NoDraw`, remoção da malha global redundante sobre chunks ativos do terreno `.h32` e amostragem de `DetailTexture` por `SurfaceType` (`leveldata.xml` -> `uTerrainDetail`).
- **Resolvido no PR #2 (`b28af59` / `cf1e718`)**: Decodificação integral dos **76 bytes de `PlayerAppearance`** em `SM_CHARACTER_LIST` + `dyeColor` por item equipado, tinting em GPU via `<diffuse>_mask.dds` (`skinRGB`, `hairRGB`, `dyeColor` em WGSL/GLSL), expansão do `CryAnimationRuntime` para **10 slots esqueléticos fixos** (`BODY` a `WING` preservando cabelo sem elmo), rebasing automático `RemapSlotLinksToSkeleton` (`Hair_Root -> Bip01 Head`), resolução de clipes `.caf` Asmodian/Elyos com `_cafResolveCache` + `prewarm()`, `cullBackPipeline` respeitando `twoSided` (`0x0747`) e geração de mipmaps RGBA em CPU para texturas de personagens.

Com esses avanços, o projeto atinge **~28% da experiência completa de MMORPG**. A travessia base, o terreno detalhado, a arquitetura multi-material e a aparência cromática/esquelética do jogador local já operam em alta performance; os próximos passos concentram-se em **animação multi-entidade + GPU skinning**, **física `PE_LIVING`/`CTriMesh`**, **mipmaps BCn nativos para o mundo**, **opcodes de combate/quests/inventário Classic 5.0** e **consolidação da experiência URL-Only (Fases 2, 3 e 4)** onde o jogador final acessa unicamente o endereço web.

### Scorecard Quantitativo Atualizado de Maturidade por Subsistema

| Subsistema | Código Fonte CryEngine Compilado (`Códigos bin64`) | Maturidade Funcional Web | Diagnóstico Sintético Atualizado (Pós-PR #1 e PR #2) |
| :--- | :---: | :---: | :--- |
| **Host Web Port, Sessões & VFS** (`server/`, `WebSystemPal.cpp`) | `9 / 90` arq (`4,1%` LOC — `zlib`) + PAL Web próprio | **92%** | Montagem CD-only HTTP 206, decifração XOR 32B NCSOFT, extração de `SurfaceTypes` de `leveldata.xml`, Binary XML `0x80`, OPFS/IndexedDB, sessões isoladas, fila, GeoIP e Launcher Rust prontos. Falta apenas travar modo Host-Only VFS para produção URL-only (Fases 2–3). |
| **Criptografia & Transporte TCP/WS** (`AionNetAion.cpp`, `AionWsTcpProxy.js`) | Clean-room C++ no WASM (`1.620+` LOC) | **86%** | Handshake RSA-1024 + Blowfish + cifra XOR Classic 5.0 100% funcional em `:2106` e `:7777` + `PlayerAppearance` 76B em `SM_CHARACTER_LIST`. Falta proxy `ChatServer` e eliminar `RebuildWorldEntitiesJson`. |
| **Física & Colisão 3D** (`CryPhysics.dll` -> `libcryphysics_wasm.a`) | **`33 / 34` arq (`99,97%` LOC)** | **25%** | Quase 100% da `CryPhysics` já está compilada no `.wasm`, mas `CryPhysicsSceneAion.cpp` ainda não chama `TimeStep(dt)`, não instancia `PE_LIVING` e os nós `NoDraw`/colisão ainda não alimentam `GEOM_TRIMESH`. |
| **Geometria Estática & Terreno** (`Cry3DEngine` + `TerrainH32` + `WorldStreamingManager`) | `5 / 246` arq (`0,31%` LOC) + loaders próprios | **58%** *(era 48%)* | **Avanço PR #1**: sub-materiais folha globais `0x0747`, descarte `NoDraw`, fim da sobreposição grossa/fina no `.h32` e `DetailTexture` por `SurfaceType`. Faltam furos de cavernas no `.h32`, `VisAreas` indoor, decals, água/oceano e despejo LRU em `geomCache`. |
| **Renderizador GPU, Shaders & DDS** (`WebGPUBackend`, `WebGL2Backend`, `DdsDecoder`) | `0%` (`XRenderD3D9` substituído por RAL Web) | **56%** *(era 42%)* | **Avanço PR #2**: tinting GPU `<diffuse>_mask.dds` (`skinRGB`/`hairRGB`/`dyeColor`), `cullBackPipeline` (`twoSided`) e mipmaps RGBA em CPU para personagens. Faltam mipmaps BCn nativos `1..N` para texturas de mundo (Sanctum), `BC5`/Cubemaps, sombras CSM e HDR Bloom. |
| **Animação Esquelética, Rígida & Morphs** (`CryAnimation.dll`) | `5 / 77` arq (`4,72%` LOC — `CrySkin*`) | **35%** *(era 20%)* | **Avanço PR #2**: `10` slots fixos preservando cabelo, rebasing `Hair_Root -> Bip01 Head`, arquétipos `.caf` Asmodian/Elyos + `_cafResolveCache` + `prewarm()`. **Pendente crítico**: `g_anim` segue singleton (NPCs/outros players sem esqueleto próprio), sem `BoneAttachment` (armas), sem TCB/BSpline/`.cal`/`.cga`. |
| **Câmera, Entidades & Cutscenes** (`CryEntitySystem`, `CryMovie`) | `1 / 42` arq combinados (`0,4%` LOC) | **18%** | Câmera orbital ainda atravessa pilares (falta spring-arm `RayWorldIntersection`); `0%` do `CryMovie` compilado (apenas vídeos `.bik -> .mp4` de skills/cutscenes pré-gravadas). |
| **Protocolo de Jogo Classic 5.0** (`SM_*` / `CM_*` GameServer) | `35 / 322` `SM_*` (`10,8%`) / `13 / 211` `CM_*` (`6,2%`) | **16%** *(era 14%)* | Login, lobby (agora com `PlayerAppearance` 76B completa em `SM_CHARACTER_LIST`), spawn, movimento básico, stats, target e chat ativos. Faltam combate, skills, castbar, buffs, inventário, loot, NPC dialog, quests, grupo, legião, broker e voo/glide. |
| **UI XML Nativa & Janelas In-Game** (`AionXmlAion.cpp`, `CryUiRenderer.js`) | Parser `0x80` completo + `2.691+` LOC JS | **30%** *(era 28%)* | Decodifica XML `0x80` e skins 9-slice, mas Server Select ainda usa lista simples, `CM_CREATE_CHARACTER` ainda envia sliders corporais zerados (`WriteZeros(49)`), radar não desenha `radar_map.dds` e faltam janelas `I`, `P`, `K`, `J`, `M`. |
| **Sistemas de Gameplay & Quests** (`Game.dll` + `ScriptDLL64.dll`) | `0 / 40` arq (`0%` LOC) / `ScriptDLL64` sem fonte | **8%** | Exige implementação clean-room orientada aos catálogos XML dos `.pak` (`skills/`, `items/`, `quest/`, `HTMLPages/*.xhtml`, `fly_path.xml`) + máquina de estados Classic 5.0. |

---

## Os 10 Bloqueadores Prioritários Restantes até 100% Jogável via URL

```mermaid
flowchart TD
    B1["1. Singleton Global g_anim em CryAnimationAion.cpp<br/>Converter para Pool Multi-Entidade + GPU Skinning + BoneAttachment (armas/asas)"]
    B2["2. CryPhysics 99,97% Compilada mas Desconectada<br/>Ativar PE_LIVING, TimeStep(dt) e malhas GEOM_TRIMESH de colisão"]
    B3["3. Mipmaps BCn Nativos para o Mundo + Sombras CSM & Bloom<br/>Extrair mips 1..N em DdsDecoder.cpp (eliminar Moiré em Sanctum) + CSM 2 cascatas"]
    B4["4. Tinting Remoto SM_PLAYER_INFO & Sliders 76B na Criação<br/>Aplicar aparência em players remotos e gravar sliders reais em CM_CREATE_CHARACTER"]
    B5["5. Cobertura de Opcodes Classic 5.0 (Combate, Inventário, Quests, Voo)<br/>Expandir além dos 10,8% SM / 6,2% CM atuais"]
    B6["6. Gargalo RebuildWorldEntitiesJson por Pacote<br/>Trocar re-serialização JSON por Struct Array binário zero-copy no heap WASM"]
    B7["7. Câmera sem Spring-Arm Collision & Terreno sem Cave Holes<br/>Evitar câmera dentro de colunas e abrir entradas subterrâneas no .h32"]
    B8["8. VisAreas Indoor & Evicção LRU em geomCache<br/>Portais de interiores e teto estrito de VRAM ao caminhar entre zonas"]
    B9["9. UI XML Completa (Cards de Servidor, Radar .dds, Janelas I/P/K/J/M)<br/>Substituição clean-room XHTML de diálogos/quests da ScriptDLL64"]
    B10["10. Fechamento URL-Only (Fases 2, 3 e 4) + CryMovie & ChatServer<br/>Cliente exclusivo no Host, zero setup no navegador do jogador e cutscenes in-engine"]

    B1 --> B4
    B2 --> B7
    B3 --> B8
    B5 --> B9
    B6 --> B5
    B9 --> B10
```

---

## Como Utilizar Esta Documentação para Continuar o Desenvolvimento

1. **Para entender a arquitetura atual e o modelo Host-Client -> URL-Only**: leia [01_ESTADO_ATUAL_E_ARQUITETURA_REAL.md](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/DOC/01_ESTADO_ATUAL_E_ARQUITETURA_REAL.md).
2. **Para consultar evidências binárias das DLLs nativas (`bin64`) e do `.wasm`**: leia [02_AUDITORIA_FORENSE_REA_E_BINARIOS_NATIVOS.md](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/DOC/02_AUDITORIA_FORENSE_REA_E_BINARIOS_NATIVOS.md).
3. **Para saber quais arquivos C++ de `Códigos bin64` incluir na recompilação Emscripten**: leia [03_AUDITORIA_CODIGO_RECOMPILADO_CRYENGINE_WASM.md](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/DOC/03_AUDITORIA_CODIGO_RECOMPILADO_CRYENGINE_WASM.md).
4. **Para verificar o comparativo visual Nativo vs. Web (incluindo o que PR #1 e PR #2 já corrigiram)**: leia [04_DIAGNOSTICO_VISUAL_E_COMPARATIVO_NATIVO_VS_WEB.md](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/DOC/04_DIAGNOSTICO_VISUAL_E_COMPARATIVO_NATIVO_VS_WEB.md) e [06_AUDITORIA_RENDERIZACAO_WEBGPU_SHADERS_E_PERFORMANCE.md](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/DOC/06_AUDITORIA_RENDERIZACAO_WEBGPU_SHADERS_E_PERFORMANCE.md).
5. **Para implementar todos os pacotes de rede, combate, inventário, quests e UI XML**: leia [05_AUDITORIA_PROTOCOLO_REDE_E_OPCODES_5_0.md](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/DOC/05_AUDITORIA_PROTOCOLO_REDE_E_OPCODES_5_0.md) e [07_AUDITORIA_GAMEPLAY_UI_XML_E_SCRIPTDLL64.md](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/DOC/07_AUDITORIA_GAMEPLAY_UI_XML_E_SCRIPTDLL64.md).
6. **Para seguir o cronograma técnico passo a passo das 4 Macro-Fases e 8 Etapas até 100% jogável na URL**: execute na ordem o [08_PLANO_DIRETOR_ETAPAS_E_METODOS_100_WEB.md](file:///d:/AION%20CLASSIC%20-%20BROWSER%20PORT/DOC/08_PLANO_DIRETOR_ETAPAS_E_METODOS_100_WEB.md).
