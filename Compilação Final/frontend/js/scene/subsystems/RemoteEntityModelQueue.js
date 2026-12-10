// frontend/js/scene/subsystems/RemoteEntityModelQueue.js
// Bounded distance-prioritized async loader for remote NPC/PC GPU models with texture deduplication and CPU buffer release.

const MAX_CONCURRENT_REMOTE_MODELS = 2;
const MAX_REMOTE_MODEL_LOAD_DIST_SQ = 92.0 * 92.0;
const REFRESH_DEBOUNCE_MS = 90;

export function resolveSharedTextureKey(desc) {
  if (!desc || typeof desc !== 'object') return desc;
  const raw = desc.name || desc.path || desc.sourcePath || '';
  if (typeof raw === 'string' && raw.length > 0 && raw !== 'memory.dds') {
    return raw.replace(/\\/g, '/').toLowerCase();
  }
  return desc;
}

export function clearRemoteModelQueue(scene) {
  if (!scene) return;
  if (scene._remoteModelQueue) scene._remoteModelQueue.length = 0;
  if (scene._remoteModelQueuedKeys) scene._remoteModelQueuedKeys.clear();
  if (scene._remoteModelPending) scene._remoteModelPending.clear();
  if (scene._remoteRefreshTimer) {
    clearTimeout(scene._remoteRefreshTimer);
    scene._remoteRefreshTimer = null;
  }
  scene._remoteModelInFlight = 0;
  scene._remoteQueueEpoch = (scene._remoteQueueEpoch || 0) + 1;
}

function scheduleRemoteRefresh(scene) {
  if (!scene || scene._remoteRefreshTimer) return;
  scene._remoteRefreshTimer = setTimeout(() => {
    scene._remoteRefreshTimer = null;
    if (Array.isArray(scene._lastRemoteEntities) && scene._lastRemoteEntities.length > 0) {
      scene.setWasmRemoteEntities?.(scene._lastRemoteEntities);
    }
  }, REFRESH_DEBOUNCE_MS);
  if (scene._remoteRefreshTimer?.unref) scene._remoteRefreshTimer.unref();
}

function uploadResolvedEntityToGpu(scene, resolved) {
  const rawParts = Array.isArray(resolved?.parts)
    ? resolved.parts
    : (resolved?.mesh ? [resolved] : []);
  if (rawParts.length === 0 || !scene.backend) return null;

  if (!scene._remoteSharedTexCache) scene._remoteSharedTexCache = new Map();

  const upTex = (d) => {
    if (!d || typeof scene.backend.createRawTexture !== 'function') return null;
    const tKey = resolveSharedTextureKey(d);
    if (scene._remoteSharedTexCache.has(tKey)) return scene._remoteSharedTexCache.get(tKey);
    const created = scene.backend.createRawTexture(d);
    if (created) scene._remoteSharedTexCache.set(tKey, created);
    return created;
  };

  const upMat = (mDesc) => {
    const d = upTex(mDesc?.diffuse);
    const n = upTex(mDesc?.normal);
    const s = upTex(mDesc?.specular);
    const e = upTex(mDesc?.emissive);
    const t = mDesc?.tint || null;
    const tm = (t && (t.skin || t.hair || t.eye || t.lip || t.dye)) ? upTex(mDesc?.tintMask) : null;
    return {
      diffuse: d,
      gpuMaterial: (d || n || s || e)
        ? {
            diffuse: d || e,
            normal: n,
            specular: s,
            emissive: e,
            tintMask: tm,
            tintSkin: tm ? t.skin : null,
            tintHair: tm ? t.hair : null,
            tintEye: tm ? (t.eye || null) : null,
            tintLip: tm ? (t.lip || null) : null,
            tintDye: tm ? t.dye : null,
            shaderName: mDesc?.shaderName || '',
            specularLevel: mDesc?.specLevel ?? 0.32,
            shininess: mDesc?.specShininess ?? 36.0,
            emissiveStrength: mDesc?.selfIllum ?? 0.0
          }
        : null
    };
  };

  const uploadPart = (rp) => {
    if (!rp?.mesh?.indices || (!rp?.mesh?.vertices && !rp?.mesh?.vertices48 && !rp?.mesh?.skinned64)) return null;
    const use64 = Boolean(rp.mesh.skinned64 && rp.mesh.skinned64.byteLength > 0);
    const use48 = !use64 && Boolean(rp.mesh.vertices48 && rp.mesh.vertices48.byteLength > 0);
    const vBuf = use64 ? rp.mesh.skinned64 : (use48 ? rp.mesh.vertices48 : rp.mesh.vertices);
    const vCount = rp.mesh.vertexCount || Math.floor((rp.mesh.vertices?.length || 0) / 8);
    const gpuVertexBuffer = scene.backend.createBuffer('vertex', vBuf, 'static');
    const gpuIndexBuffer = scene.backend.createBuffer('index', rp.mesh.indices, 'static');
    const gpuMesh = {
      vertexCount: vCount,
      indexCount: rp.mesh.indices.length,
      indexType: 32,
      vertexStride: use64 ? 64 : (use48 ? 48 : 32),
      gpuVertexBuffer,
      gpuIndexBuffer
    };
    const md = rp.materialBundle || {};
    const mainMat = upMat(md);
    const srcSubmeshes = Array.isArray(rp.submeshes) && rp.submeshes.length > 0
      ? rp.submeshes
      : (Array.isArray(rp.mesh?.submeshes) && rp.mesh.submeshes.length > 0 ? rp.mesh.submeshes : null);
    const gpuSubmeshes = srcSubmeshes
      ? srcSubmeshes.map((sm) => {
          const smMb = sm.materialBundle || sm.material || md;
          const smUp = upMat(smMb);
          return {
            firstIndex: sm.firstIndex,
            indexCount: sm.indexCount,
            gpuTexture: smUp.diffuse || mainMat.diffuse,
            gpuMaterial: smUp.gpuMaterial || mainMat.gpuMaterial,
            shaderName: smMb?.shaderName || md.shaderName || 'Illum',
            selfIllum: Number.isFinite(smMb?.selfIllum) ? smMb.selfIllum : (md.selfIllum ?? 0.0),
            specLevel: Number.isFinite(smMb?.specLevel) ? smMb.specLevel : (md.specLevel ?? 0.32),
            specShininess: Number.isFinite(smMb?.specShininess) ? smMb.specShininess : (md.specShininess ?? 36.0),
            twoSided: smMb?.twoSided !== false,
            additive: Boolean(smMb?.additive),
            opacity: Number.isFinite(smMb?.opacity) ? smMb.opacity : (Number.isFinite(md.opacity) ? md.opacity : 1.0),
            alphaTest: smMb?.alphaTest ?? (md.alphaTest ?? 0.0)
          };
        })
      : null;
    return {
      gpuMesh,
      gpuTexture: mainMat.diffuse,
      gpuMaterial: mainMat.gpuMaterial,
      gpuSubmeshes,
      shaderName: md.shaderName || rp.mesh?.material?.shaderName || 'Illum',
      specLevel: md.specLevel ?? 0.32,
      specShininess: md.specShininess ?? 36.0,
      selfIllum: md.selfIllum ?? 0.0,
      twoSided: md.twoSided !== false,
      additive: Boolean(md.additive),
      opacity: Number.isFinite(md.opacity) ? md.opacity : 1.0,
      alphaTest: md.alphaTest ?? 0.0
    };
  };

  const uploadedParts = [];
  for (const rp of rawParts) {
    const up = uploadPart(rp);
    if (up) uploadedParts.push(up);
  }
  const uploadedAtts = [];
  for (const att of (resolved.attachments || [])) {
    const up = uploadPart(att);
    if (up) {
      uploadedAtts.push({
        ...up,
        name: att.meshPath || att.kind,
        kind: att.kind,
        boneName: att.boneName,
        activeBone: att.activeBone,
        sheathedBone: att.sheathedBone,
        isTransparent: Boolean(att.materialBundle?.isTransparent || up.additive || (Number.isFinite(up.opacity) && up.opacity < 0.999 && !(up.alphaTest > 0))),
        fxName: att.fxName || '',
        bladeFx: att.bladeFx || '',
        enchantLevel: Number(att.enchantLevel) || 0,
        twoSided: Boolean(att.materialBundle?.twoSided || att.kind === 'wing' || (att.materialBundle?.alphaTest || 0) > 0)
      });
    }
  }
  if (uploadedParts.length === 0) return null;
  return {
    parts: uploadedParts,
    attachments: uploadedAtts,
    isSkinned: Boolean(resolved.isSkinned),
    initialHandle: resolved.instanceHandle || 0,
    primaryClaimed: false,
    duration: resolved.duration || 2.0,
    initialPalette: resolved.bonePalette || null,
    animSpec: resolved.animSpec || null
  };
}

export function drainRemoteModelQueue(scene) {
  if (!scene || !scene.wasmClient?.resolveEntityMeshAsync || !scene.backend) return;
  if (scene._suspendLivingPhysics) return;
  if (!Array.isArray(scene._remoteModelQueue) || scene._remoteModelQueue.length === 0) return;

  scene._remoteModelInFlight = scene._remoteModelInFlight || 0;
  const epoch = scene._remoteQueueEpoch || 0;

  while (scene._remoteModelInFlight < MAX_CONCURRENT_REMOTE_MODELS && scene._remoteModelQueue.length > 0) {
    scene._remoteModelQueue.sort((a, b) => (a.distSq || 0) - (b.distSq || 0));
    const job = scene._remoteModelQueue.shift();
    if (!job) break;
    scene._remoteModelQueuedKeys?.delete(job.modelKey);
    if (scene._remoteModelGpuCache?.has(job.modelKey) || scene._remoteModelPending?.has(job.modelKey)) {
      continue;
    }

    scene._remoteModelPending.add(job.modelKey);
    scene._remoteModelInFlight++;

    scene.wasmClient.resolveEntityMeshAsync(job.ent).then((resolved) => {
      scene._remoteModelPending?.delete(job.modelKey);
      scene._remoteModelInFlight = Math.max(0, (scene._remoteModelInFlight || 1) - 1);
      // Drop CPU-side decoded mesh/texture copy immediately once handed to GPU cache
      scene.wasmClient?._entityMeshCache?.delete?.(job.modelKey);

      if ((scene._remoteQueueEpoch || 0) !== epoch) {
        if (resolved?.instanceHandle > 0) {
          scene.wasmClient?.destroyAnimInstance?.(resolved.instanceHandle);
        }
        return;
      }

      const cacheEntry = uploadResolvedEntityToGpu(scene, resolved);
      scene._remoteModelGpuCache?.set(job.modelKey, cacheEntry);
      if (cacheEntry) scheduleRemoteRefresh(scene);
      drainRemoteModelQueue(scene);
    }).catch(() => {
      scene._remoteModelPending?.delete(job.modelKey);
      scene._remoteModelInFlight = Math.max(0, (scene._remoteModelInFlight || 1) - 1);
      scene.wasmClient?._entityMeshCache?.delete?.(job.modelKey);
      if ((scene._remoteQueueEpoch || 0) === epoch) {
        scene._remoteModelGpuCache?.set(job.modelKey, null);
        drainRemoteModelQueue(scene);
      }
    });
  }
}

export function enqueueRemoteEntityModel(scene, modelKey, ent, distSq = 0) {
  if (!scene || !modelKey || !ent) return;
  if (distSq > MAX_REMOTE_MODEL_LOAD_DIST_SQ) return;
  if (scene._remoteModelGpuCache?.has(modelKey) || scene._remoteModelPending?.has(modelKey)) return;
  if (!scene._remoteModelQueue) scene._remoteModelQueue = [];
  if (!scene._remoteModelQueuedKeys) scene._remoteModelQueuedKeys = new Set();
  if (scene._remoteModelQueuedKeys.has(modelKey)) {
    const existing = scene._remoteModelQueue.find((j) => j.modelKey === modelKey);
    if (existing && distSq < existing.distSq) existing.distSq = distSq;
    return;
  }
  scene._remoteModelQueuedKeys.add(modelKey);
  scene._remoteModelQueue.push({ modelKey, ent, distSq });
  drainRemoteModelQueue(scene);
}
