# 12 — Pesquisa Visual: Referência Oficial Aion Classic Mobile (Ásia) & Plano `L10N/MOB`

> **Etapas 10 e 11 — Estudo Visual Oficial Verificado** | Pesquisa realizada em `https://aionm.web.sdo.com/Web/web1/#/pc` (site oficial chinês *Aion Classic Mobile — 《永恒之塔：经典手游》*) e no guia oficial de interface do cliente mobile (`mp.weixin.qq.com/s/U1dhDjVrLHIxC9LBo5lRJQ`, vinculado diretamente pela seção de Eventos & Notícias do site oficial). Sem bloqueios, CAPTCHAs ou restrições de origem.
>
> **Referências cruzadas:** [03 — Roadmap](./03%20—%20ROADMAP_DE_DESENVOLVIMENTO.md) · [08 — Arquitetura Multiplataforma](./08%20—%20ARQUITETURA_MULTIPLATAFORMA.md).

---

## 1. Análise Ergonômica da HUD Oficial do Aion Classic Mobile

Com base nas capturas oficiais em jogo inspecionadas (`15_ui_minimap_pathing_clean`, `08b_ui_button_custom`, `09_ui_graphics_settings`, `10_ui_hp_bar_style`, `16_ui_classes`, `19_ui_profile`):

### 1.1 Distribuição Espacial da Tela Landscape (Prioridade Total à Cena 3D)
1. **Canto Superior Esquerdo (Unidade do Jogador + Quest Tracker):**
   - Retrato circular compacto com badge de nível, barra vermelha horizontal de HP (`6150/6150`), barra azul/ciano fina de MP logo abaixo e botão `>` retrátil.
   - Suporte a estilo **Minimalista** (barras limpas) e **Clássico** (moldura metálica biselada inspirada no Aion PC).
   - Abaixo da barra de HP/MP: painel translúcido compacto e retrátil de **Quest Tracker** (~20% da largura, com toque direto no objetivo).
2. **Canto Superior Direito (Menu Compacto + Minimapa Circular):**
   - Fileira horizontal superior com **6 ícones brancos minimalistas** (com seta `<` para recolher): *Shop*, *Broker*, *Adventure*, *Events*, *Bag/Inventory* e *Menu*.
   - Diretamente abaixo: **Minimapa Circular** compacto exibindo nome da zona + canal no topo, radar de terreno + seta direcional do jogador no centro, coordenadas `(x, y, z)` na borda inferior e 2 botões circulares de utilidade ao redor do aro.
3. **Quadrante Inferior Esquerdo (Movimentação + Chat + EXP):**
   - Área livre dedicada ao **Joystick Virtual Dinâmico** para o polegar esquerdo (sem poluir o campo visual).
   - Ao centro-esquerda inferior: pequeno anel de porcentagem de EXP (`26%`) e **Chat Translúcido** ultra-compacto (2 linhas visíveis com badges coloridos de canal, expandível por toque).
4. **Quadrante Inferior Direito (Ergonomia de Combate para o Polegar Direito):**
   - **Botão Principal de Ataque** circular ampliado no ponto natural de descanso do polegar.
   - **Dois arcos concêntricos curvos de botões circulares de habilidades** irradiando para esquerda e para cima ao redor do botão de ataque (arco interno com 4–5 skills principais; arco externo com 4–5 skills secundárias + alternador de página `⇄` no canto inferior direito).
   - **Botões circulares de Salto e Voo/Asas** na borda direita acima do ataque principal.
   - **Botões compactos de Trava de Alvo / Trocar Alvo / Câmera** na borda superior do leque de habilidades.
5. **Personalização e Telas Secundárias (Zero Janelas Flutuantes Minúsculas):**
   - **Editor de Layout Mobile:** permite ajustar tamanho, opacidade, visibilidade e deslocamento D-pad dos botões.
   - **Janelas de Sistema (Options/Graphics, Inventory, Profile, Skills, Map, Broker):** abrem em **modais fullscreen escuros/translúcidos** (ardósia/azul-marinho profundo com realces ciano e dourado nos CTAs principais), com abas verticais grandes à esquerda otimizadas para toque, sem janelas flutuantes empilhadas.

---

## 2. Tradução para o Aion Classic 5.0 — Browser Port (`L10N/MOB` + HUD Mobile)

| Pilares da Referência Asiática | Implementação no Browser Port (Fase 5) | Proteção ao Desktop |
|---|---|---|
| **Localização Mobile Dedicada** | Pasta `<client>/L10N/MOB` gerada pelo script reproduzível `build_l10n_mob.mjs` copiando 100% de `L10N/BRA` sem jamais alterar `L10N/BRA` (SHA-256 `34e5ec95...` verificado) e empacotando `mobile_hud_profile.xml`, `mobile_dialog_rules.xml` e `touch_rules.xml` em `ui_mobile.pak`, consumidos em runtime por `WasmVfsBridge.js` (`data-l10n-mob-loaded="true"`) | Desktop/Discord continuam usando `L10N/BRA` ou `L10N/ENG` intocados |
| **HUD Mobile Touch-First** | `MobileHudLayoutController.js` + `MobileSkillArcController.js` + `MobileDialogAdapter.js` + `mobile-aion-hud.css` + `mobile-aion-dialogs.css` ativos apenas quando `PlatformRuntimeDetector` detecta `mobile-web` ou `android-webview` (`185 FPS WebGPU`, `0` erros em `844×390`) | Zero alteração em `cry-hud.css` no viewport desktop |
| **Semi-Arco de 5 Skills + Long-Press Chains + Poção Real** | Semi-arco curvo de 5 slots reais + botão principal de ataque + long-press (~300 ms) revelando Slot Adicional (`SUB`) e Fileira Horizontal de 5 Chains logo acima do arco + Poção rápida vinculada a `protocol.inventoryItems` + Jump/Wings/Swap/Target/Interact | Mantém Quickbar 3×12 tradicional no Desktop |
| **Topo Compacto (6 Ícones + Minimapa Circular)** | Barra superior direita retrátil de 6 ícones + minimapa circular HiDPI com rótulo de zona centralizado logo abaixo (`centerX` exato) | Mantém `start_dialog` inferior direito no Desktop |
| **Diálogo NPC Cinemático (`0:10`), Drawer (`0:17`) & Touch Sheets** | `MobileDialogAdapter.js` renderiza Diálogo NPC em faixa inferior cinemática, Drawer lateral direito deslizante e adapta janelas PAK (`Inventário`, `Profile`, `Skills`, `Quests`, `Map`, `Options`) em Touch Sheets centralizadas e escaladas proporcionalmente sem corte | Mantém janelas flutuantes XML nativas no Desktop |
| **Container APK Android WebView** | Projeto `android-webview/` (Kotlin/Gradle) com `MainActivity` travada em landscape, modo imersivo full-bleed, `hardwareAccelerated="true"`, WebGL2/WebGPU WebView, bridge JS `window.AionAndroidWebView`, tratamento de `onPause`/`onResume` e botão Voltar (`IMPLEMENTADO, MAS NÃO VALIDADO` — aguarda compilação física `.apk` com Android SDK) | 100% desacoplado do servidor e do frontend Desktop |
