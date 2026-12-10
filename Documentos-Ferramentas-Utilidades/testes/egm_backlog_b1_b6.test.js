import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, '../../Código Fonte - Aion Web Port');
const readSrc = (rel) => fs.readFileSync(path.join(APP_ROOT, rel), 'utf8');
const modUrl = (rel) => pathToFileURL(path.join(APP_ROOT, rel)).href;

const {
  isFmodFsbBytes,
  splitFsbSubsoundSelector,
  parseFmodFsbHeader,
  decodeFmodFsbSubsound
} = await import(modUrl('frontend/js/audio/FmodFsbDecoder.js'));

const { WebAudioSoundBridge } = await import(modUrl('frontend/js/audio/WebAudioSoundBridge.js'));

const {
  parseParticlesLst,
  classifyWeatherCode,
  computeTimeOfDayAndWeatherLighting,
  resolveSkillVfxStyle,
  applyEntityVfxStateToLighting
} = await import(modUrl('frontend/js/scene/EnvironmentWeatherController.js'));

const {
  EXT_SERVER_OPCODES,
  EXT_CLIENT_OPCODES,
  encodeClassicClientOpcode,
  encodeClassicServerOpcode,
  formatAbyssRankName,
  decodeSmWeather,
  decodeSmAbyssRank,
  decodeSmBindPointInfo,
  decodeSmTitleInfo,
  decodeSmMotion,
  buildCmTitleSetPayload,
  buildCmMotionPayload
} = await import(modUrl('frontend/js/net/protocol/ExtendedPacketCodecs.js'));

const {
  toggleAionLookShopWindow,
  toggleDaevaPassWindow,
  toggleHighcraftWindow,
  applyTemplateSyncOverrides,
  showSielHammerFeedback
} = await import(modUrl('frontend/js/ui/dialogs/VersionDllFeatureDialogs.js'));

const {
  loadSavedEquipmentSets,
  saveCurrentEquipmentSet,
  applySavedEquipmentSet
} = await import(modUrl('frontend/js/ui/dialogs/ProfileTabsRenderer.js'));

const { buildWaterVolumePropsFromMissionXml } = await import(modUrl('frontend/js/wasm/LevelEnvironmentHelpers.js'));
const { detectRecommendedGraphicsPreset, GraphicsProfileManager } = await import(modUrl('frontend/js/config/GraphicsProfileManager.js'));
const {
  triggerRemoteCombatActionOnState,
  resolveRemoteActionState,
  isOneShotRemoteMode
} = await import(modUrl('frontend/js/scene/subsystems/RemoteCombatAnimHelper.js'));
const { scenePhysicsMovementMethods } = await import(modUrl('frontend/js/scene/subsystems/ScenePhysicsMovement.js'));
const { VisibilityCuller } = await import(modUrl('frontend/js/scene/VisibilityCuller.js'));
const { WorldStreamingManager } = await import(modUrl('frontend/js/scene/WorldStreamingManager.js'));
const { HudStateStore } = await import(modUrl('frontend/js/ui/hud/HudStateStore.js'));
const { XmlUiRuntimeRenderer } = await import(modUrl('frontend/js/ui/xml/XmlUiRuntimeRenderer.js'));

function makeFakeGain() {
  const g = { gain: { value: 1, setValueAtTime(v) { this.value = v; }, setTargetAtTime(v) { this.value = v; } }, connect() { return this; }, disconnect() {} };
  return g;
}

function makeFakeAudioContext() {
  const panners = [];
  const sources = [];
  return {
    state: 'running',
    currentTime: 0,
    destination: {},
    panners,
    sources,
    createGain: () => makeFakeGain(),
    createPanner() {
      const p = {
        panningModel: 'HRTF',
        distanceModel: 'inverse',
        refDistance: 1,
        maxDistance: 100,
        rolloffFactor: 1,
        positionX: { value: 0 },
        positionY: { value: 0 },
        positionZ: { value: 0 },
        setPosition(x, y, z) { this.positionX.value = x; this.positionY.value = y; this.positionZ.value = z; },
        connect() { return this; },
        disconnect() {}
      };
      panners.push(p);
      return p;
    },
    createBufferSource() {
      const s = { buffer: null, loop: false, playbackRate: { value: 1 }, started: false, stopped: false, connect() { return this; }, disconnect() {}, start() { this.started = true; }, stop() { this.stopped = true; } };
      sources.push(s);
      return s;
    },
    async decodeAudioData() { return { duration: 1.0, numberOfChannels: 1, sampleRate: 22050 }; },
    resume: async () => {},
    suspend: async () => {},
    close: async () => {}
  };
}

function buildSyntheticFsb4Pcm16(samples = [0, 1000, -1000, 4000], sampleRate = 22050, name = 'hit01') {
  const headerSize = 48;
  const shdrSize = 80;
  const dataSize = samples.length * 2;
  const buf = new Uint8Array(headerSize + shdrSize + dataSize);
  const dv = new DataView(buf.buffer);
  buf.set([0x46, 0x53, 0x42, 0x34], 0); // 'FSB4'
  dv.setInt32(4, 1, true); // numSamples
  dv.setInt32(8, shdrSize, true);
  dv.setInt32(12, dataSize, true);
  dv.setUint32(16, 0x00040000, true);
  dv.setUint16(headerSize + 0, shdrSize, true);
  for (let i = 0; i < Math.min(30, name.length); i++) buf[headerSize + 2 + i] = name.charCodeAt(i);
  dv.setUint32(headerSize + 32, samples.length, true); // lengthSamples
  dv.setUint32(headerSize + 36, dataSize, true); // lengthCompressedBytes
  dv.setUint32(headerSize + 48, 0x00000010, true); // FSOUND_16BITS
  dv.setInt32(headerSize + 52, sampleRate, true);
  dv.setUint16(headerSize + 62, 1, true); // mono
  for (let i = 0; i < samples.length; i++) dv.setInt16(headerSize + shdrSize + i * 2, samples[i], true);
  return buf;
}

function buildSyntheticFsb5Pcm16(samples = [120, -240, 360, -480]) {
  const headerSize = 60;
  const shdrSize = 8;
  const dataSize = samples.length * 2;
  const buf = new Uint8Array(headerSize + shdrSize + dataSize);
  const dv = new DataView(buf.buffer);
  buf.set([0x46, 0x53, 0x42, 0x35], 0); // 'FSB5'
  dv.setUint32(4, 1, true); // version 1
  dv.setUint32(8, 1, true); // numSamples
  dv.setUint32(12, shdrSize, true);
  dv.setUint32(16, 0, true); // nameTableSize
  dv.setUint32(20, dataSize, true);
  dv.setUint32(24, 2, true); // PCM16
  // sample header uint64 LE: freqIdx=7 (24kHz) in bits 1..4, channelsCode=0 (mono) bit 5, dataOffset=0 bits 7..33, samples in bits 34..63
  const meta = (BigInt(7) << 1n) | (BigInt(samples.length) << 34n);
  dv.setBigUint64(headerSize, meta, true);
  for (let i = 0; i < samples.length; i++) dv.setInt16(headerSize + shdrSize + i * 2, samples[i], true);
  return buf;
}

function makePerspectiveColMajor(fovRad, aspect, near, far) {
  const f = 1.0 / Math.tan(fovRad * 0.5);
  const nf = 1.0 / (near - far);
  const m = new Float32Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = (far + near) * nf;
  m[11] = -1;
  m[14] = (2 * far * near) * nf;
  return m;
}

test('Round 2 residuals: F3 telemetry variables hoisted, server.js pre-upgrade WS IP slot, SM_EMOTION stance sync', () => {
  const telSrc = readSrc('frontend/js/app/SettingsTelemetryController.js');
  const legacyIf = telSrc.indexOf('if (legacyPanel &&');
  const preStatsDecl = telSrc.indexOf('const preStats =');
  assert.ok(preStatsDecl > 0 && legacyIf > 0 && preStatsDecl < legacyIf, 'preStats hoisted before legacyPanel branch');

  const srvSrc = readSrc('backend/server.js');
  const incIdx = srvSrc.indexOf('globalThis.__aionWsCountByIp.set(effectiveIp, curIpWs + 1)');
  const upgradeIdx = srvSrc.indexOf('handleUpgrade(request, socket, head');
  assert.ok(incIdx > 0 && upgradeIdx > incIdx, 'WS per-IP slot reserved before handleUpgrade');

  const stgSrc = readSrc('frontend/js/app/StageTransitionController.js');
  assert.ok(stgSrc.includes('emo === 38') && stgSrc.includes('emo === 39'), 'bidirectional combat stance sync');
});

test('EGM-B1: FmodFsbDecoder parses & decodes synthetic FSB4 and FSB5 PCM16 to valid RIFF WAV', () => {
  const fsb4 = buildSyntheticFsb4Pcm16([0, 1234, -2345, 3456], 22050, 'sword_hit');
  assert.equal(isFmodFsbBytes(fsb4), true);
  assert.deepEqual(splitFsbSubsoundSelector('sounds/fx.fsb#sword_hit'), { bankPath: 'sounds/fx.fsb', selector: 'sword_hit' });
  const h4 = parseFmodFsbHeader(fsb4);
  assert.equal(h4.container || h4.magic || h4.version, h4.container ? 'FSB4' : (h4.magic ? 'FSB4' : 0x00040000));
  assert.equal(h4.subsounds.length, 1);
  assert.equal(h4.subsounds[0].name, 'sword_hit');
  const d4 = decodeFmodFsbSubsound(fsb4, 'sword_hit');
  assert.equal(String.fromCharCode(...d4.bytes.slice(0, 4)), 'RIFF');
  assert.equal(new DataView(d4.bytes.buffer, d4.bytes.byteOffset).getInt16(46, true), 1234);

  const fsb5 = buildSyntheticFsb5Pcm16([111, -222, 333, -444]);
  assert.equal(isFmodFsbBytes(fsb5), true);
  const d5 = decodeFmodFsbSubsound(fsb5, 0);
  assert.equal(String.fromCharCode(...d5.bytes.slice(0, 4)), 'RIFF');
  assert.equal(new DataView(d5.bytes.buffer, d5.bytes.byteOffset).getInt16(44, true), 111);
});

test('EGM-B1: WebAudioSoundBridge creates separate ui/npc/sys GainNodes, enforces bgmLoop/bgmBattle, and streams spatial PannerNode spots', async () => {
  const fakeCtx = makeFakeAudioContext();
  const bridge = new WebAudioSoundBridge({ readEntryBytesAsync: async () => null });
  bridge.isSupported = () => true;
  bridge.ctx = fakeCtx;
  bridge.masterGain = makeFakeGain();
  bridge.musicGain = makeFakeGain();
  bridge.sfxGain = makeFakeGain();
  bridge.envGain = makeFakeGain();
  bridge.uiGain = makeFakeGain();
  bridge.npcGain = makeFakeGain();
  bridge.sysGain = makeFakeGain();
  bridge.decodedCache.set('sounds/env/wind.ogg', { duration: 2.0 });
  bridge.decodedCache.set('sounds/env/water.ogg', { duration: 2.0 });

  assert.equal(bridge._resolveBusForPath('sounds/ui/click.wav'), bridge.uiGain);
  assert.equal(bridge._resolveBusForPath('sounds/voice/npc01.ogg'), bridge.npcGain);
  assert.equal(bridge._resolveBusForPath('sounds/system/levelup.ogg'), bridge.sysGain);

  bridge.bgmBattle = false;
  bridge.triggerMood('combat', 10);
  assert.notEqual(bridge.activeMood, 'combat');

  await bridge.setSceneAmbientSpots([
    { path: 'sounds/env/wind.ogg', pos: [0, 0, 0], maxDist: 40, volume: 0.7 },
    { path: 'sounds/env/water.ogg', pos: [300, 0, 0], maxDist: 40, volume: 0.7 }
  ], [2, 0, 0]);
  assert.equal(fakeCtx.panners.length, 1, 'mounts nearest spatial PannerNode within radius');
  await bridge.updateAmbientSpots([302, 0, 0], { force: true });
  assert.equal(bridge.activeAmbientMap.size, 1, 'keeps only newly nearby spot active');
  assert.equal(fakeCtx.sources[0].stopped, true, 'evicts and stops distant ambient source');
  assert.equal(fakeCtx.panners.length, 2, 'creates new spatial PannerNode at destination');
  bridge.dispose();
});

test('EGM-B2: EnvironmentWeatherController parses particles.lst, interpolates day/night & weather, styles elemental skills, and applies vfxState', () => {
  const txtList = new TextEncoder().encode('fx_fire_01 10.5 20.0 5.0 1.25 objects/fx/orb.cgf\n');
  const parsedTxt = parseParticlesLst(txtList);
  assert.ok(parsedTxt.length >= 1 && parsedTxt[0].effectName === 'fx_fire_01');
  assert.ok(classifyWeatherCode(5).precipKind === 'rain' || classifyWeatherCode(8).precipKind === 'snow');

  const base = { sunDir: [0, 1, 0], sunColor: [1, 0.96, 0.9], ambientColor: [0.4, 0.45, 0.52], fogColor: [0.6, 0.7, 0.85], fogDensity: 0.001 };
  const noon = computeTimeOfDayAndWeatherLighting(base, 720, 0);
  const midnight = computeTimeOfDayAndWeatherLighting(base, 0, 0);
  assert.ok(noon.sunColor[0] > midnight.sunColor[0], 'noon sunlight brighter than midnight');

  const fire = resolveSkillVfxStyle({ name: 'Fireball', element: 'FIRE' }, 'impact');
  const ice = resolveSkillVfxStyle({ name: 'Frost Bolt', element: 'WATER' }, 'impact');
  assert.notDeepEqual(fire.color, ice.color, 'fire and ice skills have distinct tint colors');

  const lit = applyEntityVfxStateToLighting({ ...base, emissiveStrength: 0, opacity: 1 }, { hitFlashUntil: 2000, enchantGlow: { emissive: 1.5 }, spawnFadeStart: 1000, spawnFadeDuration: 500 }, 1100);
  assert.ok(lit.emissiveStrength > 0, 'hitFlash/enchant raises emissiveStrength');
  assert.ok(lit.opacity < 1, 'spawn fade modulates opacity');
});

test('EGM-B3: ExtendedPacketCodecs round-trip Classic 5.0 wire frames accurately', () => {
  assert.equal(EXT_SERVER_OPCODES.SM_WEATHER, 66);
  assert.equal(EXT_SERVER_OPCODES.SM_ABYSS_RANK, 237);
  assert.equal(encodeClassicClientOpcode(EXT_CLIENT_OPCODES.CM_MOTION), ((((71 + 0xC4) ^ 0xE5) + 0x0C) ^ 0xDF) & 0xFFFF);
  assert.equal(encodeClassicServerOpcode(66), ((66 + 0xC4) ^ 0xD4) & 0xFFFF);
  assert.equal(formatAbyssRankName(18, true), 'Governador');

  const wBuf = new Uint8Array([0, 0, 0, 0, 0, 0, 2, 0, 4]);
  assert.deepEqual(decodeSmWeather(wBuf).entries, [0, 4]);

  const rankBuf = new Uint8Array(5 + 69);
  const rdv = new DataView(rankBuf.buffer, 5);
  rdv.setUint32(0, 54321, true);
  rdv.setInt32(8, 12, true);
  rdv.setInt32(20, 99, true);
  const rank = decodeSmAbyssRank(rankBuf);
  assert.equal(rank.ap, 54321);
  assert.equal(rank.rankId, 12);
  assert.equal(rank.allKill, 99);

  const bpBuf = new Uint8Array(5 + 22);
  const bdv = new DataView(bpBuf.buffer, 5);
  bdv.setUint8(0, 0);
  bdv.setInt32(2, 110010000, true);
  bdv.setFloat32(6, 1322.5, true);
  const bp = decodeSmBindPointInfo(bpBuf);
  assert.equal(bp.mapId, 110010000);
  assert.equal(bp.isKisk, false);
  assert.ok(Math.abs(bp.x - 1322.5) < 0.01);

  const tBuf = new Uint8Array(5 + 4 + 9);
  const tdv = new DataView(tBuf.buffer, 5);
  tdv.setUint8(0, 0);
  tdv.setUint16(2, 1, true);
  tdv.setInt32(4, 42, true);
  tdv.setInt32(8, -1, true);
  assert.equal(decodeSmTitleInfo(tBuf).titles[0].id, 42);

  const mBuf = new Uint8Array(5 + 3 + 7);
  const mdv = new DataView(mBuf.buffer, 5);
  mdv.setUint8(0, 1);
  mdv.setUint16(1, 1, true);
  mdv.setUint16(3, 5, true);
  mdv.setUint8(9, 1);
  assert.equal(decodeSmMotion(mBuf).motions[0].id, 5);

  assert.equal(buildCmTitleSetPayload(42, 7).byteLength >= 2, true);
  assert.equal(buildCmMotionPayload(5, 1).byteLength >= 2, true);
});

test('EGM-B3: VersionDllFeatureDialogs exports & templateOverrides plus ProfileTabsRenderer equipment sets persistence', () => {
  assert.equal(typeof toggleAionLookShopWindow, 'function');
  assert.equal(typeof toggleDaevaPassWindow, 'function');
  assert.equal(typeof toggleHighcraftWindow, 'function');
  assert.equal(typeof showSielHammerFeedback, 'function');
  const fakeCryUi = { protocol: { templateOverrides: new Map(), qunaBalance: { balance: 1500, paidQuna: 1500 } } };
  applyTemplateSyncOverrides(fakeCryUi, { entries: [{ itemId: 100000001, name: 'Espada Teste' }] });
  assert.equal(fakeCryUi.protocol.templateOverrides.get(100000001)?.name, 'Espada Teste');
  const vdllSrc = readSrc('frontend/js/ui/dialogs/VersionDllFeatureDialogs.js');
  assert.ok(vdllSrc.includes('raw.balance ?? raw.paidQuna'), 'Aion Look unwraps object-shaped qunaBalance without NaN');
  assert.ok(vdllSrc.includes('readLiveQunaBalance(cryUi)'), 'Aion Look reads live Quna balance dynamically');

  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
  const equippedCalls = [];
  const fakeRenderer = {
    protocol: {
      selectedChar: { objectId: 1234 },
      equippedItems: new Map([[901, { objectId: 901, templateId: 100000001, equippedSlotMask: 1 }]]),
      inventoryItems: new Map(),
      sendEquipItem: (oid, slot) => equippedCalls.push([oid, slot])
    }
  };
  const saved = saveCurrentEquipmentSet(fakeRenderer, 1);
  assert.equal(saved.length, 1);
  assert.equal(loadSavedEquipmentSets(fakeRenderer)['1'][0].objectId, 901);
  fakeRenderer.protocol.equippedItems.clear();
  fakeRenderer.protocol.inventoryItems.set(901, { objectId: 901, templateId: 100000001 });
  const res = applySavedEquipmentSet(fakeRenderer, 1);
  assert.equal(res.equippedSent, 1);
  assert.deepEqual(equippedCalls, [[901, 1]]);
});

test('EGM-B4: WaterVolume vertices48 depth fade, hardware preset detect, remote combat anims, swimming & shaders', () => {
  const xml = `<Mission><Objects><Object Type="WaterVolume" Name="pond_01" Material="water_clear"><Points><Point Pos="0,0,10"/><Point Pos="40,0,10"/><Point Pos="40,40,10"/><Point Pos="0,40,10"/></Points></Object></Objects></Mission>`;
  const props = buildWaterVolumePropsFromMissionXml(xml, { isLoginScene: false });
  assert.equal(props.length, 1);
  assert.ok(props[0].mesh.vertices48 instanceof Uint8Array && props[0].mesh.vertices48.byteLength >= 48 * 5);
  assert.ok(props[0].waterVolume && props[0].waterVolume.waterY === 10);
  const shoreAlpha = props[0].mesh.vertices48[43] / 255;
  const centerAlpha = props[0].mesh.vertices48[4 * 48 + 43] / 255;
  assert.ok(centerAlpha > shoreAlpha, `interior water depth (${centerAlpha}) > shore (${shoreAlpha})`);

  assert.equal(detectRecommendedGraphicsPreset({ backendType: 'WebGPU', maxTextureSize: 16384, deviceMemory: 16, hardwareConcurrency: 12 }), 'ULTRA');
  assert.equal(detectRecommendedGraphicsPreset({ backendType: 'WebGL 2', maxTextureSize: 2048, deviceMemory: 2, hardwareConcurrency: 2, isMobile: true }), 'LOW');

  let anisoSet = 0;
  let aoSet = null;
  const gpm = new GraphicsProfileManager();
  gpm.setCustomOption('normalMapping', false);
  gpm.setCustomOption('weatherEffects', false);
  gpm.setCustomOption('ambientOcclusion', false);
  gpm.setCustomOption('anisotropy', 4);
  const fakeScene = { lighting: {}, worldStreamer: {}, charLodManager: {} };
  const fakeBackend = { setMaxAnisotropy: (v) => { anisoSet = v; }, setAmbientOcclusion: (v) => { aoSet = v; } };
  gpm.applyToScene(fakeScene, fakeBackend);
  assert.equal(fakeScene.normalMappingEnabled, false);
  assert.equal(fakeScene.weatherEffectsEnabled, false);
  assert.equal(anisoSet, 4);
  assert.equal(aoSet, false);

  const rScene = { _remoteSnapshotState: new Map([[77, {}]]), _remoteAnimInstances: new Map([[77, {}]]) };
  assert.equal(triggerRemoteCombatActionOnState(rScene, 77, 'ATTACK', 0.8, 1000), true);
  assert.equal(resolveRemoteActionState(rScene._remoteSnapshotState.get(77), null, 1200, 'idle'), 'attack');
  assert.equal(resolveRemoteActionState(rScene._remoteSnapshotState.get(77), null, 2000, 'idle'), 'idle');
  assert.equal(triggerRemoteCombatActionOnState(rScene, 77, 'DIE', 1.0, 2100), true);
  assert.equal(resolveRemoteActionState(rScene._remoteSnapshotState.get(77), null, 99999, 'run'), 'die');
  assert.equal(triggerRemoteCombatActionOnState(rScene, 77, 'REVIVE', 0, 100000), true);
  assert.equal(resolveRemoteActionState(rScene._remoteSnapshotState.get(77), null, 100001, 'run'), 'run');
  assert.equal(isOneShotRemoteMode('die'), true);

  const swimCtx = {
    waterVolumes: [props[0].waterVolume],
    charPos: [20, 8.0, -20],
    _flyMode: 0,
    breathRatio: 1.0,
    ...scenePhysicsMovementMethods
  };
  const wy = swimCtx._sampleWaterSurfaceAt(20, -20);
  assert.equal(wy, 10);
  assert.equal(swimCtx._updateSwimmingAndBreath(30, wy), true);
  assert.equal(swimCtx.breathRatio, 0.5);
  assert.equal(swimCtx._updateSwimmingAndBreath(35, wy), true);
  assert.equal(swimCtx.isDrowning, true);

  const wgsl = readSrc('frontend/js/ral/shaders/WebGPUShaders.js');
  const glsl = readSrc('frontend/js/ral/shaders/WebGL2Shaders.js');
  assert.ok(wgsl.includes('tintEye') && wgsl.includes('tintLip') && wgsl.includes('texture_depth_multisampled_2d'));
  assert.ok(glsl.includes('uTintEye') && glsl.includes('uTintLip') && glsl.includes('uDepthTex'));
});

test('EGM-B5: VisibilityCuller Hi-Z rasterizes occluders cleanly and WorldStreamingManager retains collisionGeomCache under visual LRU eviction', () => {
  const culler = new VisibilityCuller({ hiZWidth: 64, hiZHeight: 36 });
  const vp = makePerspectiveColMajor(Math.PI / 3, 16 / 9, 0.25, 500);
  culler.beginFrame(vp, [0, 0, 0], false);
  const ok = culler.rasterizeOccluderAabb(-8, -8, -12, 8, 8, -10);
  assert.equal(ok, true);
  assert.equal(culler.stats.occludersRasterized, 1);
  assert.equal(culler.isAabbOccluded(-2, -2, -30, 2, 2, -26), true, 'box strictly behind wall is occluded');
  assert.equal(culler.isAabbOccluded(-2, -2, -6, 2, 2, -4), false, 'box in front of wall stays visible');

  const ws = new WorldStreamingManager({ vramBudgetBytes: 16 });
  const ch = ws._getOrCreateChunk(0, 0);
  ch.instances.push({ geomPath: 'levels/common/wall.cgf', wx: 5, wy: 0, wz: 5, aabb: new Float32Array([0, 0, 0, 10, 5, 10]) });
  ws.lastPlayerPos = [5, 0, 5];
  ws._storeCollisionGeom('levels/common/wall.cgf', new Float32Array(9), new Uint32Array([0, 1, 2]), [0, 0, 0, 10, 5, 10]);
  ws.geomCache.set('levels/common/wall.cgf', { status: 'ready', vramBytes: 4096, refCount: 0, lastUsedAt: 1, gpuMesh: {} });
  ws._recomputeGeomVram();
  const evicted = ws.evictGeomCacheLru(16);
  assert.equal(evicted, 1, 'visual geometry evicted under tight VRAM budget');
  assert.equal(ws.collisionGeomCache.has('levels/common/wall.cgf'), true, 'decoupled collision cache stays protected near player');
});

test('EGM-B6: HudStateStore notifications, mobile_hud.xml joystick domId fix, XmlUiRuntimeRenderer rect application & no Google Fonts link', () => {
  const store = new HudStateStore({ uiScale: 1 });
  const seen = [];
  const unsub = store.subscribe((val) => seen.push(val), ['uiScale']);
  store.patch({ hp: 50 });
  assert.equal(seen.length, 0, 'key-filtered subscriber ignores unrelated patches');
  store.patch({ uiScale: 0.82 });
  assert.equal(seen.length, 1);
  assert.equal(seen[0], 0.82);
  unsub();

  const mobXml = readSrc('frontend/ui/xml/mobile_hud.xml');
  assert.equal(mobXml.includes('aion-mob-joystick-wrap'), false);
  assert.ok(mobXml.includes('domId="aion-mob-joystick"'));

  const html = readSrc('frontend/index.html');
  assert.equal(html.includes('fonts.googleapis.com'), false, 'external Google Fonts CDN link removed');

  const mkEl = () => {
    const props = {};
    return {
      dataset: { xmlAnchored: 'box' },
      style: { setProperty(k, v) { props[k] = v; }, _props: props },
      classList: { toggle() {} },
      querySelector: () => null
    };
  };
  const mobRoot = mkEl();
  const joyEl = mkEl();
  globalThis.document = { getElementById: (id) => (id === 'aion-mobile-hud-root' ? mobRoot : (id === 'aion-mob-joystick' ? joyEl : null)) };
  const renderer = new XmlUiRuntimeRenderer({ registry: {}, cryUi: {} });
  renderer._applyMobileSolution({
    profileId: 'mobile_landscape',
    orientation: 'landscape',
    scale: 0.94,
    viewport: { width: 844, height: 390 },
    meta: {},
    rects: new Map([['mob_joystick_cluster', { id: 'mob_joystick_cluster', domId: 'aion-mob-joystick', x: 16, y: 254, w: 124, h: 124, zIndex: 30 }]])
  });
  assert.equal(mobRoot.dataset.xmlScale, '0.94');
  assert.equal(mobRoot.style._props['--aion-xml-mob_joystick_cluster-w'], '124px');
  assert.equal(joyEl.dataset.xmlElement, 'mob_joystick_cluster');
  assert.equal(joyEl.style.left, '16px');
  delete globalThis.document;
});

test('Round 3 Goldfish fixes: menu_cha_select order, single onGameTime, 60fps breath sync, HudStateStore reset & SM_TITLE_INFO ownership', () => {
  const wsd = readSrc('frontend/js/ui/dialogs/WorldSystemDialogs.js');
  const chaIdx = wsd.indexOf("nm === 'menu_cha_select'");
  const catchIdx = wsd.indexOf('!/^close|cancel|tab|fav/.test(nm)');
  assert.ok(chaIdx > 0 && catchIdx > chaIdx, 'menu_cha_select precedes fallback unavailable branch');

  const stg = readSrc('frontend/js/app/StageTransitionController.js');
  assert.equal((stg.match(/\bonGameTime\s*:/g) || []).length, 1, 'no duplicate onGameTime property overwriting gameTimeMinutes');

  const gph = readSrc('frontend/js/net/protocol/GamePacketHandlers.js');
  assert.ok(gph.includes('dec.action === 6 && dec.titleId > 0 && (!this.selectedChar?.objectId || Number(dec.playerObjId)'), 'SM_TITLE_INFO action 6 filters by playerObjId');

  const patches = [];
  const swim = {
    charPos: [0, 8.0, 0],
    _flyMode: 0,
    breathRatio: 1.0,
    cryUi: { hudStore: { patch: (p) => patches.push(p) } },
    ...scenePhysicsMovementMethods
  };
  for (let i = 0; i < 60; i++) swim._updateSwimmingAndBreath(1 / 60, 10);
  assert.ok(patches.length >= 2, 'breathRatio dispatches to hudStore at 60 FPS once cumulative delta >= 0.01');
  assert.equal(swim.startGlide(), false, 'startGlide blocked while swimming');

  const hs = new HudStateStore();
  hs.patch({ isDrowning: true, playerStats: { hp: 10 }, target: { objectId: 5 }, targetObjectId: 5, extraTransient: 99 });
  hs.reset();
  assert.equal(hs.get('isDrowning'), false);
  assert.equal(hs.get('playerStats'), null);
  assert.equal(hs.get('target'), null);
  assert.equal(hs.get('targetObjectId'), 0);
  assert.equal('extraTransient' in hs.getState(), false);
});

test('Phase 19: egm-design B1-B3/M1-M21, FSB/swim & UI XML/opcode leak regressions', async () => {
  // B1 & M4: loadParticleObjMeshAsync uses (type, data, usage), scale 0.01, indexType 32, and releases VB if IB fails
  const { loadParticleObjMeshAsync } = await import(modUrl('frontend/js/scene/EnvironmentWeatherController.js'));
  const calls = [];
  const freed = [];
  const fakeWasm = {
    loadCgfFromPakAsync: async (p, sc) => {
      calls.push({ fn: 'loadCgf', p, sc });
      return { vertices: new Float32Array(24), indices: new Uint32Array([0, 1, 2]) };
    }
  };
  const fakeBackend = {
    disposed: false,
    createBuffer: (type, data, usage) => {
      calls.push({ fn: 'createBuffer', type, isView: ArrayBuffer.isView(data), usage });
      return { tag: type };
    },
    deleteBuffer: (b) => freed.push(b)
  };
  const cache = new Map();
  const [mA, mB] = await Promise.all([
    loadParticleObjMeshAsync(fakeWasm, fakeBackend, cache, 'Effects\\Rock.cgf'),
    loadParticleObjMeshAsync(fakeWasm, fakeBackend, cache, 'effects/rock.cgf')
  ]);
  assert.equal(mA, mB, 'concurrent particle mesh requests coalesce');
  assert.equal(mA.indexType, 32);
  assert.equal(calls[0].sc, 0.01);
  assert.deepEqual(calls[1], { fn: 'createBuffer', type: 'vertex', isView: true, usage: 'static' });
  assert.deepEqual(calls[2], { fn: 'createBuffer', type: 'index', isView: true, usage: 'static' });
  const failBackend = { disposed: false, createBuffer: (t) => (t === 'vertex' ? { vb: 1 } : null), deleteBuffer: (b) => freed.push(b) };
  const failCache = new Map();
  const mFail = await loadParticleObjMeshAsync(fakeWasm, failBackend, failCache, 'effects/fail.cgf');
  assert.equal(mFail, null);
  assert.equal(freed.length, 1, 'vertex buffer freed when index buffer allocation fails');
  assert.equal(failCache.has('effects/fail.cgf'), false, 'transient failure is not permanently poisoned as null');

  // B2, B3, M5: WebGPU/WebGL2 lifetime, context-loss, and emissive blending contracts
  const wgpuRes = readSrc('frontend/js/ral/webgpu/WebGPUResources.js');
  const wgpuBack = readSrc('frontend/js/ral/WebGPUBackend.js');
  assert.ok(wgpuRes.includes('this.depthMsaaView = null;'), 'WebGPU nulls depthMsaaView on destroy');
  assert.ok(wgpuBack.includes('this.hdrMsaaView && this.hdrResolveView && this.depthMsaaView'), 'WebGPU HDR requires depthMsaaView');
  assert.ok(wgpuRes.includes('Math.max(matEmissive, lightEmissive)'), 'WebGPU does not silence lighting.emissiveStrength with finite 0.0');
  const wgl2Res = readSrc('frontend/js/ral/webgl2/WebGL2Resources.js');
  const wgl2Back = readSrc('frontend/js/ral/WebGL2Backend.js');
  assert.ok(wgl2Back.includes("'webglcontextlost'") && wgl2Back.includes("'webglcontextrestored'"), 'WebGL2 binds context loss handlers');
  assert.ok(wgl2Res.includes('Math.max(matEm, lightEm)'), 'WebGL2 does not silence lighting.emissiveStrength with finite 0.0');

  // FmodFsbDecoder FSB5 6ch LUT, XMA rejection & BASICHEADERS
  const f5 = new Uint8Array(60 + 8 + 32);
  const fdv = new DataView(f5.buffer);
  f5.set([0x46, 0x53, 0x42, 0x35]);
  fdv.setUint32(4, 1, true); fdv.setUint32(8, 1, true); fdv.setUint32(12, 8, true);
  fdv.setUint32(20, 32, true); fdv.setUint32(24, 2, true);
  fdv.setUint32(60, (8 << 1) | (2 << 5), true); fdv.setUint32(64, 2 << 2, true);
  const dec6 = decodeFmodFsbSubsound(f5, 0);
  assert.equal(dec6?.subsound?.channels, 6);
  assert.equal(dec6?.bytes?.byteLength, 44 + 24, 'PCM16 clamped to expectedSamples * channels');
  fdv.setUint32(24, 10, true);
  assert.equal(decodeFmodFsbSubsound(f5, 0), null, 'FSB5 codec 10 (XMA) rejected instead of treated as MP2');

  // M6: ExtendedPacketCodecs truncated frame rejection & multi-entry SM_MOTION action 5
  assert.equal(decodeSmTitleInfo(new Uint8Array([0, 0, 0, 0, 0, 6, 1, 0]), 5), null);
  assert.equal(decodeSmMotion(new Uint8Array([0, 0, 0, 0, 0, 7, 1, 0, 0]), 5), null);
  const mot5 = new Uint8Array([0, 0, 0, 0, 0, 5, 2, 0, 10, 0, 1, 11, 0, 2]);
  assert.equal(decodeSmMotion(mot5, 5)?.entries?.length, 2);

  // M10: RemoteCombatAnimHelper priority cast > hit and rAnim-only fallback
  const rMap = new Map([[77, {}]]);
  assert.equal(triggerRemoteCombatActionOnState({ _remoteAnimInstances: rMap }, 77, 'cast', 2.0, 1000), true);
  assert.equal(triggerRemoteCombatActionOnState({ _remoteAnimInstances: rMap }, 77, 'hit', 0.3, 1100), false, 'hit must not cancel active cast');
  assert.equal(resolveRemoteActionState(null, rMap.get(77), 1200, 'idle'), 'cast');

  // M11: HudStateStore deduplicates multi-key subscriber per patch
  const hs = new HudStateStore({}, { onError: () => {} });
  let multiCalls = 0;
  hs.subscribe(() => { multiCalls++; }, ['hp', 'mp', 'dp']);
  hs.patch({ hp: 10, mp: 20, dp: 30 });
  assert.equal(multiCalls, 1, 'multi-key listener fires once per patch');

  // Native UI XML names & zero leaked SM_/CM_ packet symbols in player text
  const vdllSrc = readSrc('frontend/js/ui/dialogs/VersionDllFeatureDialogs.js');
  const profSrc = readSrc('frontend/js/ui/dialogs/ProfileTabsRenderer.js');
  const wsdSrc = readSrc('frontend/js/ui/dialogs/WorldSystemDialogs.js');
  assert.ok(vdllSrc.includes('ui/game/battle_pass_dialog.xml'));
  assert.ok(vdllSrc.includes('ui/game/specialcraft_dialog.xml'));
  const stripComments = (s) => s.replace(/\/\/[^\n]*/g, '');
  assert.equal(/SM_DAEVAPASS_SYNC|SM_TITLE_INFO|CM_TITLE_SET|SM_MOTION|CM_MOTION|SM_BIND_POINT_INFO/.test(stripComments(vdllSrc + profSrc + wsdSrc)), false);

  // AnimState.SWIM & global waterLevel sampling
  const { AnimState, resolvePcCafCandidates } = await import(modUrl('frontend/js/scene/AnimationController.js'));
  assert.equal(AnimState.SWIM, 'SWIM');
  assert.ok(resolvePcCafCandidates('lf', AnimState.SWIM).some((p) => p.includes('lf_nidle_water_001_loop.caf')));
  const oceanCtx = { waterVolumes: [], worldStreamer: { levelInfo: { waterLevel: 120.5 } }, ...scenePhysicsMovementMethods };
  assert.equal(oceanCtx._sampleWaterSurfaceAt(500, 500), 120.5);

  // Android WebView origin & hardening guard
  const ktSrc = readSrc('android-webview/app/src/main/java/com/aionwebport/client/MainActivity.kt');
  assert.ok(ktSrc.includes('fun isAllowedOrigin(') && ktSrc.includes('request?.deny()'));
  assert.ok(ktSrc.includes('allowFileAccess = false') && ktSrc.includes('WeakReference'));

  // Wave 2: C++ CrySoundAion, CryPhysicsSceneAion, WasmExportsAnimPhysics & FmodFsbDecoder hardening
  const sndCpp = readSrc('engine/src/media/CrySoundAion.cpp');
  const physCpp = readSrc('engine/src/physics/CryPhysicsSceneAion.cpp');
  const expCpp = readSrc('engine/src/exports/WasmExportsAnimPhysics.cpp');
  assert.ok(sndCpp.includes('nextPos < static_cast<uint64_t>(pos)') && sndCpp.includes('OverlapsDecodedBuffer'));
  assert.ok(physCpp.includes('bRecalcBounds = 1') && physCpp.includes('pe_action_set_velocity') && physCpp.includes('oldEntId'));
  assert.ok(expCpp.includes('moveMode & 3') && readSrc('frontend/js/wasm/WasmPhysicsBridge.js').includes('(flags >> 4) & 3'));

  // Wave 3: Deferred WebGPU texture destroy, combat chat selfId gating, %num1 interpolation, NoShow Tab filter, DaevaPass real fields, smooth skin picker & Clérigo fixup
  const gpuResSrc = readSrc('frontend/js/ral/webgpu/WebGPUResources.js');
  const stgSrc = readSrc('frontend/js/app/StageTransitionController.js');
  const gphSrc = readSrc('frontend/js/net/protocol/GamePacketHandlers.js');
  const hkSrc = readSrc('frontend/js/ui/hud/InWorldHotkeyController.js');
  const custSrc = readSrc('frontend/js/ui/screens/CharCreateCustomizer.js');
  const mapSrc = readSrc('frontend/js/ui/MapRadarWidget.js');
  const tipSrc = readSrc('frontend/js/ui/XmlTooltipManager.js');
  assert.ok(gpuResSrc.includes('_pendingDestroyTextures') && gpuResSrc.includes('_destroyed'));
  assert.ok(stgSrc.includes('isSelfAtk') && stgSrc.includes('isSelfTgt'));
  assert.ok(gphSrc.includes('num|dic'));
  assert.ok(hkSrc.includes('isHiddenControllerNpc') && hkSrc.includes('noshow'));
  assert.ok(vdllSrc.includes('rw.passLevel') && vdllSrc.includes('m.eventId') && vdllSrc.includes('rw.basicItem1'));
  assert.equal(custSrc.includes('xn < 0.78'), false, 'Cor da pele skin picker must not have hard discontinuity at 0.78');
  assert.ok(mapSrc.includes('this.fullMapLevelName') && mapSrc.includes('hidePlayerMarker'));
  assert.ok(tipSrc.includes('suppressUntilPointerMove'));
  const { resolveBraStringtableFixup } = await import(modUrl('frontend/js/ui/l10n/BraStringtableFixups.js'));
  assert.equal(resolveBraStringtableFixup('STR_CLASS_NAME_PRIEST', 'BRA'), 'Clérigo');
  assert.equal(resolveBraStringtableFixup('STR_CLASS_NAME_PRIEST', 'MOB'), 'Clérigo');

  // Mobile HUD PT-BR dot formatting when cryUi.wasm.clientConfig resolves MOB -> BRA
  const { MobileHudLayoutController } = await import(modUrl('frontend/js/ui/mobile/MobileHudLayoutController.js'));
  const fakeHp = { style: { width: '' } }, fakeHpTxt = { textContent: '' }, fakeMp = { style: { width: '' } }, fakeMpTxt = { textContent: '' }, fakeLvl = { textContent: '' }, fakeExp = { textContent: '' };
  const mobCtrl = new MobileHudLayoutController({ wasm: { clientConfig: { activeLanguage: 'MOB', desktopBaseLanguage: 'BRA' } } });
  mobCtrl.root = {};
  mobCtrl._els = { hpFill: fakeHp, hpTxt: fakeHpTxt, mpFill: fakeMp, mpTxt: fakeMpTxt, lvlBadge: fakeLvl, expRing: fakeExp };
  mobCtrl.syncStats({ currentHp: 1435, maxHp: 1435, currentMp: 228, maxMp: 228, level: 1 });
  assert.equal(fakeHpTxt.textContent, '1.435/1.435');
});
