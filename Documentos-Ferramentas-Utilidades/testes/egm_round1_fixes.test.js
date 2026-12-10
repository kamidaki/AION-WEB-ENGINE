import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, '../../Código Fonte - Aion Web Port');
const readSrc = (rel) => fs.readFileSync(path.join(APP_ROOT, rel), 'utf8');

test('EGM-01 & EGM-14: SceneLobbyFastSwap uses _uploadWasmItemListGpu, detaches before dispose, and uses wasmLocalCharScaleMul', () => {
  const src = readSrc('frontend/js/scene/subsystems/SceneLobbyFastSwap.js');
  assert.equal(src.includes('_uploadSceneItemGpu'), false, 'must not call nonexistent _uploadSceneItemGpu');
  assert.equal(src.includes('wasmCharHeightScale'), false, 'must not assign dead typo wasmCharHeightScale');
  assert.ok(src.includes('wasmLocalCharScaleMul = 1.0'), 'resets wasmLocalCharScaleMul');
  const detachIdx = src.indexOf('this.wasmSceneItems = kept;');
  const disposeIdx = src.indexOf('this._disposeSceneItemsGpu([oldPartner])');
  const uploadIdx = src.indexOf('this._uploadWasmItemListGpu(built)');
  assert.ok(detachIdx > 0 && disposeIdx > detachIdx && uploadIdx > disposeIdx, 'detaches old partner items before GPU disposal and batch upload');
});

test('EGM-02 & EGM-15: WasmCharacterEntityLoader preserves tint/cutout on slot swap and uses Classic 5.0 voice mapping', () => {
  const src = readSrc('frontend/js/wasm/WasmCharacterEntityLoader.js');
  assert.ok(src.includes('function applyCharacterCutoutPolicy('));
  assert.ok(src.includes('function applySlotTintAndCutout('));
  const swapStart = src.indexOf('swapCharacterPartSlotAsync(');
  assert.ok(swapStart > 0);
  const swapBody = src.slice(swapStart, swapStart + 4500);
  assert.ok(swapBody.includes('applySlotTintAndCutout('), 'swapCharacterPartSlotAsync reapplies tint & cutout policy');
  const voiceStart = src.indexOf('playVoicePreviewAsync(');
  assert.ok(voiceStart > 0);
  const voiceBody = src.slice(voiceStart, voiceStart + 1800);
  assert.match(voiceBody, /4:\s*'assassin'/);
  assert.match(voiceBody, /5:\s*'ranger'/);
  assert.match(voiceBody, /13:\s*'monk'/);
  assert.match(voiceBody, /16:\s*'striker'/);
  assert.match(voiceBody, /19:\s*'lumines'/);
  assert.match(voiceBody, /20:\s*'orchestrator'/);
});

test('EGM-03 & EGM-15: LobbyStageCache protects active handles and destroys overwritten handles', async () => {
  const { LobbyStageCache } = await import('../../Código Fonte - Aion Web Port/frontend/js/app/LobbyStageCache.js');
  const destroyed = [];
  const mockWasm = { destroyAnimInstance: (h) => destroyed.push(h) };
  const cache = new LobbyStageCache();
  cache._maxCharCache = 2;
  cache.setCharModel('k1', { skinned: { instanceHandle: 101 } }, mockWasm);
  cache.setCharModel('k2', { skinned: { instanceHandle: 102 } }, mockWasm);
  assert.equal(cache.isHandleCached(101), true);
  assert.equal(cache.isHandleCached(999), false);
  // Protect oldest entry handle 101 so k2 (102) is evicted instead
  cache.setCharModel('k3', { skinned: { instanceHandle: 103 } }, mockWasm, new Set([101]));
  assert.equal(cache.isHandleCached(101), true, 'protected live handle 101 remains cached');
  assert.equal(cache.isHandleCached(102), false, 'unprotected handle 102 evicted');
  assert.ok(destroyed.includes(102), 'evicted handle 102 destroyed');
  // Overwrite k3 with a new handle destroys previous handle 103
  cache.setCharModel('k3', { skinned: { instanceHandle: 104 } }, mockWasm, new Set([101]));
  assert.ok(destroyed.includes(103), 'overwritten handle 103 destroyed');

  const previewSrc = readSrc('frontend/js/app/LobbyPreviewController.js');
  assert.ok(previewSrc.includes('_getProtectedLobbyHandles'));
  assert.ok(previewSrc.includes('if (this._getProtectedLobbyHandles().has(h)) return;'));
  assert.ok(previewSrc.includes('_destroyTransientLobbyHandle'));
  const stageSrc = readSrc('frontend/js/app/StageTransitionController.js');
  assert.ok(stageSrc.includes('isHandleCached'));
});

test('EGM-04: SceneRemoteEntities disposes only removed local character items and uploads delta', () => {
  const src = readSrc('frontend/js/scene/subsystems/SceneRemoteEntities.js');
  const start = src.indexOf('async refreshLocalCharacterEquipmentAsync(');
  assert.ok(start > 0);
  const body = src.slice(start, start + 5000);
  assert.ok(body.includes('_disposeSceneItemsGpu?.([removedLocal])'));
  assert.ok(body.includes("if (typeof this._uploadWasmItemListGpu === 'function') this._uploadWasmItemListGpu(newLocalItems)"));
});

test('EGM-05: StageTransition curtain token capture and ServerSelect play-fail recovery', async () => {
  const { LoadingScreenManager } = await import('../../Código Fonte - Aion Web Port/frontend/js/ui/LoadingScreenManager.js');
  const src = readSrc('frontend/js/ui/LoadingScreenManager.js');
  assert.ok(src.includes('const expectedToken = token != null ? token : this._stageCurtainToken;'));
  assert.equal(typeof LoadingScreenManager, 'function');

  const serverSrc = readSrc('frontend/js/ui/screens/ServerSelectController.js');
  assert.ok(serverSrc.includes('_serverSelectRenderGen'));
  assert.ok(serverSrc.includes('cry-ui-btn-server-enter'));
  assert.ok(readSrc('frontend/js/ui/screens/CharSelectController.js').includes('onStageTransitionReady?.(transToken'));
  assert.ok(readSrc('frontend/js/ui/screens/CharCreateWizardController.js').includes('onStageTransitionReady?.(transToken'));
});

test('EGM-06 & EGM-07: Physics eviction resets _physEntityId = -1 and long same-map teleport guards physics', () => {
  const poolSrc = readSrc('frontend/js/scene/streaming/StreamingResourcePool.js');
  assert.ok(poolSrc.includes('list[i].inst._physEntityId = -1'));
  const loaderSrc = readSrc('frontend/js/scene/subsystems/SceneWasmLoader.js');
  const relocStart = loaderSrc.indexOf('relocateWithinCurrentWorld(');
  assert.ok(relocStart > 0);
  const relocBody = loaderSrc.slice(relocStart, relocStart + 2800);
  assert.ok(relocBody.includes('_sameMapRelocGen'));
  assert.ok(relocBody.includes('this.worldStreamer !== streamer || !this.wasmWorldOrigin'));
  assert.ok(relocBody.includes('_suspendLivingPhysics = true'));
  assert.ok(relocBody.includes('_suspendLivingPhysics = false'));
});

test('EGM-08: MobileControls audio unlock removes listeners once and closes probe AudioContext', () => {
  const src = readSrc('frontend/js/ui/MobileControls.js');
  assert.ok(src.includes('this._audioUnlocked'));
  assert.ok(src.includes('once: true'));
  assert.ok(src.includes('probe.close'));
});

test('EGM-09 & EGM-10: Mobile tap-to-world, Classic 5.0 tags, quickbar item trigger, bank pagination & lock', () => {
  const mobSrc = readSrc('frontend/js/ui/mobile/MobileHudLayoutController.js');
  assert.equal(mobSrc.includes('_handleCanvasWorldClick'), false);
  assert.ok(mobSrc.includes('sc.handleWorldClick('));
  assert.match(mobSrc, /13:\s*'REV'/);
  assert.match(mobSrc, /16:\s*'BRW'/);
  assert.match(mobSrc, /19:\s*'LUM'/);
  assert.match(mobSrc, /20:\s*'BRD'/);
  assert.match(mobSrc, /22:\s*'GNR'/);
  assert.match(mobSrc, /25:\s*'SLR'/);

  const hotSrc = readSrc('frontend/js/ui/hud/InWorldHotkeyController.js');
  assert.ok(hotSrc.includes("entry.type === 'item'"));
  assert.ok(hotSrc.includes('if (e.metaKey) return;'));
  const refreshStart = hotSrc.indexOf('_refreshQuickbarSlots()');
  const refreshHead = hotSrc.slice(refreshStart, refreshStart + 700);
  assert.ok(refreshHead.includes('_resolveQuickbarBankIndex(bi)'));

  const hudSrc = readSrc('frontend/js/ui/hud/InWorldHudController.js');
  assert.ok(hudSrc.includes('_resetInWorldHudState()'));
  assert.ok(hudSrc.includes('_resolveQuickbarBankIndex('));

  const invSrc = readSrc('frontend/js/ui/dialogs/InventoryInteractionController.js');
  assert.ok(invSrc.includes('_quickbarLocked'));
  assert.ok(invSrc.includes('_ctxMenuTimer'));

  const combatSrc = readSrc('frontend/js/ui/hud/InWorldCombatHud.js');
  assert.ok(combatSrc.includes('_mobileHud?.syncTarget?.(null)'));
});

test('EGM-12 & EGM-19: AionProtocolClient resets character state cleanly and packet handlers merge/scope', async () => {
  const { AionProtocolClient } = await import('../../Código Fonte - Aion Web Port/frontend/js/net/AionProtocolClient.js');
  const proto = new AionProtocolClient({ wasm: {} });
  proto.learnedSkills.set(100, { skillId: 100 });
  proto.inventoryItems.set(200, { objectId: 200, templateId: 162000001 });
  proto.activeQuests.set(300, { questId: 300 });
  proto.friends.set('Ally', { name: 'Ally' });
  proto.resetCharacterSessionState();
  assert.equal(proto.learnedSkills.size, 0);
  assert.equal(proto.inventoryItems.size, 0);
  assert.equal(proto.activeQuests.size, 0);
  assert.equal(proto.friends.size, 0);

  const pktSrc = readSrc('frontend/js/net/protocol/GamePacketHandlers.js');
  assert.ok(pktSrc.includes('const delTime = Number(ev.deletionTime || 0);'));
  assert.ok(pktSrc.includes('ev.isDelta === true'));
  assert.ok(pktSrc.includes('reset: true'));
  assert.ok(pktSrc.includes('insuficiente|insufficient|not enough|falta'));
  const loginSrc = readSrc('frontend/js/net/protocol/LoginProtocolHandler.js');
  assert.ok(loginSrc.includes('connectGame('));
  assert.ok(loginSrc.includes('.catch('));
});

test('EGM-13: WS-TCP proxy framing/backpressure, multi-language VFS pak cache, WS IP cap, SessionManager cap', async () => {
  const proxySrc = readSrc('frontend/js/net/AionProtocolClient.js') && readSrc('backend/AionWsTcpProxy.js');
  assert.ok(proxySrc.includes('WS_HIGH_WATER'));
  assert.ok(proxySrc.includes('Buffer.from(rxAcc.subarray(offset))'));
  assert.ok(proxySrc.includes('tcpBackpressured'));
  assert.ok(proxySrc.includes('1024'));
  const vfsSrc = readSrc('backend/ClientVfsService.js');
  assert.ok(vfsSrc.includes('pakCacheByLang'));
  const srvSrc = readSrc('backend/server.js');
  assert.ok(srvSrc.includes('AION_MAX_WS_PER_IP'));
  assert.ok(srvSrc.includes('__aionWsCountByIp'));

  const { SessionManager } = await import('../../Código Fonte - Aion Web Port/backend/SessionManager.js');
  const sm = new SessionManager();
  sm.maxDeviceRegistrySize = 3;
  for (let i = 0; i < 6; i++) {
    sm._generateDeviceId({ ip: `10.0.0.${i}`, userAgent: `UA-${i}`, fingerprint: `fp_device_${i}_abcdef` });
  }
  assert.ok(sm.deviceRegistry.size <= 3, `expected deviceRegistry <= 3, got ${sm.deviceRegistry.size}`);
});

test('EGM-17: WasmVfsBridge deduplicates concurrent entry slice fetches via _inFlightEntries with shared eviction hold', () => {
  const src = readSrc('frontend/js/wasm/WasmVfsBridge.js');
  assert.ok(src.includes('_inFlightEntries'));
  assert.ok(src.includes('_sharedEntryEvictHold'));
  assert.ok(src.includes('_vfsEpoch'));
  assert.ok(src.includes('_touchSharedEntryHold('));
  assert.ok(src.includes('_fetchAndCacheEntrySlice('));
});

test('EGM-18: WebGPU and WebGL2 shaders match on instanced foliage sway, terrain cover clamp, unlit gain, and emissive default', () => {
  const wgsl = readSrc('frontend/js/ral/shaders/WebGPUShaders.js');
  assert.ok(wgsl.includes('fn vs_instanced_32'));
  assert.ok(wgsl.includes('applyFoliageSway'));
  const glsl = readSrc('frontend/js/ral/shaders/WebGL2Shaders.js');
  const instIdx = glsl.indexOf('export const VS_INSTANCED_GLSL');
  assert.ok(instIdx > 0);
  assert.ok(glsl.slice(instIdx, instIdx + 1200).includes('swayAmp'), 'VS_INSTANCED_GLSL includes foliage wind sway');
  assert.ok(glsl.includes('max(uDiffuseGain, 1.0)'), 'WebGL2 unlit path applies uDiffuseGain');

  const wgpuRes = readSrc('frontend/js/ral/webgpu/WebGPUResources.js');
  const wglRes = readSrc('frontend/js/ral/webgl2/WebGL2Resources.js');
  const u58Idx = wgpuRes.indexOf('uData[58] =');
  assert.ok(u58Idx > 0);
  assert.equal(wgpuRes.slice(u58Idx, u58Idx + 260).includes('0.85'), false, 'WebGPU emissive fallback must not default to 0.85');
  assert.ok(wgpuRes.slice(u58Idx, u58Idx + 260).includes(': 0.0'));
  const wglEmIdx = wglRes.indexOf('uEmissiveStrength');
  assert.ok(wglEmIdx > 0);
  const wglEmLast = wglRes.lastIndexOf('uEmissiveStrength');
  assert.equal(wglRes.slice(wglEmLast, wglEmLast + 240).includes('0.85'), false, 'WebGL2 emissive fallback must not hardcode 0.85');
});

test('EGM-15, EGM-16 & EGM-20: Stat keys, heading offset, OPFS eviction, emotes, detect slider, fog restore, dialog onClose, mobile sheet drag', () => {
  const wizSrc = readSrc('frontend/js/ui/screens/CharCreateWizardController.js');
  // NCSoft client_strings_ui.xml intentionally maps STR_AGI -> Accuracy/Precisão and STR_DEX -> Agility/Agilidade (verified live step_116)
  assert.ok(wizSrc.includes("['class_attr_name_3', 'STR_AGI', 'Accuracy']"));
  assert.ok(wizSrc.includes("['class_attr_name_4', 'STR_DEX', 'Agility']"));
  assert.ok(wizSrc.includes('heightPercent:'));

  const custSrc = readSrc('frontend/js/ui/screens/CharCreateCustomizer.js');
  assert.ok(custSrc.includes('syncFallbackGenderLock'));
  assert.ok(custSrc.includes('bardVisible ? [20] : []'));

  const physSrc = readSrc('frontend/js/scene/subsystems/ScenePhysicsMovement.js');
  assert.ok(physSrc.includes('((Number(spawnEv.heading) || 0) * (Math.PI * 2.0)) / 120.0) + Math.PI * 0.5'));
  assert.ok(physSrc.includes('refreshFlyGaugeHud?.()?.canFly === false'));

  const cacheSrc = readSrc('frontend/js/storage/AssetCache.js');
  assert.ok(cacheSrc.includes('removeEntry(OpfsCache._safeKey(key))'));
  assert.ok(cacheSrc.includes('await this.opfs?.delete?.(item.key)'));

  const charDlg = readSrc('frontend/js/ui/dialogs/CharacterDialogs.js');
  assert.ok(charDlg.includes('sendEmotion?.(21, 0, emoId)'));
  assert.ok(charDlg.includes('this._combatStanceActive ? 38 : 39'));
  assert.ok(charDlg.includes('this._restingStanceActive ? 2 : 3'));

  const sysDlg = readSrc('frontend/js/ui/dialogs/WorldSystemDialogs.js');
  const detIdx = sysDlg.indexOf("item.name === 'detect'");
  assert.ok(sysDlg.slice(detIdx, detIdx + 520).includes('detectRecommendedGraphicsPreset(') && sysDlg.slice(detIdx, detIdx + 520).includes('qualSlider.value ='));

  const gfxSrc = readSrc('frontend/js/config/GraphicsProfileManager.js');
  assert.ok(gfxSrc.includes('_savedFogDensity'));

  const hostSrc = readSrc('frontend/js/ui/dialogs/DialogWindowHost.js');
  assert.ok(hostSrc.includes('notifyCloseOnce'));
  assert.ok(hostSrc.includes('rec._onClose()'));

  const primSrc = readSrc('frontend/js/ui/pak/PakStylePrimitives.js');
  assert.ok(primSrc.includes('aion-mob-sheet'));

  const cullSrc = readSrc('frontend/js/scene/VisibilityCuller.js');
  assert.ok(cullSrc.includes('!this.stats.occludersRasterized'));

  const radarSrc = readSrc('frontend/js/ui/MapRadarWidget.js');
  assert.ok(radarSrc.includes('_radarSpriteImages?.clear?.()'));

  const uiSrc = readSrc('frontend/js/ui/CryUiRenderer.js');
  assert.ok(uiSrc.includes('this._mobileHud?.destroy?.()'));

  const telSrc = readSrc('frontend/js/app/SettingsTelemetryController.js');
  assert.ok(telSrc.includes("getElementById('sheikah-telemetry-panel')"));
});
