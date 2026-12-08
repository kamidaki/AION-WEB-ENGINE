// tests/ui_login_renderer.test.js
// Phase 6: Authentic UI_Login.xml Skin Atlas Decoder, L10N Widget Layout & Offline Login Error Handling.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { CryEngineWasmClient } from '../../Código Fonte - Aion Web Port/frontend/js/wasm/CryEngineWasmClient.js';
import { CryUiRenderer } from '../../Código Fonte - Aion Web Port/frontend/js/ui/CryUiRenderer.js';
import { AionProtocolClient } from '../../Código Fonte - Aion Web Port/frontend/js/net/AionProtocolClient.js';
import server from '../../Código Fonte - Aion Web Port/backend/server.js';

const AION_CLIENT_DIR = process.env.AION_CLIENT_PATH || 'D:\\GameForge\\aionclassic';

test('Phase 6 Authentic UI_Login.xml Renderer & Auth Flow', async (t) => {
  await t.test('1. Decodes preload skin presets, loads L10N UI DDS textures, and lays out UI_Login.xml in Portuguese', async () => {
    if (!fs.existsSync(AION_CLIENT_DIR)) return;

    const prevPath = process.env.AION_CLIENT_PATH;
    process.env.AION_CLIENT_PATH = AION_CLIENT_DIR;
    const reqHandler = server.listeners('request')[0];
    const testServer = http.createServer(reqHandler);
    await new Promise((resolve) => testServer.listen(0, '127.0.0.1', resolve));
    const port = testServer.address().port;
    const origFetch = globalThis.fetch;
    globalThis.fetch = (u, opts) => origFetch(typeof u === 'string' && u.startsWith('/') ? `http://127.0.0.1:${port}${u}` : u, opts);
    try {
      const client = new CryEngineWasmClient();
      const boot = await client.discoverAndMountClientPaks(() => {}, { language: 'bra' });
      assert.ok(boot.uiScreens?.login?.tree, 'UI_Login.xml tree must be decoded');

      const ui = new CryUiRenderer({ wasmClient: client });
      const catalog = await ui.loadSkinCatalog();
      assert.ok(catalog.skinCount > 50, `Expected >50 preload skins, got ${catalog.skinCount}`);
      assert.ok(catalog.presetCount > 10, `Expected >10 presets, got ${catalog.presetCount}`);
      assert.ok(ui.skins.has('lobby_aion_banner'));
      assert.ok(ui.skins.has('lobby_login_frame_lower'));
      assert.ok(ui.presets.has('lobby_button_login'));

      const prep = await ui.prepareUiAssets(boot.uiScreens.login.tree);
      assert.ok(prep.texturesLoaded >= 4, `Expected >=4 DDS UI atlases loaded, got ${prep.texturesLoaded}`);
      assert.ok(ui.textureCanvases.get('textures/ui/v4_l10n.dds')?.width === 1024);
      assert.ok(ui.textureCanvases.get('textures/ui/v4_lobby_basic.dds')?.width === 1024);

      const layout = ui.resolveScreenLayout(boot.uiScreens.login.tree, 1280, 720);
      const accountBox = layout.find((w) => w.name === 'account');
      const passwordBox = layout.find((w) => w.name === 'password');
      const okBtn = layout.find((w) => w.name === 'ok');
      const regBtn = layout.find((w) => w.name === 'login_new');
      const pwdBtn = layout.find((w) => w.name === 'login_password');
      const optionBtn = layout.find((w) => w.name === 'lobby_option');
      const creditBtn = layout.find((w) => w.name === 'lobby_credit');
      const quitBtn = layout.find((w) => w.name === 'login_exit');

      assert.equal(accountBox?.kind, 'editbox');
      assert.equal(passwordBox?.kind, 'editbox');
      assert.ok(passwordBox?.flags.includes('password'));
      assert.equal(okBtn?.text, 'OK');
      // UI_Login.xml visibility is governed exclusively by XML flag="not_visible" (no hardcoded widget strip)
      for (const optWidget of [regBtn, pwdBtn, optionBtn, creditBtn, quitBtn]) {
        if (optWidget) {
          assert.ok(!optWidget.flags.includes('not_visible'), `${optWidget.name} must not have not_visible`);
        }
      }
      assert.ok(optionBtn && quitBtn, 'Visible buttons declared in UI_Login.xml must be laid out');
      assert.ok(okBtn.x > 0 && okBtn.x < 1280 && okBtn.y > 0 && okBtn.y < 720);
      assert.equal(
        ui.tr('STR_LOGIN_ERROR_CONNECTION_FAIL'),
        boot.activeLanguage === 'bra'
          ? 'Não é possível conectar-se ao servidor de login.'
          : 'Cannot connect to the login server.'
      );
    } finally {
      globalThis.fetch = origFetch;
      await new Promise((resolve) => testServer.close(resolve));
      if (prevPath === undefined) delete process.env.AION_CLIENT_PATH;
      else process.env.AION_CLIENT_PATH = prevPath;
    }
  });

  await t.test('2. Handles offline LoginServer error gracefully via CryEngine Modal without uncaught rejection', async () => {
    const mockWasm = {
      initialized: true,
      clientConfig: {
        serverAddr: { host: '127.0.0.1', port: 29999 },
        network: { loginHost: '127.0.0.1', loginPort: 29999 }
      },
      init: async () => {},
      resetNetSystem: () => {},
      lookupString: (k) => k === 'STR_LOGIN_ERROR_CONNECTION_FAIL'
        ? 'Não é possível conectar-se ao servidor de login.'
        : (k === 'STR_LOBBY_LOGIN__TITLE' ? 'Conectar' : k)
    };
    const proto = new AionProtocolClient(mockWasm, { wsBaseUrl: 'ws://127.0.0.1:3000/ws/aion' });

    // Simulate WebSocket handshake opening to proxy followed by TCP ECONNREFUSED control frame
    const OrigWS = globalThis.WebSocket;
    let fakeWs = null;
    globalThis.WebSocket = class FakeWS {
      constructor() {
        this.readyState = 1;
        fakeWs = this;
        setTimeout(() => {
          this.onopen?.();
          setTimeout(() => {
            this.onmessage?.({ data: JSON.stringify({ type: 'PROXY_ERROR', code: 'ECONNREFUSED', message: 'Connection refused' }) });
            this.onclose?.();
          }, 5);
        }, 5);
      }
      send() {}
      close() { this.readyState = 3; }
    };

    const shownBoxes = [];
    const ui = new CryUiRenderer({ wasmClient: mockWasm, protocolClient: proto });
    ui.showMessageBox = (opts) => { shownBoxes.push(opts); return null; };
    ui._loginDialogEls = { accountInput: { value: 'testplayer' }, passwordInput: { value: 'secret' } };

    try {
      await ui._submitLoginCredentials();
      await new Promise((r) => setTimeout(r, 40));
      assert.ok(fakeWs, 'WebSocket connection attempt must be initiated');
      assert.equal(shownBoxes.length, 1);
      assert.equal(shownBoxes[0].title, 'Conectar');
      assert.equal(shownBoxes[0].message, 'Não é possível conectar-se ao servidor de login.');
      assert.equal(proto.phase, 'DISCONNECTED');
    } finally {
      if (OrigWS === undefined) delete globalThis.WebSocket;
      else globalThis.WebSocket = OrigWS;
    }
  });
});
