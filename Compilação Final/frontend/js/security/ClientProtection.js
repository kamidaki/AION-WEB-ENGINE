// public/js/security/ClientProtection.js
// Client Protection & Anti-Tamper Shield for AION WEB PORT (AION WEB ENGINE)
// Prevents source inspection, right-click, devtools shortcuts, and unauthorized asset extraction.

export function installClientProtection() {
  if (typeof window === 'undefined') return;

  // 1. Disable Right-Click Context Menu
  window.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    return false;
  }, { capture: true });

  // 2. Disable DevTools and Source-Viewing Keyboard Shortcuts
  window.addEventListener('keydown', (e) => {
    // F12
    if (e.key === 'F12' || e.keyCode === 123) {
      e.preventDefault();
      e.stopPropagation();
      return false;
    }

    // Ctrl+Shift+I, Ctrl+Shift+J, Ctrl+Shift+C (DevTools / Inspect)
    if (e.ctrlKey && e.shiftKey && (e.key === 'I' || e.key === 'i' || e.key === 'J' || e.key === 'j' || e.key === 'C' || e.key === 'c')) {
      e.preventDefault();
      e.stopPropagation();
      return false;
    }

    // Ctrl+U (View Source)
    if (e.ctrlKey && (e.key === 'U' || e.key === 'u')) {
      e.preventDefault();
      e.stopPropagation();
      return false;
    }

    // Ctrl+S (Save Page)
    if (e.ctrlKey && (e.key === 'S' || e.key === 's')) {
      e.preventDefault();
      e.stopPropagation();
      return false;
    }
  }, { capture: true });

  // 3. Disable Dragging of Images / Canvas
  window.addEventListener('dragstart', (e) => {
    e.preventDefault();
    return false;
  }, { capture: true });

  // 4. Disable Selection
  document.addEventListener('selectstart', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) {
      return true;
    }
    e.preventDefault();
    return false;
  }, { capture: true });

  // 5. Cloudflare & Session Verification Headers Provider
  window.getAionSecurityHeaders = () => {
    const token = sessionStorage.getItem('aion_client_integrity_token') || 'aion_lost_academy_secure_v5';
    return {
      'X-Aion-Client-Token': token,
      'X-Requested-With': 'AionWebRuntime',
      'X-Origin-Verification': 'LostAcademyGroup'
    };
  };

  // 6. Transparent Fetch Proxy - automatically attaches integrity credentials to all client API/asset calls
  if (typeof window.fetch === 'function') {
    const originalFetch = window.fetch;
    window.fetch = function (input, init = {}) {
      const headers = new Headers(init.headers || {});
      const token = sessionStorage.getItem('aion_client_integrity_token') || 'aion_lost_academy_secure_v5';
      if (!headers.has('X-Aion-Client-Token')) {
        headers.set('X-Aion-Client-Token', token);
      }
      if (!headers.has('X-Requested-With')) {
        headers.set('X-Requested-With', 'AionWebRuntime');
      }
      if (!headers.has('X-Origin-Verification')) {
        headers.set('X-Origin-Verification', 'LostAcademyGroup');
      }
      return originalFetch.call(this, input, { ...init, headers });
    };
  }

  console.log('[Aion Security] Client protection shield active.');
}
