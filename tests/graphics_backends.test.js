// tests/graphics_backends.test.js
// Automated Acceptance Test Suite for Multi-Backend Graphics Architecture (WebGPU & WebGL2 Exclusively),
// 3D World Raycast Picking Math, and Authentic Aion Cursor Preservation

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Mat4 } from '../public/js/scene/Math3D.js';
import { IRenderBackend, BackendType, detectCapabilities } from '../public/js/ral/RAL.js';
import { WebGPUBackend } from '../public/js/ral/WebGPUBackend.js';
import { WebGL2Backend } from '../public/js/ral/WebGL2Backend.js';
import { CursorManager, CursorState } from '../public/js/ui/CursorManager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.dirname(__dirname);
const ASSETS_DIR = path.join(ROOT_DIR, 'public', 'assets');

test('Graphics Backends (WebGPU + WebGL2 Exclusively), 3D Raycast Math & Native Cursor Suite', async (t) => {
  await t.test('1. Math3D: Mat4 identity and perspective matrix generation', () => {
    const mat = Mat4.create();
    assert.equal(mat[0], 1);
    assert.equal(mat[5], 1);
    assert.equal(mat[10], 1);
    assert.equal(mat[15], 1);

    const proj = Mat4.create();
    Mat4.perspective(proj, Math.PI / 4, 16 / 9, 0.1, 1000.0);
    assert.ok(proj[0] > 0);
    assert.ok(proj[5] > 0);
    assert.equal(proj[11], -1.0);
    assert.ok(proj[14] < 0);
  });

  await t.test('2. Math3D: Mat4 lookAt view matrix transforms eye to target', () => {
    const view = Mat4.create();
    Mat4.lookAt(view, [0, 10, 20], [0, 0, 0], [0, 1, 0]);
    assert.equal(view[15], 1);
    assert.ok(view[10] > 0);
  });

  await t.test('3. Math3D: Mat4 multiplication, TRS, invert, unprojectRay, and intersectRaySphere', () => {
    const a = Mat4.create();
    const b = Mat4.create();
    const res = Mat4.create();
    Mat4.multiply(res, a, b);
    assert.deepEqual(res, a);

    const trs = Mat4.create();
    Mat4.fromTranslationRotationScale(trs, [10, 20, 30], 0, [2, 3, 4]);
    assert.equal(trs[12], 10);
    assert.equal(trs[13], 20);
    assert.equal(trs[14], 30);
    assert.equal(trs[0], 2);
    assert.equal(trs[5], 3);
    assert.equal(trs[10], 4);

    // Invert & Unproject Ray for 3D World Ground Picking (Requirement 2)
    const proj = Mat4.create();
    const view = Mat4.create();
    const vp = Mat4.create();
    Mat4.perspective(proj, 55 * Math.PI / 180, 16 / 9, 0.5, 600.0);
    Mat4.lookAt(view, [0, 12, 18], [0, 2.23, 0], [0, 1, 0]);
    Mat4.multiply(vp, proj, view);

    const ray = Mat4.unprojectRay(0.0, 0.0, vp);
    assert.ok(ray, 'unprojectRay must produce a valid 3D ray from screen center');
    assert.ok(ray.dir[1] < 0, 'Center ray from elevated camera must point downward toward ground');
    assert.ok(ray.dir[2] < 0, 'Center ray from +Z eye must point toward -Z target');

    // Ray-sphere intersection for entity picking (NPCs, Monsters, Players, Objects)
    const hitT = Mat4.intersectRaySphere(ray.origin, ray.dir, [0, 2.23, 0], 1.5);
    assert.ok(hitT !== null && hitT > 0, 'Ray aimed at target (0, 2.23, 0) must intersect entity sphere');
  });

  await t.test('4. WebGL1 Complete Removal & WebGPU/WebGL2 High-Fidelity Parity (Requirement 4)', async () => {
    // 1. Verify WebGL1Backend.js is completely deleted from repository
    const legacyWebGL1Path = path.join(ROOT_DIR, 'public', 'js', 'ral', 'WebGL1Backend.js');
    assert.equal(fs.existsSync(legacyWebGL1Path), false, 'WebGL1Backend.js must be completely removed');
    assert.equal(BackendType.WEBGL1, undefined, 'BackendType.WEBGL1 must not exist');
    assert.deepEqual(Object.values(BackendType), ['WebGPU', 'WebGL 2']);

    // 2. Verify WebGPU and WebGL2 conform strictly to IRenderBackend and expose getCapabilityReport()
    const dummyCanvas = {};
    const webgpu = new WebGPUBackend(dummyCanvas);
    const webgl2 = new WebGL2Backend(dummyCanvas);

    for (const b of [webgpu, webgl2]) {
      assert.ok(b instanceof IRenderBackend);
      assert.equal(typeof b.initialize, 'function');
      assert.equal(typeof b.createBuffer, 'function');
      assert.equal(typeof b.createTexture, 'function');
      assert.equal(typeof b.updateLiveTexture, 'function');
      assert.equal(typeof b.beginFrame, 'function');
      assert.equal(typeof b.drawIndexed, 'function');
      assert.equal(typeof b.endFrame, 'function');
      assert.equal(typeof b.getCapabilityReport, 'function');
      assert.equal(typeof b.dispose, 'function');

      const report = b.getCapabilityReport();
      assert.ok(report.features, 'Capability report must include feature breakdown');
      assert.equal(report.features.mipmaps, true);
      assert.equal(report.features.normalPerturbation, true);
      assert.equal(report.features.specularLighting, true);
      assert.equal(report.features.shadowMapping, true);
      assert.equal(report.features.ambientOcclusion, true);
      assert.equal(report.features.gammaCorrection, 'sRGB (1/2.2)');
      assert.equal(report.features.toneMapping, 'ACES Filmic');
      assert.ok(Array.isArray(report.unsupportedFeatures));
    }

    // 3. Verify safe capability detection in Node/SSR environment
    const caps = await detectCapabilities();
    assert.ok(caps);
    assert.equal(typeof caps.webgpuAvailable, 'boolean');
    assert.equal(typeof caps.webgl2Available, 'boolean');
    assert.equal(caps.webgl1Available, undefined, 'webgl1Available must be removed');
    assert.ok(Array.isArray(caps.supportedBackends));
    assert.ok(!caps.supportedBackends.includes('WebGL 1'));
  });

  await t.test('5. Authentic Asset Manifest: Verifies all extracted CryEngine assets exist with valid SHA-256 digests', () => {
    const manifestPath = path.join(ASSETS_DIR, 'manifest.json');
    assert.ok(fs.existsSync(manifestPath), 'manifest.json must exist');

    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
    assert.ok(manifest.assets.length >= 4, 'Must have at least 4 authentic assets');

    for (const item of manifest.assets) {
      const filePath = path.join(ASSETS_DIR, item.filename);
      assert.ok(fs.existsSync(filePath), `Asset file ${item.filename} must exist on disk`);
      const stat = fs.statSync(filePath);
      assert.equal(stat.size, item.size, `File size of ${item.filename} must match manifest`);
      assert.ok(item.sha256.length === 64, `SHA-256 digest of ${item.filename} must be 64 hex chars`);
      const fileBuffer = fs.readFileSync(filePath);
      const actualDigest = crypto.createHash('sha256').update(fileBuffer).digest('hex');
      assert.equal(actualDigest, item.sha256, `SHA-256 of ${item.filename} must match file content on disk`);
    }
  });

  await t.test('6. Authentic Terrain Mesh & Character Mesh: Confirms land_map.h32 and CGF Elyos geometry', () => {
    const terrainPath = path.join(ASSETS_DIR, 'terrain_mesh.json');
    assert.ok(fs.existsSync(terrainPath));

    const terrain = JSON.parse(fs.readFileSync(terrainPath, 'utf-8'));
    assert.ok(terrain.name.startsWith('Aion_Classic_Terrain'));
    assert.equal(terrain.vertex_count, 4096);
    assert.equal(terrain.index_count, 23814);

    const charPath = path.join(ASSETS_DIR, 'character_mesh.json');
    assert.ok(fs.existsSync(charPath));

    const charMesh = JSON.parse(fs.readFileSync(charPath, 'utf-8'));
    assert.ok(charMesh.name.startsWith('Aion_Classic_Character_Elyos'));
    assert.ok(charMesh.vertex_count >= 759);
  });

  await t.test('7. Authentic Aion Native Cursor Preservation (Requirement 6)', () => {
    const cursorsDir = path.join(ASSETS_DIR, 'cursors');
    const pngCursors = fs.readdirSync(cursorsDir).filter(f => f.endsWith('.png'));
    assert.ok(pngCursors.length >= 68, `Expected at least 68 extracted cursor.pak textures, found ${pngCursors.length}`);

    const mockElement = { style: { cursor: '' } };
    const cm = new CursorManager(mockElement);
    assert.ok(mockElement.style.cursor.includes('/assets/cursors/cursor_basic.png'));

    cm.updateFromWorldContext({ category: 'hostile_npc' }, false);
    assert.equal(cm.getCurrentState(), CursorState.ATTACK);
    assert.ok(mockElement.style.cursor.includes('/assets/cursors/cursor_attack.png'));

    cm.updateFromWorldContext({ category: 'npc' }, false);
    assert.equal(cm.getCurrentState(), CursorState.COMMUNICATION);
    assert.ok(mockElement.style.cursor.includes('/assets/cursors/cursor_communication.png'));

    cm.updateFromWorldContext({ category: 'ground' }, true);
    assert.equal(cm.getCurrentState(), CursorState.CAMERA);
    assert.ok(mockElement.style.cursor.includes('/assets/cursors/cursor_camera.png'));

    cm.dispose();
  });
});
