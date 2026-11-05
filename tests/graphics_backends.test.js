// tests/graphics_backends.test.js
// Automated Acceptance Test Suite for Multi-Backend Graphics Architecture & Math3D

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
import { WebGL1Backend } from '../public/js/ral/WebGL1Backend.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ASSETS_DIR = path.join(path.dirname(__dirname), 'public', 'assets');

test('Graphics Backends & Scene Math Suite', async (t) => {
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
    // Eye is at +Z, so view matrix should produce negative Z values in camera space
    assert.ok(view[10] > 0);
  });

  await t.test('3. Math3D: Mat4 multiplication and TRS correctly transform coordinates', () => {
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
  });

  await t.test('4. RAL Interface: WebGPU, WebGL2, and WebGL1 conform strictly to IRenderBackend contract', async () => {
    const dummyCanvas = {};
    const backends = [
      new WebGPUBackend(dummyCanvas),
      new WebGL2Backend(dummyCanvas),
      new WebGL1Backend(dummyCanvas)
    ];

    for (const b of backends) {
      assert.ok(b instanceof IRenderBackend);
      assert.equal(typeof b.initialize, 'function');
      assert.equal(typeof b.createBuffer, 'function');
      assert.equal(typeof b.createTexture, 'function');
      assert.equal(typeof b.updateLiveTexture, 'function');
      assert.equal(typeof b.beginFrame, 'function');
      assert.equal(typeof b.drawIndexed, 'function');
      assert.equal(typeof b.endFrame, 'function');
      assert.equal(typeof b.dispose, 'function');
    }

    // Verify safe capability detection in Node/SSR environment
    const caps = await detectCapabilities();
    assert.ok(caps);
    assert.equal(typeof caps.webgpuAvailable, 'boolean');
    assert.equal(typeof caps.webgl2Available, 'boolean');
    assert.equal(typeof caps.webgl1Available, 'boolean');
    assert.ok(caps.recommendedBackend);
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

  await t.test('6. Authentic Terrain Mesh: Confirms land_map.h32 elevation grid vertices and triangles', () => {
    const terrainPath = path.join(ASSETS_DIR, 'terrain_mesh.json');
    assert.ok(fs.existsSync(terrainPath));

    const terrain = JSON.parse(fs.readFileSync(terrainPath, 'utf-8'));
    assert.ok(terrain.name.startsWith('Aion_Classic_Terrain'), 'Terrain mesh must have authentic Aion Classic name');
    assert.equal(terrain.vertex_count, 4096);
    assert.equal(terrain.index_count, 23814);
    assert.equal(terrain.verts.length, 4096);
    assert.equal(terrain.normals.length, 4096);
    assert.equal(terrain.uvs.length, 4096);
  });

  await t.test('7. Authentic Character Mesh: Confirms CGF Elyos geometry', () => {
    const charPath = path.join(ASSETS_DIR, 'character_mesh.json');
    assert.ok(fs.existsSync(charPath));

    const charMesh = JSON.parse(fs.readFileSync(charPath, 'utf-8'));
    assert.ok(charMesh.name.startsWith('Aion_Classic_Character_Elyos'), 'Character mesh must be authentic Elyos');
    assert.ok(charMesh.vertex_count >= 759, 'Must contain authentic character vertex count');
    assert.ok(charMesh.index_count >= 3882, 'Must contain authentic character index count');
    assert.equal(charMesh.verts.length, charMesh.vertex_count);
    assert.equal(charMesh.normals.length, charMesh.vertex_count);
    assert.ok(charMesh.uvs.length >= 759);
  });
});
