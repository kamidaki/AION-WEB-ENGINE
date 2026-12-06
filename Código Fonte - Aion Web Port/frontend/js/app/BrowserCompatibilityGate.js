// frontend/js/app/BrowserCompatibilityGate.js
// Pre-boot compatibility gate executed BEFORE heavy WASM/PAK loading (Etapa 9).
// Verifies WebAssembly, WebGL 2 (mandatory minimum), WebGPU (preferred), BigInt64Array, WebSocket,
// estimated device memory, input capabilities & multiplatform runtime; halts cleanly if unsupported.

import { detectPlatformRuntime } from '../platform/PlatformRuntimeDetector.js';

export function evaluateBrowserCompatibility(capabilities = {}, env = null) {
  const win = env?.window ?? (typeof window !== 'undefined' ? window : globalThis);
  const nav = env?.navigator ?? (typeof navigator !== 'undefined' ? navigator : {});
  const platform = env?.platform || detectPlatformRuntime({ window: win, navigator: nav, location: env?.location ?? win?.location });

  const hasWasm = Boolean(
    env?.wasmAvailable !== undefined
      ? env.wasmAvailable
      : (typeof WebAssembly === 'object' && typeof WebAssembly.instantiate === 'function' && typeof WebAssembly.Memory === 'function')
  );
  const hasWebGpu = Boolean(capabilities?.webgpuAvailable);
  const hasWebGl2 = Boolean(capabilities?.webgl2Available);
  const hasBigInt64 = Boolean(
    env?.bigInt64Available !== undefined
      ? env.bigInt64Available
      : (typeof BigInt64Array === 'function' && typeof BigUint64Array === 'function')
  );
  const hasWebSocket = Boolean(
    env?.webSocketAvailable !== undefined
      ? env.webSocketAvailable
      : (typeof (win?.WebSocket ?? globalThis.WebSocket) === 'function')
  );
  const hasFloat32 = typeof Float32Array === 'function';

  const blockers = [];
  const warnings = [];

  if (!hasWasm) {
    blockers.push({
      code: 'WASM_UNSUPPORTED',
      title: 'WebAssembly indisponível',
      detail: 'O motor CryEngine compilado para WebAssembly exige suporte completo a WebAssembly.'
    });
  }

  // WebGL 1 is strictly unsupported; minimum graphics floor is WebGL 2 (WebGPU preferred).
  if (!hasWebGpu && !hasWebGl2) {
    blockers.push({
      code: 'GRAPHICS_UNSUPPORTED',
      title: 'WebGPU / WebGL 2 indisponível',
      detail: 'WebGL 1 não é suportado. Habilite aceleração por hardware ou utilize Chrome/Edge 113+, Firefox 115+, Safari 16.4+ ou Android WebView 113+.'
    });
  } else if (!hasWebGpu && hasWebGl2) {
    warnings.push({
      code: 'WEBGPU_FALLBACK_WEBGL2',
      title: 'WebGPU indisponível — usando WebGL 2',
      detail: 'O jogo será executado em modo compatível WebGL 2 com paridade funcional.'
    });
  }

  if (!hasBigInt64 || !hasFloat32) {
    blockers.push({
      code: 'TYPED_ARRAYS_UNSUPPORTED',
      title: 'Runtime JavaScript incompatível',
      detail: 'Seu navegador não suporta BigInt64Array/Float32Array necessários para o protocolo binário do Aion Classic 5.0.'
    });
  }

  if (!hasWebSocket) {
    blockers.push({
      code: 'WEBSOCKET_UNSUPPORTED',
      title: 'WebSocket indisponível',
      detail: 'O cliente web precisa de WebSocket binário para comunicação com o emulador.'
    });
  }

  const memGb = platform.deviceMemoryGb;
  if (memGb !== null && memGb < 2) {
    warnings.push({
      code: 'LOW_DEVICE_MEMORY',
      title: `Memória reduzida detectada (${memGb} GB)`,
      detail: 'Recomenda-se ao menos 4 GB de RAM para carregamento fluido de mapas 3D.'
    });
  }

  const compatible = blockers.length === 0;
  const graphicsTier = hasWebGpu ? 'webgpu' : (hasWebGl2 ? 'webgl2' : 'unsupported');

  return {
    compatible,
    graphicsTier,
    blockers,
    warnings,
    checks: {
      wasm: hasWasm,
      webgpu: hasWebGpu,
      webgl2: hasWebGl2,
      bigInt64: hasBigInt64,
      webSocket: hasWebSocket,
      deviceMemoryGb: memGb,
      input: platform.isTouch ? 'touch+pointer' : 'keyboard+mouse'
    },
    platform
  };
}

export function renderCompatibilityBlockerScreen(report, doc = null) {
  const d = doc ?? (typeof document !== 'undefined' ? document : null);
  if (!d || !d.body) return null;

  const existing = d.getElementById('aion-compat-gate-screen');
  if (existing) existing.remove();

  const wrap = d.createElement('div');
  wrap.id = 'aion-compat-gate-screen';
  wrap.className = 'aion-compat-gate-screen';
  wrap.setAttribute('role', 'alertdialog');
  wrap.setAttribute('aria-modal', 'true');

  const card = d.createElement('div');
  card.className = 'aion-compat-gate-card';

  const heading = d.createElement('h1');
  heading.className = 'aion-compat-gate-title';
  heading.textContent = 'AION CLASSIC 5.0 — NAVEGADOR INCOMPATÍVEL';
  card.appendChild(heading);

  const sub = d.createElement('p');
  sub.className = 'aion-compat-gate-sub';
  sub.textContent = 'O carregamento do motor foi interrompido antes do download de recursos pesados porque este ambiente não atende aos requisitos mínimos:';
  card.appendChild(sub);

  const list = d.createElement('ul');
  list.className = 'aion-compat-gate-list';
  for (const b of (report?.blockers || [])) {
    const li = d.createElement('li');
    const strong = d.createElement('strong');
    strong.textContent = `${b.title}: `;
    li.appendChild(strong);
    li.appendChild(d.createTextNode(b.detail));
    list.appendChild(li);
  }
  card.appendChild(list);

  const meta = d.createElement('div');
  meta.className = 'aion-compat-gate-meta';
  const br = report?.platform?.browser;
  meta.textContent = `Ambiente detectado: ${report?.platform?.runtime || 'unknown'} | Navegador: ${br?.name || 'Unknown'} ${br?.version || ''} | Requisitos: WebAssembly + WebGL 2 (WebGPU recomendado) + WebSocket + BigInt64Array.`;
  card.appendChild(meta);

  wrap.appendChild(card);
  d.body.appendChild(wrap);
  return wrap;
}

export default evaluateBrowserCompatibility;
