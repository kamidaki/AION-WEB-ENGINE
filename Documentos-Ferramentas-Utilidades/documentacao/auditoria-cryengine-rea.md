# Auditoria Forense CryEngine, Inspeção REA e Opcodes Classic 5.0 — AION WEB ENGINE

Versão em inglês: [English version](./auditoria-cryengine-rea.en.md)

---

## 1. Cobertura da Árvore CryEngine C++ (`Códigos bin64` -> `engine/aion_cryengine.wasm`)

A análise quantitativa entre os módulos C/C++ de referência (`744` arquivos fonte, `488.945` LOC excluindo `CryCommon`) e a compilação Emscripten (`engine/CMakeLists.txt`) registra:

| Diretório Nativo | Arquivos Totais | Arquivos no `.wasm` | % LOC Compilada | Situação Atual no Web Port |
| :--- | :---: | :---: | :---: | :--- |
| **`CryPhysics`** | `34` | `33` (`27.569` LOC) | **99,97%** | Conectada ao runtime: `PE_LIVING`, `CTriMesh`, caixas orientadas `bOriented=1`, raycast câmera e furos `CHeightfield`. |
| **`CryScriptSystem`** | `36` | `26` (`10.169` LOC) | **67,97%** | VM Lua 4.1 C + `vectorlib.c` compiladas no `.wasm`. |
| **`CryAnimation`** | `77` | `16` (`2.823` LOC) | **11,59%** | Inclui `CrySkin*` + 11 módulos `cryanimation_core_wasm` (TCB/BSpline/CryBone/Morphs), pool multi-instância, `.cal`/`.cga` e `IBoneAttachment`. |
| **`CrySystem`** | `90` | `9` (`2.179` LOC) | **4,09%** | `zlib` inflate + PAL Web próprio (`WebSystemPal.cpp`), parser XML `0x80`, stream HTML `0x81` e `ClientCatalogsAion` (`ACLG v2`). |
| **`CryFont`** | `145` | `17` (`3.132` LOC) | **3,54%** | Módulos FreeType 2 C compilados gerando atlas GPU `1024x1024` (`CryFontAion.cpp`). |
| **`CryEntitySystem`** | `13` | `1` (`98` LOC) | **1,01%** | `IDGenerator.cpp` compilado + câmera spring-arm e entidades sincronizadas via `WasmEntitySnapshot[]`. |
| **`Cry3DEngine`** | `246` | `5` (`685` LOC) | **0,31%** | Exclui 111 drivers D3D8/D3D9/OGL/PS2 legados; renderização substituída pelo RAL WebGPU/WebGL2 + loaders `CryStaticModelAion.cpp` / `TerrainH32.cpp`. |
| **`CryMovie`** | `29` | `CryMovieAion` C++ (~`490` LOC) | Sequenciador Portado | Reprodução spline Hermite/TCB, SLERP de câmera, FOV, legendas UTF-16LE e `CutScenes.xml`. |
| **`CrySoundSystem` / `CryInput`** | `24` | `CrySoundAion` / `CryInputAion` | Clean-Room WASM | Substituição direta via fila Web Audio + ADPCM no WASM e mapeamento de ações em navegador. |
| **`Game.dll` + `ScriptDLL64.dll` + `Version.dll`** | `50` | Clean-Room (`ClientCatalogsAion`, `PathAndSkillAion`, `WebCompatibilityAdapter`) | Substituídos p/ Web | Substituição orientada a XML `.pak` + protocolo Classic 5.0 sem dependência Win32/DLL. |

---

## 2. Achados Forenses via REA + Ghidra 12.1.4 em `bin64/`

A inspeção via **REA (Reverse Engineer Anything)** e **Ghidra 12.1.4** sobre os binários nativos de 64 bits de referência (mantidos em cliente externo de desenvolvimento e nunca presentes no repositório) fundamentou as implementações fiéis da engine web:
- **`Cry3DEngine.dll`:** Constante exata **`STYPE_HOLE = 0x3Fu`** validada na decodificação de furos `.h32` e lógica de recintos em `CVisAreaManager`, reproduzida em `TerrainH32.cpp` e `CryPhysicsSceneAion.cpp`.
- **`CrySystem.dll` (offset `0xed3d8`):** Decodificador stream bit-exato de diálogos HTML criptografados com cabeçalho `0x81`, portado para `XmlDecodeDialogHtmlBytes` em `engine/src/data/AionXmlHtmlStream.cpp`.
- **`ScriptDLL64.dll` (`21,7 MB`, `25.231` classes RTTI) e `Game.dll` (`31,7 MB`):** Confirmou-se que os scripts nativos atuam essencialmente na amarração entre diálogos `.xhtml`, páginas de missão e `CM_DIALOG_SELECT` (`0x00F4`), permitindo substituição completa clean-room em WASM + JS.
- **`Version.dll` (`1325a5fafcccd1e470b6b18c0cf18dfd70b310464b121ea403192ce757834da2`):** Auditoria completa documentada em [`engenharia-reversa/VERSION_DLL.md`](./engenharia-reversa/VERSION_DLL.md), adaptada em [`WebCompatibilityAdapter.js`](../../Código%20Fonte%20-%20Aion%20Web%20Port/frontend/js/net/WebCompatibilityAdapter.js).

---

## 3. Cobertura do Protocolo Aion Classic 5.0

- **LoginServer (`:2106`):** Blowfish ECB inicial + dinâmica, RSA-1024 (`ncotp = 0x57454250` `'WEBP'`), `8/11 SM_*` (`72,7%`) e `5/6 CM_*` (`83,3%`), incluindo `SM_SERVER_LIST`, `SM_PLAY_FAIL`, `CM_CHARACTER_PASSKEY` (`0x01A0`) e `CM_CHECK_NICKNAME` (`0x0143`).
- **GameServer (`:7777` / `:7778`):** Cifra Rolling-XOR de 8 bytes (`SM_KEY` + tabela Classic), decodificação e transmissão em C++ WASM cobrindo:
  - **Domínio A:** Heartbeats (`SM_TIME_CHECK`, `CM_TIME_CHECK`, `CM_CLIENT_PING_STATE`, `CM_PROTOCOL_PING_ACK`, `SM_PONG`, `SM_GAME_TIME`, `SM_UI_SETTINGS`, `SM_CUSTOM_SETTINGS`).
  - **Domínio B (Combate, Chains, Buffs, Voo/Windstream):** `17 SM_*` e `7 CM_*`.
  - **Domínios C–F (Inventário `ItemInfoBlob` até `462B`, Diálogos `0x81`, Quests, Loot, Lojas, Mapa):** `17 SM_*` e `12 CM_*`.
  - **Domínios G–H (Cutscenes, Questões, Grupo/Aliança, Legião, Amigos, Correio, Trade Broker `138B`, Abyss Siege):** `18 SM_*` e `19 CM_*`.
  - Total Game + Login implementados no WASM: **`93 SM_*`** (`85` GS + `8` LS) e **`58 CM_*`** (`53` GS + `5` LS). Pacotes fora do escopo central de gameplay (ex.: sistemas específicos de guild-hall ou instâncias auxiliares ainda não mapeadas) seguem isolados sem travar o cliente.
- **ChatServer (`:10241`):** Framing `[u16_le len][u8 op][payload]` via `/ws/aion?target=chat` cobrindo **`100%`** (`4 SM` + `6 CM`: autenticação por assinatura, troca de canais LFG/Trade/Região, mensagens e ping).
