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
| **Localização Mobile Dedicada** | Pasta `<client>/L10N/MOB` gerada pelo script reproduzível `build_l10n_mob.mjs` copiando 100% de `L10N/BRA` (áudio, fontes, strings, texturas) sem jamais modificar `L10N/BRA`, adicionando overrides XML mobile | Desktop/Discord continuam usando `L10N/BRA` ou `L10N/ENG` intocados |
| **HUD Mobile Touch-First** | `MobileHudLayoutController.js` + `MobileControls.js` + `mobile-controls.css` ativos apenas quando `PlatformRuntimeDetector` detecta `mobile-web` ou `android-webview` | Zero alteração em `cry-hud.css` no viewport desktop |
| **Arcos Curvos de Habilidades + Ataque + Salto/Voo/Alvo** | 2 arcos concêntricos de slots circulares populados dinamicamente com as skills reais da Quickbar (com alternador de página 1/2/3), botão central de ataque básico, botão Jump, botão Fly/Glide condicionado por `HudConditionManager` e botão Target/Cycle | Mantém Quickbar 3×12 tradicional no Desktop |
| **Topo Compacto (6 Ícones + Minimapa Circular)** | Barra superior direita retrátil (`Bag`, `Profile`, `Skills`, `Quests`, `Map`, `Menu`) + minimapa circular compacto com coordenadas e botão Fly Gauge integrado | Mantém `start_dialog` inferior direito no Desktop |
| **Painéis Fullscreen Touch** | Ao abrir Inventário, Profile, Skills, Quests, Mapa ou Options no modo Mobile, `DialogWindowHost.js` aplica modo fullscreen touch com barra lateral de abas e botão voltar/fechar grande | Mantém janelas flutuantes XML nativas no Desktop |
| **Container APK Android WebView** | Projeto `android-webview/` (Kotlin/Gradle) com `MainActivity` travada em landscape, modo imersivo full-bleed, `hardwareAccelerated="true"`, WebGL2/WebGPU WebView, bridge JS `window.AionAndroidWebView`, tratamento de `onPause`/`onResume` e botão Voltar | 100% desacoplado do servidor e do frontend Desktop |
