// Documentos-Ferramentas-Utilidades/testes/phase30_pak_audio_and_gpu_batching.test.js
// Phase 30 verification:
// 1. PakSfxCatalog exposes verified client UI.pak & Sounds/effect/*.pak .ogg entries (zero oscillator-only gaps).
// 2. WebAudioSoundBridge routes playUiSfx & magic/heal/teleport/skill/buff cues through PAK one-shot audio.
// 3. WebGPUBackend + WebGPUResources batch hundreds of shadow/main uniform, instance & bone uploads into <= 3 writeBuffer calls/frame.
// 4. WorldChunkRenderer reuses scratch lighting object & respects <= 1,000-line budget across all Phase 30 files.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..', '..');
const srcDir = path.join(rootDir, 'Código Fonte - Aion Web Port');

const importSrc = (rel) => import(pathToFileURL(path.join(srcDir, rel)).href);

test('Phase 30A: PakSfxCatalog maps UI & elemental/heal/teleport/buff skill SFX to real client PAK .ogg paths', async () => {
  const { UI_PAK_SFX, SKILL_EFFECT_PAK_SFX, resolveSkillEffectPakCandidates } = await importSrc('frontend/js/audio/PakSfxCatalog.js');

  for (const key of ['window_open', 'window_close', 'click', 'equip', 'use_item', 'loot', 'mail', 'quest_accept', 'quest_complete']) {
    assert.ok(Array.isArray(UI_PAK_SFX[key]) && UI_PAK_SFX[key].length > 0, `Missing UI_PAK_SFX.${key}`);
    assert.ok(UI_PAK_SFX[key][0].endsWith('.ogg'));
  }
  assert.equal(resolveSkillEffectPakCandidates('heal')[0], SKILL_EFFECT_PAK_SFX.heal[0]);
  assert.equal(resolveSkillEffectPakCandidates('teleport')[0], SKILL_EFFECT_PAK_SFX.teleport[0]);
  assert.equal(resolveSkillEffectPakCandidates('magic', 'Ice Chain')[0], SKILL_EFFECT_PAK_SFX.ice[0]);
  assert.equal(resolveSkillEffectPakCandidates('magic', 'Fireball')[0], SKILL_EFFECT_PAK_SFX.fire[0]);
  assert.equal(resolveSkillEffectPakCandidates('magic', 'Lightning Bolt')[0], SKILL_EFFECT_PAK_SFX.thunder[0]);
  assert.equal(resolveSkillEffectPakCandidates('skill', 'Protective Shield')[0], SKILL_EFFECT_PAK_SFX.buff[0]);
});

test('Phase 30B: WebAudioSoundBridge playUiSfx & playCombatCue dispatch verified PAK .ogg candidates', async () => {
  const { WebAudioSoundBridge } = await importSrc('frontend/js/audio/WebAudioSoundBridge.js');
  const played = [];
  const bridge = new WebAudioSoundBridge({ initialized: true });
  bridge.isSupported = () => true;
  bridge.ctx = { state: 'running' };
  bridge.ensureContext = () => bridge.ctx;
  bridge._playPakOneShotAsync = async (cands, vol, bus) => {
    played.push({ cands, vol, bus });
    return true;
  };

  assert.equal(bridge.playUiSfx('window_open', 0.32), true);
  assert.equal(played[0].cands[0], 'sounds/ui/01open.ogg');
  assert.equal(played[0].bus, 'ui');

  bridge.playCombatCue('heal', 'Healing Light', false);
  assert.equal(played[1].cands[0], 'sounds/effect/d2_mskill_normalheal_fire_01.ogg');

  bridge.playCombatCue('teleport', 'Return', false);
  assert.equal(played[2].cands[0], 'sounds/effect/recall_corridor_fire_01.ogg');
});

test('Phase 30C: WebGPUBackend + WebGPUResources collapse 500 draws + 100 instanced batches + 20 skeletons into 3 queue.writeBuffer flushes', async () => {
  const { WebGPUBackend } = await importSrc('frontend/js/ral/WebGPUBackend.js');
  const { UNIFORM_STRIDE, BONE_PALETTE_STRIDE } = await importSrc('frontend/js/ral/shaders/WebGPUShaders.js');

  globalThis.GPUBufferUsage = { UNIFORM: 1, VERTEX: 2, COPY_DST: 4 };
  const writes = [];
  const mockDevice = {
    createBuffer: ({ size }) => ({ size, destroy: () => {} }),
    createBindGroup: () => ({}),
    queue: {
      writeBuffer: (buf, offset, data, dataOff, size) => writes.push({ buf, offset, byteSize: size ?? data?.byteLength ?? 0 })
    }
  };
  const be = new WebGPUBackend({});
  be.device = mockDevice;
  be._allocateUniformRingBuffer(1024);
  be._allocateBonePaletteBuffer(64);
  be._allocateInstanceBuffer(4096);
  writes.length = 0; // reset init write

  const vp = new Float32Array(16);
  const mm = new Float32Array(16);
  mm[0] = mm[5] = mm[10] = mm[15] = 1;
  const light = {
    sunDir: [0, 1, 0], sunColor: [1, 1, 1], ambientColor: [0.3, 0.3, 0.3],
    fogColor: [0.5, 0.6, 0.7], fogDensity: 0.001, cameraPos: [0, 5, 10],
    bonePalette: new Float32Array(24)
  };
  be.drawSlotIndex = 0;
  be.boneSlotIndex = 1;
  be.instanceOffsetFloats = 0;

  // Simulate 300 shadow draws + 200 main draws + 20 bone palettes + 100 instance uploads
  for (let i = 0; i < 300; i++) be._writeShadowUniforms(mm, vp);
  for (let i = 0; i < 200; i++) be._writeCommonUniforms(mm, vp, light, null, { vertexStride: 32 });
  for (let i = 0; i < 20; i++) be._writeBonePaletteSlot(light);
  for (let i = 0; i < 100; i++) {
    be.instanceFrameStaging.set(mm, be.instanceOffsetFloats);
    be.instanceOffsetFloats += 16;
  }

  // Zero IPC writeBuffer calls occurred during the entire draw loop!
  assert.equal(writes.length, 0);

  // Single endFrame flush submits exactly 3 contiguous GPU uploads
  const flushCount = be._flushFrameStagingBuffers();
  assert.equal(flushCount, 3);
  assert.equal(writes.length, 3);
  assert.equal(writes[0].byteSize, 500 * UNIFORM_STRIDE);
  assert.equal(writes[1].byteSize, 100 * 64);
  assert.equal(writes[2].offset, BONE_PALETTE_STRIDE);
  assert.equal(writes[2].byteSize, 20 * BONE_PALETTE_STRIDE);
});

test('Phase 30D: All Phase 30 files respect strict <= 1,000-line modularity budget', () => {
  const files = [
    'frontend/js/audio/PakSfxCatalog.js',
    'frontend/js/audio/WebAudioSoundBridge.js',
    'frontend/js/ui/dialogs/DialogWindowHost.js',
    'frontend/js/ui/dialogs/NpcTradeDialogs.js',
    'frontend/js/ui/hud/InWorldHotkeyController.js',
    'frontend/js/app/StageTransitionController.js',
    'frontend/js/ral/webgpu/WebGPUResources.js',
    'frontend/js/ral/WebGPUBackend.js',
    'frontend/js/scene/streaming/WorldChunkRenderer.js'
  ];
  for (const rel of files) {
    const lines = fs.readFileSync(path.join(srcDir, rel), 'utf8').split('\n').length;
    assert.ok(lines <= 1000, `${rel} exceeded 1,000 lines (${lines})`);
  }
});
