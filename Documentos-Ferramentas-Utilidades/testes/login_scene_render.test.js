// tests/login_scene_render.test.js
// Phase 5: Authentic Levels/login Scene Rendering Verification (Dynamic VFS Locator,
// Camera_Login_07 Frustum Projection, SkyBox/SkyDome, 6 Layered Login Billboards & BGM).

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { CryEngineWasmClient } from '../../Código Fonte - Aion Web Port/frontend/js/wasm/CryEngineWasmClient.js';
import { AionScene } from '../../Código Fonte - Aion Web Port/frontend/js/scene/AionScene.js';
import server from '../../Código Fonte - Aion Web Port/backend/server.js';

const AION_CLIENT_DIR = process.env.AION_CLIENT_PATH || 'D:\\GameForge\\aionclassic';

function projectPoint(vp, p) {
  const x = p[0], y = p[1], z = p[2];
  const cx = vp[0] * x + vp[4] * y + vp[8] * z + vp[12];
  const cy = vp[1] * x + vp[5] * y + vp[9] * z + vp[13];
  const cz = vp[2] * x + vp[6] * y + vp[10] * z + vp[14];
  const cw = vp[3] * x + vp[7] * y + vp[11] * z + vp[15];
  return [cx / cw, cy / cw, cz / cw, cw];
}

test('Phase 5 Real Login Scene Rendering Pipeline', async (t) => {
  await t.test('1. /api/vfs/locate dynamically maps virtual asset paths to client PAK archives', async () => {
    if (!fs.existsSync(AION_CLIENT_DIR)) return;

    const prevPath = process.env.AION_CLIENT_PATH;
    process.env.AION_CLIENT_PATH = AION_CLIENT_DIR;
    const reqHandler = server.listeners('request')[0];
    const testServer = http.createServer(reqHandler);
    await new Promise((resolve) => testServer.listen(0, '127.0.0.1', resolve));
    const port = testServer.address().port;
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/vfs/locate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paths: [
            'levels/common/testbox/custom/loginstart/login_vc5.0_billboard_01a.cgf',
            'objects/system/skydome/gab1_01_cloudmask_01.dds',
            'sounds/music/login_bgm-main.ogg'
          ]
        })
      });
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.ok, true);
      assert.ok(data.matches['levels/common/testbox/custom/loginstart/login_vc5.0_billboard_01a.cgf']?.key);
      assert.ok(data.matches['objects/system/skydome/gab1_01_cloudmask_01.dds']?.key);
      assert.ok(data.matches['sounds/music/login_bgm-main.ogg']?.key);
    } finally {
      await new Promise((resolve) => testServer.close(resolve));
      if (prevPath === undefined) delete process.env.AION_CLIENT_PATH;
      else process.env.AION_CLIENT_PATH = prevPath;
    }
  });

  await t.test('2. loadLevelSceneAssets("login") loads Camera_Login_07, SkyBox, SkyDome, 6 Billboards & projects dead-center', async () => {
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
      await client.discoverAndMountClientPaks(() => {}, { language: 'bra' });
      const loginScene = await client.loadLevelSceneAssets('login');

      assert.ok(client.bytesFetchedOverNetwork < 12_000_000, `Expected <12MB scene stream, got ${client.bytesFetchedOverNetwork}`);
      assert.equal(loginScene.cameraPreset?.name, 'Camera_Login_07');
      assert.equal(loginScene.skyboxFaces?.length, 5);
      assert.equal(loginScene.skyboxFaces[0].texture?.clamp, true);
      assert.ok(loginScene.skydome?.mesh?.vertexCount > 500);
      assert.equal(loginScene.skydome?.materialBundle?.diffuse?.bcFormat, 4);
      assert.ok(loginScene.worldProps?.length >= 6, `Expected >=6 billboard props, got ${loginScene.worldProps?.length}`);
      assert.ok(/login_bgm/i.test(loginScene.audioCatalog?.musicTrack || ''));

      // Verify AionScene projects primary Login_07 billboard into active NDC center
      const mockCanvas = {
        width: 1280,
        height: 720,
        clientWidth: 1280,
        clientHeight: 720,
        addEventListener: () => {},
        focus: () => {},
        style: {},
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 })
      };
      const uploadedMeshes = [];
      const mockBackend = {
        disposed: false,
        resize: () => {},
        createBuffer: (_type, data) => ({ byteLength: data.byteLength }),
        createRawTexture: (d) => ({ width: d.width, height: d.height, clamp: Boolean(d.clamp) }),
        beginFrame: () => {},
        drawIndexed: (mesh, _m, _vp, lighting) => uploadedMeshes.push({ mesh, lighting }),
        endFrame: () => {}
      };
      const prevRaf = globalThis.requestAnimationFrame;
      globalThis.requestAnimationFrame = () => 0;
      const origWindow = globalThis.window;
      const origDoc = globalThis.document;
      globalThis.window = {
        addEventListener: () => {},
        dispatchEvent: () => {},
        innerWidth: 1280,
        innerHeight: 720,
        devicePixelRatio: 1
      };
      globalThis.document = {
        hidden: false,
        hasFocus: () => true,
        addEventListener: () => {},
        pointerLockElement: null
      };
      try {
        const scene = new AionScene(mockCanvas, mockBackend, {}, {
          engineMode: 'WASM_CRYENGINE',
          wasmClient: client
        });
        scene.setWasmSceneData(loginScene);
        assert.equal(scene.wasmSkyboxItems.length, 5);
        assert.equal(scene.wasmSkydomeItems.length, 1);
        assert.equal(scene.wasmSceneItems.length, loginScene.worldProps.length);

        scene._updateCameraMatrices(1280, 720);
        const bb01a = loginScene.worldProps.find((p) => p.label.includes('billboard_01a'));
        assert.ok(bb01a);
        const targetPt = [bb01a.modelMatrix[12], loginScene.cameraPreset.pos[1], bb01a.modelMatrix[14]];
        const [ndcX, ndcY, ndcZ, cw] = projectPoint(scene.viewProjMatrix, targetPt);
        assert.ok(cw > 0, 'Billboard 01a must lie in front of Camera_Login_07');
        assert.ok(Math.abs(ndcX) < 0.15, `Expected Billboard 01a horizontally centered, got ndcX=${ndcX}`);
        assert.ok(Math.abs(ndcY) < 0.15, `Expected Billboard 01a vertically centered, got ndcY=${ndcY}`);
        assert.ok(ndcZ >= 0 && ndcZ <= 1, `Expected Billboard 01a inside clip depth, got ndcZ=${ndcZ}`);

        scene._render();
        const skydomeDraws = Math.max(1, loginScene.skydome?.submeshes?.length || 1);
        assert.equal(uploadedMeshes.length, 5 + skydomeDraws + loginScene.worldProps.length);
        assert.equal(uploadedMeshes[0].lighting.unlitMode, 2.0);
        assert.equal(uploadedMeshes[0].lighting.depthWrite, false);
        assert.ok(loginScene.cameraPreset.maxHalfTanX > 0.2 && loginScene.cameraPreset.maxHalfTanY > 0.2);
        scene.destroy();
      } finally {
        globalThis.requestAnimationFrame = prevRaf;
        globalThis.window = origWindow;
        if (origDoc === undefined) delete globalThis.document;
        else globalThis.document = origDoc;
      }
    } finally {
      globalThis.fetch = origFetch;
      await new Promise((resolve) => testServer.close(resolve));
      if (prevPath === undefined) delete process.env.AION_CLIENT_PATH;
      else process.env.AION_CLIENT_PATH = prevPath;
    }
  });
});
