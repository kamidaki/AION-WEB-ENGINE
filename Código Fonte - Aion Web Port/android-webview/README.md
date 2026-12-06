# Aion Classic 5.0 — Android WebView APK Container

Container Android nativo leve (`WebView` acelerado por hardware OpenGL ES 3.0 / WebGL 2 / WebGPU) conectado diretamente ao servidor do **Aion Classic 5.0 — Browser Port**.

## Recursos Integrados
- **Modo Imersivo Landscape (`sensorLandscape`)** com suporte a *display cutout* (`SHORT_EDGES`) e tela sempre ativa (`FLAG_KEEP_SCREEN_ON`).
- **Aceleração de Hardware WebGL2/WebGPU** (`LAYER_TYPE_HARDWARE` + `android:glEsVersion="0x00030000"`).
- **Bridge Bidirecional `window.AionAndroidWebView`** consumida automaticamente por `frontend/js/platform/AndroidWebViewBridge.js` (seleciona `platform=android-webview`, carrega automaticamente `L10N/MOB` e ativa a HUD touch-first asiática).
- **Ciclo de Vida e Botão Voltar**: encaminha `onPause`, `onResume` e `onBackPressed` para `window.__aionAndroidLifecycle`, fechando janelas abertas e pausando/retomando renderização e áudio sem travar a sessão.

## Como Compilar o APK

1. Abra a pasta `android-webview/` no Android Studio (AGP 8.5+, JDK 17) ou use Gradle CLI:
   ```bash
   ./gradlew assembleDebug -PAION_WEB_URL=http://SEU_IP_LAN:3000/?platform=android-webview
   ```
2. Para produção HTTPS:
   ```bash
   ./gradlew assembleRelease -PAION_WEB_URL=https://seu-dominio.com/?platform=android-webview
   ```
3. Antes de testar, garanta que `L10N/MOB` foi gerado sem alterar `L10N/BRA`:
   ```bash
   node ../../Documentos-Ferramentas-Utilidades/ferramentas/mobile-l10n/build_l10n_mob.mjs --client "D:\GameForge\aionclassic"
   ```
