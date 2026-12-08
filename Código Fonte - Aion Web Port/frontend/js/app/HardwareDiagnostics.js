// frontend/js/app/HardwareDiagnostics.js
// Environment/GPU hardware validation modal and WebGPU -> WebGL 2 backend initialization with safe canvas swap.

import { BackendType } from '../ral/RAL.js';
import { WebGPUBackend } from '../ral/WebGPUBackend.js';
import { WebGL2Backend } from '../ral/WebGL2Backend.js';

export const hardwareDiagnosticsMethods = {
  async _validateEnvironmentAndHardware() {
    this._setProgress(10, 'VALIDANDO AMBIENTE E HARDWARE DO SISTEMA...');
    const diagItems = [];
    let hasWarning = false;

    const isSecure = window.isSecureContext || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (!isSecure) {
      hasWarning = true;
      diagItems.push({
        label: 'Contexto de Rede',
        status: 'HTTP Local (WebGPU requer HTTPS)',
        warn: true
      });
    } else {
      diagItems.push({
        label: 'Contexto de Rede',
        status: 'Origem Segura Ativa',
        warn: false
      });
    }

    let isSoftwareGpu = false;
    let rendererName = '';
    try {
      const probeCanvas = document.createElement('canvas');
      const gl = probeCanvas.getContext('webgl2');
      if (gl) {
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        if (dbg) {
          const unmasked = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '';
          if (/swiftshader|llvmpipe|software/i.test(unmasked)) {
            isSoftwareGpu = true;
            rendererName = 'Software Rasterizer';
          } else {
            rendererName = unmasked.substring(0, 32);
          }
        }
      }
    } catch {}

    if (isSoftwareGpu) {
      hasWarning = true;
      diagItems.push({
        label: 'GPU / Aceleração',
        status: 'Renderizador por Software (Aceleração Desativada)',
        warn: true
      });
    } else {
      diagItems.push({
        label: 'GPU / Aceleração',
        status: rendererName || 'Hardware Dedicado OK',
        warn: false
      });
    }

    if (this.capabilities.webgpuAvailable) {
      diagItems.push({ label: 'API Gráfica', status: 'WebGPU (Prioritário 120 FPS Ativo)', warn: false });
    } else if (this.capabilities.webgl2Available) {
      diagItems.push({ label: 'API Gráfica', status: 'WebGL 2.0 (Fallback de Alta Fidelidade)', warn: false });
    } else {
      hasWarning = true;
      diagItems.push({ label: 'API Gráfica', status: 'Incompatível (Requer WebGPU ou WebGL 2.0)', warn: true });
    }

    if (this.diagnosticItems) {
      this.diagnosticItems.innerHTML = '';
      for (const item of diagItems) {
        const row = document.createElement('div');
        row.className = 'diag-item';
        const lbl = document.createElement('span');
        lbl.className = 'diag-item-label';
        lbl.textContent = `${item.label}:`;
        const st = document.createElement('span');
        st.className = `diag-item-status ${item.warn ? 'diag-status-warn' : 'diag-status-ok'}`;
        st.textContent = String(item.status ?? '');
        row.appendChild(lbl);
        row.appendChild(st);
        this.diagnosticItems.appendChild(row);
      }
    }

    if (!this.capabilities.webgpuAvailable && !this.capabilities.webgl2Available) {
      if (this.diagnosticModal) this.diagnosticModal.style.display = 'flex';
      return false;
    }

    return true;
  },

  async _initBackend(type) {
    const hadPriorBackend = Boolean(this.activeBackend);
    if (this.activeBackend) {
      this.activeBackend.dispose();
      this.activeBackend = null;
    }

    const replaceCanvasSafely = () => {
      if (!this.canvas || !this.canvas.parentNode) return;
      const freshCanvas = this.canvas.cloneNode(false);
      this.canvas.parentNode.replaceChild(freshCanvas, this.canvas);
      this.canvas = freshCanvas;
      if (this.cursorManager) this.cursorManager.canvas = freshCanvas;
      if (this.scene) {
        this.scene.canvas = freshCanvas;
        this.scene._bindWasmOrbitControls?.();
      }
    };

    if (hadPriorBackend) {
      replaceCanvasSafely();
    }

    let backend = null;
    if (type === BackendType.WEBGPU && this.capabilities.webgpuAvailable) {
      try {
        backend = new WebGPUBackend(this.canvas);
        await backend.initialize();
        this.activeBackend = backend;
        this.activeBackendType = BackendType.WEBGPU;
        this.backendCapabilityReport = typeof backend.getCapabilityReport === 'function' ? backend.getCapabilityReport() : null;
        return;
      } catch (gpuErr) {
        console.warn('[Aion Web] WebGPU initialization failed, falling back to WebGL 2.0:', gpuErr);
        try { backend?.dispose?.(); } catch {}
        backend = null;
        replaceCanvasSafely();
        type = BackendType.WEBGL2;
      }
    }

    backend = new WebGL2Backend(this.canvas);
    await backend.initialize();
    this.activeBackend = backend;
    this.activeBackendType = BackendType.WEBGL2;
    this.backendCapabilityReport = typeof backend.getCapabilityReport === 'function' ? backend.getCapabilityReport() : null;
  }
};
