# 08 — Arquitetura Multiplataforma (4 Ambientes Oficiais)

> **Especificação Técnica dos 4 Ambientes de Execução** | Garante compatibilidade simultânea sem duplicar a engine nem quebrar a paridade com o cliente Windows ou o emulador.
>
> **Referências cruzadas:** [03 — Roadmap](./03%20—%20ROADMAP_DE_DESENVOLVIMENTO.md) · [04 — Matriz de Dependências](./04%20—%20MATRIZ_DE_DEPENDENCIAS_E_RELACIONAMENTOS.md) · [05 — Regras de Engenharia](./05%20—%20REGRAS_DE_ENGENHARIA_E_CUIDADOS.md) · [12 — Pesquisa Mobile Asiático](./12%20—%20PESQUISA_VISUAL_AION_MOBILE_ASIATICO.md).

---

## 1. Gate Pré-Boot de Compatibilidade (Comum aos 4 Ambientes)

Antes de baixar `AionEngine.wasm` ou montar `Data.pak` / mapas 3D, `frontend/js/app/BrowserCompatibilityGate.js` executa uma checagem rápida (< 150 ms):

| Verificação | Requisito | Comportamento se Ausente |
|---|---|---|
| **WebAssembly + TypedArrays + BigInt64Array** | Obrigatório | Bloqueia boot com tela clara explicando atualização necessária do navegador |
| **WebGL2 (`canvas.getContext('webgl2')`)** | **Obrigatório mínimo** (WebGL1 proibido) | Bloqueia boot antes do carregamento pesado; lista motivo técnico, GPU/navegador detectado e navegadores suportados |
| **WebGPU (`navigator.gpu` + `requestAdapter()`)** | Opcional preferencial | Seleciona WebGPU quando funcional; faz fallback transparente e registrado para WebGL2 quando indisponível |
| **WebSockets + Fetch Streaming / ReadableStream** | Obrigatório | Bloqueia boot com diagnóstico de rede/ambiente |
| **Memória Estimada (`navigator.deviceMemory`) & Tela** | Aviso / perfil adaptativo | Seleciona preset gráfico inicial (`LOW`/`MEDIUM`/`HIGH`) e exibe aviso não bloqueante em dispositivos com < 4 GB RAM |
| **Tipo de Input (`pointer: coarse`, `maxTouchPoints`) & Plataforma** | Detecção automática | Ativa perfil `desktop`, `discord`, `mobile-web` ou `android-webview` e seleciona `L10N/MOB` nos ambientes mobile |

---

## 2. Matriz Comparativa dos 4 Ambientes

| Aspecto | 1. Navegador Desktop | 2. Discord Activity | 3. Navegador Mobile | 4. APK Android WebView |
|---|---|---|---|---|
| **Detecção (`PlatformRuntimeDetector.js`)** | `pointer: fine`, top-level window, não-Discord, não-WebView | Query params `frame_id` / `instance_id` / `platform` ou host `*.discordsays.com` + iframe | `pointer: coarse` ou UA mobile/tablet fora de WebView nativa | Bridge `window.AionAndroidWebView` ou UA `; wv)` / pacote Android container |
| **Renderização (RAL)** | WebGPU (primário) -> WebGL2 (fallback); resolução até 4K, CSM completo | WebGPU / WebGL2 dentro do iframe; respeita DPR e limites de memória do cliente Discord | WebGPU / WebGL2; escala de resolução adaptativa (0.75x–1.0x), shadows/partículas otimizadas | WebView Chromium com aceleração de hardware obrigatória (`android:hardwareAccelerated="true"`), WebGL2/WebGPU |
| **Rede & Políticas de Origem** | HTTP/WS direto para backend configurado | **URLs estritamente relativas** (`/api/*`, `/ws/*`) via Proxy de Origem Discord; zero popups externos; CSP `frame-ancestors` compatível | HTTP/WSS compatível com redes móveis (reconexão resiliente a troca Wi-Fi/5G) | HTTPS/WSS apontando para URL do Browser Port; cleartext permitido apenas para `localhost`/LAN de dev |
| **Áudio (`WebAudioSoundBridge`)** | Desbloqueio no 1o gesto do usuário | Desbloqueio no 1o gesto dentro do iframe + respeito ao mute do Discord | Desbloqueio no 1o toque + pausa imediata em `visibilitychange` (background) | Desbloqueio no 1o toque + pausa/retomada ligada a `onPause()` / `onResume()` da Activity Android |
| **Input & Foco** | Teclado completo (`WASD`, `1..=`, `Alt/Ctrl`, `Enter`, `F1..F12`, `TAB`), Mouse + Pointer Lock, `F11` Fullscreen | Teclado + Mouse contidos no iframe (evitar captura que quebre atalhos globais do Discord; Fullscreen delegada ao container) | Multi-touch simultâneo (joystick virtual esquerdo + arcos de skills direitos + câmera por arraste na metade superior/direita) | Multi-touch nativo + interceptação do botão Voltar do Android (fecha janela ativa -> menu -> confirmação de saída) |
| **Localização & `Data.pak`** | `L10N/BRA` ou `L10N/ENG` originais (100% intactos) | `L10N/BRA` ou `L10N/ENG` (conforme idioma do usuário) | **`L10N/MOB`** (cópia intacta de `BRA` + XMLs mobile dedicados) | **`L10N/MOB`** com cache persistente de assets |
| **HUD & Janelas** | HUD desktop 1:1 com CryEngine (`Aion0000.jpg` / `Aion0006.jpg`) | HUD desktop adaptada à largura útil do iframe Discord sem overflow | **HUD Mobile Touch-First** (referência Aion Classic Mobile asiático) + modais fullscreen touch | **HUD Mobile Touch-First** em modo imersivo full-bleed (safe-area / notch / display cutout tratados) |
| **Ciclo de Vida & Suspensão** | `blur` limpa teclas presas; sem overlay intrusivo bloqueando gameplay | Reage a resize do painel Discord e foco do iframe | Recupera contexto WebGL/WebGPU (`webglcontextlost`) e reconecta WS após troca de app | `Activity` Android trava orientação **landscape**, oculta barras do sistema (`WindowInsetsControllerCompat`) e notifica JS em `onPause`/`onResume` |

---

## 3. Estratégia de Isolamento `L10N/MOB` (Regra Absoluta de Proteção de `L10N/BRA`)

```mermaid
flowchart LR
    BRA["L10N/BRA (IMUTÁVEL — Desktop & Windows)"] -->|"Cópia Integral (Build Script)"| MOB["L10N/MOB (Dedicado Mobile/APK)"]
    XMLM["Templates XML Mobile (Documentos/ferramentas/mobile-l10n/)"] -->|"Sobrescreve APENAS ui/*.xml"| MOB
    VFS["Backend ClientVfsService.js"] -->|"Desktop/Discord"| BRA
    VFS -->|"Mobile Web / APK WebView"| MOB
```

1. **`L10N/BRA` nunca é escrito nem modificado** por scripts ou pelo servidor.
2. O script reproduzível `Documentos-Ferramentas-Utilidades/ferramentas/mobile-l10n/build_l10n_mob.mjs` cria/atualiza `<client>/L10N/MOB` copiando todos os recursos de áudio, vídeo, strings, fontes e texturas de `L10N/BRA`, e empacotando no `Data.pak` de `L10N/MOB` os XMLs mobile (`ui_mobile_layout.xml` e overrides de escala/ancoragem) sem tocar em `L10N/BRA` nem `L10N/ENG`.
3. Se `L10N/MOB` ainda não existir na instalação local do usuário, o `ClientVfsService.js` cai com segurança em `L10N/BRA` (somente leitura) mantendo o layout mobile via `MobileHudLayoutController.js` + `mobile-controls.css` e registrando aviso operacional no log.
