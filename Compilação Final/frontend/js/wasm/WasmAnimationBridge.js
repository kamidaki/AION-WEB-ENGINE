// frontend/js/wasm/WasmAnimationBridge.js
// CryAnimation instance pool, .cal/.caf/.cga clip loading, bone palette evaluation & morph/skin64 views.

export const wasmAnimationMethods = {
  createAnimInstance() {
    if (!this.initialized || typeof this.module?._aion_anim_create_instance !== 'function') return 0;
    return this.module._aion_anim_create_instance() >>> 0;
  },

  destroyAnimInstance(instanceHandle) {
    const h = Number(instanceHandle) || 0;
    if (!this.initialized || h <= 0 || typeof this.module?._aion_anim_destroy_instance !== 'function') return false;
    return Boolean(this.module._aion_anim_destroy_instance(h >>> 0));
  },

  getActiveAnimInstanceCount() {
    if (!this.initialized || typeof this.module?._aion_anim_get_active_instance_count !== 'function') return 0;
    return this.module._aion_anim_get_active_instance_count() >>> 0;
  },

  async loadCalForInstance(instanceHandle = 0, calPath = null) {
    if (!this.initialized || !calPath || typeof this.module?._aion_anim_inst_load_cal_from_pak !== 'function') return 0;
    const h = instanceHandle >>> 0;
    const clean = String(calPath).trim().replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
    if (!clean) return 0;
    if (!(await this.ensureEntryAvailable(clean))) return 0;
    const ok = this._withCStr(clean, (p) => this.module._aion_anim_inst_load_cal_from_pak(h, p));
    return ok ? (this.module._aion_anim_inst_get_cal_count(h) >>> 0) : 0;
  },

  resolveCalClip(instanceHandle = 0, logicalName = '') {
    if (!this.initialized || !logicalName || typeof this.module?._aion_anim_inst_get_cal_clip !== 'function') return null;
    const h = instanceHandle >>> 0;
    const out = this._withCStr(String(logicalName), (p) => this.module.UTF8ToString(this.module._aion_anim_inst_get_cal_clip(h, p)));
    return out || null;
  },

  async _extractAnimSlotBundlesAndGeometry(m, handle, loadedSpecSlots) {
    const h = handle >>> 0;
    const loadedSlots = [];
    for (const s of loadedSpecSlots) {
      const vertexCount = m._aion_anim_inst_slot_get_vertex_count(h, s.slot);
      const indexCount = m._aion_anim_inst_slot_get_index_count(h, s.slot);
      const vtxPtr = m._aion_anim_inst_slot_get_vertices_ptr(h, s.slot);
      const idxPtr = m._aion_anim_inst_slot_get_indices_ptr(h, s.slot);
      const s64Bytes = typeof m._aion_anim_inst_slot_get_skinned64_bytes === 'function'
        ? m._aion_anim_inst_slot_get_skinned64_bytes(h, s.slot)
        : 0;
      const s64Ptr = s64Bytes > 0 && typeof m._aion_anim_inst_slot_get_skinned64_ptr === 'function'
        ? m._aion_anim_inst_slot_get_skinned64_ptr(h, s.slot)
        : 0;
      if (!idxPtr || vertexCount === 0 || indexCount === 0 || (!vtxPtr && !s64Ptr)) continue;

      const diffuseTex = m.UTF8ToString(m._aion_anim_inst_slot_get_texture(h, s.slot, 0));
      const normalTex = m.UTF8ToString(m._aion_anim_inst_slot_get_texture(h, s.slot, 1));
      const specularTex = m.UTF8ToString(m._aion_anim_inst_slot_get_texture(h, s.slot, 2));
      const emissiveTex = m.UTF8ToString(m._aion_anim_inst_slot_get_texture(h, s.slot, 3));
      const shaderName = m.UTF8ToString(m._aion_anim_inst_slot_get_texture(h, s.slot, 4));
      const texLookups = [];
      const pushTexLookup = (tRef) => {
        const clean = String(tRef || '').trim().replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
        if (!clean) return;
        texLookups.push(clean);
        if (clean.includes('/mesh/')) texLookups.push(clean.replace('/mesh/', '/texture/'));
      };
      for (const tRef of [diffuseTex, normalTex, specularTex, emissiveTex, s.diffuseOverride]) {
        pushTexLookup(tRef);
      }

      const submeshCount = typeof m._aion_anim_inst_slot_get_submesh_count === 'function'
        ? (m._aion_anim_inst_slot_get_submesh_count(h, s.slot) >>> 0)
        : 0;
      const rawSubmeshes = [];
      for (let si = 0; si < submeshCount; si++) {
        const sd = m.UTF8ToString(m._aion_anim_inst_slot_get_submesh_texture(h, s.slot, si, 0));
        const sn = m.UTF8ToString(m._aion_anim_inst_slot_get_submesh_texture(h, s.slot, si, 1));
        const ss = m.UTF8ToString(m._aion_anim_inst_slot_get_submesh_texture(h, s.slot, si, 2));
        const se = m.UTF8ToString(m._aion_anim_inst_slot_get_submesh_texture(h, s.slot, si, 3));
        const ssh = m.UTF8ToString(m._aion_anim_inst_slot_get_submesh_texture(h, s.slot, si, 4));
        pushTexLookup(sd); pushTexLookup(sn); pushTexLookup(ss); pushTexLookup(se);
        rawSubmeshes.push({
          firstIndex: m._aion_anim_inst_slot_get_submesh_first_index(h, s.slot, si) >>> 0,
          indexCount: m._aion_anim_inst_slot_get_submesh_index_count(h, s.slot, si) >>> 0,
          material: {
            shaderName: ssh,
            diffuseTex: sd,
            normalTex: sn,
            specularTex: ss,
            emissiveTex: se,
            specLevel: m._aion_anim_inst_slot_get_submesh_mtl_param(h, s.slot, si, 0),
            specShininess: m._aion_anim_inst_slot_get_submesh_mtl_param(h, s.slot, si, 1),
            selfIllum: m._aion_anim_inst_slot_get_submesh_mtl_param(h, s.slot, si, 2),
            twoSided: m._aion_anim_inst_slot_get_submesh_mtl_param(h, s.slot, si, 3) > 0.5,
            additive: m._aion_anim_inst_slot_get_submesh_mtl_param(h, s.slot, si, 4) > 0.5,
            opacity: m._aion_anim_inst_slot_get_submesh_mtl_param(h, s.slot, si, 5) || 1.0,
            alphaTest: m._aion_anim_inst_slot_get_submesh_mtl_param(h, s.slot, si, 6) || 0.0
          }
        });
      }

      if (texLookups.length > 0) {
        await this.locateAndMountMissingPaks?.([...new Set(texLookups)]);
      }
      const resolvedSlotDds = this.listEntries('.dds');
      const materialBundle = await this.loadMaterialBundleForMesh(
        {
          name: s.path,
          material: {
            shaderName,
            diffuseTex,
            normalTex,
            specularTex,
            emissiveTex,
            specLevel: m._aion_anim_inst_slot_get_mtl_param(h, s.slot, 0),
            specShininess: m._aion_anim_inst_slot_get_mtl_param(h, s.slot, 1),
            selfIllum: m._aion_anim_inst_slot_get_mtl_param(h, s.slot, 2)
          }
        },
        s.diffuseOverride || null,
        resolvedSlotDds,
        true
      );
      materialBundle.twoSided = m._aion_anim_inst_slot_get_mtl_param(h, s.slot, 3) > 0.5;
      materialBundle.additive = m._aion_anim_inst_slot_get_mtl_param(h, s.slot, 4) > 0.5;
      const rootOp = m._aion_anim_inst_slot_get_mtl_param(h, s.slot, 5);
      if (Number.isFinite(rootOp) && rootOp > 0) materialBundle.opacity = rootOp;
      const rootAt = m._aion_anim_inst_slot_get_mtl_param(h, s.slot, 6);
      if (Number.isFinite(rootAt) && rootAt > 0) materialBundle.alphaTest = rootAt;

      const submeshes = [];
      for (const rs of rawSubmeshes) {
        if (rs.indexCount === 0) continue;
        const smBundle = await this.loadMaterialBundleForMesh(
          { name: s.path, material: rs.material },
          s.diffuseOverride || null,
          resolvedSlotDds,
          true
        );
        smBundle.twoSided = rs.material.twoSided;
        smBundle.additive = rs.material.additive;
        smBundle.opacity = rs.material.opacity;
        smBundle.alphaTest = rs.material.alphaTest;
        submeshes.push({
          firstIndex: rs.firstIndex,
          indexCount: rs.indexCount,
          materialBundle: smBundle
        });
      }

      const skinned64 = (s64Ptr && s64Bytes === vertexCount * 64)
        ? new Uint8Array(m.HEAPU8.buffer, s64Ptr, s64Bytes).slice()
        : null;
      const vertices = vtxPtr
        ? new Float32Array(m.HEAPF32.buffer, vtxPtr, vertexCount * 8).slice()
        : new Float32Array(0);
      const morphCount = typeof m._aion_anim_inst_get_morph_count === 'function'
        ? (m._aion_anim_inst_get_morph_count(h, s.slot) >>> 0)
        : 0;

      loadedSlots.push({
        slot: s.slot,
        instanceHandle: h,
        label: s.label || s.path,
        name: s.path,
        vertexCount,
        indexCount,
        vertexStride: skinned64 ? 64 : 32,
        skinned64,
        vertices,
        indices: new Uint32Array(m.HEAPU32.buffer, idxPtr, indexCount).slice(),
        bounds: [0, 1, 2, 3, 4, 5].map((i) => m._aion_anim_inst_slot_get_bound(h, s.slot, i)),
        morphCount,
        materialBundle,
        submeshes: submeshes.length > 0 ? submeshes : null
      });
    }
    return loadedSlots;
  },

  async initAnimationSystem({
    skeletonPath = 'lf.cgf',
    cafPath = 'lf_nidle_001_loop.caf',
    calPath = null,
    slots = [],
    ddsEntries = null,
    instanceHandle = 0,
    useNewInstance = false,
    layer = 0,
    blendSec = 0.0,
    loop = true,
    cpuSkin = false
  } = {}) {
    await this.init();
    const m = this.module;
    const h = useNewInstance ? this.createAnimInstance() : (instanceHandle >>> 0);
    m._aion_anim_inst_reset(h);

    if (!(await this.ensureEntryAvailable(skeletonPath))) {
      if (useNewInstance && h > 0) this.destroyAnimInstance(h);
      return null;
    }
    const skelOk = this._withCStr(skeletonPath, (p) => m._aion_anim_inst_load_skeleton_from_pak(h, p));
    if (!skelOk) {
      if (useNewInstance && h > 0) this.destroyAnimInstance(h);
      return null;
    }

    const derivedCal = calPath || String(skeletonPath).replace(/\.cgf$/i, '.cal');
    const calCount = derivedCal ? await this.loadCalForInstance(h, derivedCal) : 0;

    let activeCafPath = cafPath;
    if ((!activeCafPath || !(await this.ensureEntryAvailable(activeCafPath))) && calCount > 0) {
      const fromCal = this.resolveCalClip(h, 'nidle') || this.resolveCalClip(h, 'idle');
      if (fromCal) activeCafPath = fromCal;
    }

    let cafOk = false;
    if (activeCafPath && await this.ensureEntryAvailable(activeCafPath)) {
      cafOk = Boolean(this._withCStr(activeCafPath, (p) =>
        m._aion_anim_inst_load_caf_from_pak(h, p, layer | 0, Number(blendSec) || 0.0, loop ? 1 : 0)
      ));
    }

    const okSpecSlots = [];
    for (const s of slots) {
      if (!s?.path) continue;
      if (!(await this.ensureEntryAvailable(s.path))) continue;
      const ok = this._withCStr(s.path, (p) =>
        m._aion_anim_inst_load_skinned_slot_from_pak(h, s.slot, p, s.scale ?? 0.01, s.rootOffsetY ?? 0.0)
      );
      if (ok) okSpecSlots.push(s);
    }
    if (okSpecSlots.length === 0) {
      if (useNewInstance && h > 0) this.destroyAnimInstance(h);
      return null;
    }

    m._aion_anim_inst_update(h, 0.0, cpuSkin ? 1 : 0);
    const loadedSlots = await this._extractAnimSlotBundlesAndGeometry(m, h, okSpecSlots);
    if (loadedSlots.length === 0) {
      if (useNewInstance && h > 0) this.destroyAnimInstance(h);
      return null;
    }

    const boneCount = m._aion_anim_inst_get_bone_count(h);
    const boneNames = [];
    for (let i = 0; i < boneCount; i++) {
      boneNames.push(m.UTF8ToString(m._aion_anim_inst_get_bone_name(h, i)));
    }

    return {
      instanceHandle: h,
      calCount,
      boneCount,
      controllerCount: m._aion_anim_inst_get_controller_count(h, layer | 0),
      duration: m._aion_anim_inst_get_duration(h, layer | 0),
      activeCaf: cafOk ? activeCafPath : '',
      boneNames,
      bonePalette: this.getInstanceBonePalette(h, true),
      slots: loadedSlots
    };
  },

  async loadCgaFromPakAsync(virtualPath, scale = 0.01, { instanceHandle = null } = {}) {
    await this.init();
    if (!virtualPath) return null;
    const clean = String(virtualPath).trim().replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
    if (!(await this.ensureEntryAvailable(clean))) return null;
    const m = this.module;
    const ownHandle = instanceHandle === null || instanceHandle === undefined;
    const h = ownHandle ? this.createAnimInstance() : (instanceHandle >>> 0);
    const ok = Boolean(this._withCStr(clean, (p) => m._aion_anim_inst_load_cga_from_pak(h, p, scale)));
    if (!ok) {
      if (ownHandle && h > 0) this.destroyAnimInstance(h);
      return null;
    }
    m._aion_anim_inst_update(h, 0.0, 0);
    const extracted = await this._extractAnimSlotBundlesAndGeometry(m, h, [{ slot: 0, path: clean, label: clean }]);
    const slot0 = extracted[0] || null;
    if (!slot0) {
      if (ownHandle && h > 0) this.destroyAnimInstance(h);
      return null;
    }
    return {
      ok: true,
      isCga: true,
      path: clean,
      instanceHandle: h,
      nodeCount: m._aion_anim_inst_get_bone_count(h) >>> 0,
      controllerCount: m._aion_anim_inst_get_controller_count(h, 0) >>> 0,
      duration: m._aion_anim_inst_get_duration(h, 0),
      bonePalette: this.getInstanceBonePalette(h, true),
      ...slot0
    };
  },

  async loadCafAnimation(virtualPath, { instanceHandle = 0, layer = 0, blendSec = 0.18, loop = true } = {}) {
    if (!this.initialized || !virtualPath) return { ok: false };
    const h = instanceHandle >>> 0;
    let resolved = virtualPath;
    if (typeof resolved === 'string' && !resolved.toLowerCase().endsWith('.caf')) {
      const fromCal = this.resolveCalClip(h, resolved);
      if (fromCal) resolved = fromCal;
    }
    if (!(await this.ensureEntryAvailable(resolved))) return { ok: false };
    const m = this.module;
    const ok = Boolean(this._withCStr(resolved, (p) =>
      m._aion_anim_inst_load_caf_from_pak(h, p, layer | 0, Number(blendSec) || 0.0, loop ? 1 : 0)
    ));
    if (ok) m._aion_anim_inst_update(h, 0.0, 0);
    return {
      ok,
      instanceHandle: h,
      layer: layer | 0,
      cafPath: resolved,
      controllerCount: m._aion_anim_inst_get_controller_count(h, layer | 0),
      duration: m._aion_anim_inst_get_duration(h, layer | 0)
    };
  },

  stopAnimationLayer(layer = 1, fadeOutSec = 0.15, instanceHandle = 0) {
    if (!this.initialized || typeof this.module?._aion_anim_inst_stop_layer !== 'function') return false;
    return Boolean(this.module._aion_anim_inst_stop_layer(instanceHandle >>> 0, layer | 0, Number(fadeOutSec) || 0.0));
  },

  async resolveAnimationClipAsync(cafCandidates, { fetch = false, instanceHandle = 0 } = {}) {
    await this.init();
    const h = instanceHandle >>> 0;
    const rawList = Array.isArray(cafCandidates) ? cafCandidates : [cafCandidates];
    const expanded = [];
    for (const entry of rawList) {
      const clean = String(entry || '').trim().replace(/\\/g, '/').toLowerCase();
      if (!clean) continue;
      if (!clean.endsWith('.caf') && h >= 0) {
        const calPath = this.resolveCalClip(h, clean);
        if (calPath) expanded.push(calPath.toLowerCase());
      }
      expanded.push(clean);
    }
    const list = [...new Set(expanded)].filter((s) => s.endsWith('.caf'));
    if (list.length === 0) return null;
    if (!this._cafResolveCache) this._cafResolveCache = new Map();
    const key = list.join('|');

    let chosen = this._cafResolveCache.get(key);
    if (chosen === undefined) {
      await this.locateAndMountMissingPaks?.(list);
      const allCafs = this.listEntries('.caf') || [];
      const byLower = new Map();
      const byBase = new Map();
      for (const c of allCafs) {
        const low = String(c).toLowerCase();
        byLower.set(low, c);
        const base = low.split('/').pop();
        if (base && !byBase.has(base)) byBase.set(base, c);
      }
      chosen = null;
      for (const cand of list) {
        chosen = byLower.get(cand) || byBase.get(cand.split('/').pop()) || null;
        if (chosen) break;
      }
      this._cafResolveCache.set(key, chosen);
    }
    if (chosen && fetch) await this.ensureEntryAvailable(chosen);
    return chosen;
  },

  async switchAnimationClipAsync(cafCandidates, options = {}) {
    const instanceHandle = options?.instanceHandle ?? 0;
    const chosen = await this.resolveAnimationClipAsync(cafCandidates, { instanceHandle });
    if (!chosen) return { ok: false };
    return this.loadCafAnimation(chosen, options);
  },


  updateAnimation(timeSec, options = {}) {
    if (!this.initialized) return false;
    const h = (options?.instanceHandle ?? 0) >>> 0;
    const advance = Boolean(options?.advance);
    const cpuSkin = options?.cpuSkin !== undefined ? Boolean(options.cpuSkin) : (h === 0 && options?.instanceHandle === undefined);
    const m = this.module;
    if (advance && typeof m._aion_anim_inst_advance === 'function') {
      return Boolean(m._aion_anim_inst_advance(h, timeSec, cpuSkin ? 1 : 0));
    }
    if (typeof m._aion_anim_inst_update === 'function') {
      return Boolean(m._aion_anim_inst_update(h, timeSec, cpuSkin ? 1 : 0));
    }
    return Boolean(m._aion_anim_update(timeSec));
  },

  getInstanceBonePalette(instanceHandle = 0, copy = true) {
    if (!this.initialized) return null;
    const m = this.module;
    if (typeof m._aion_anim_inst_get_bone_palette_ptr !== 'function') return null;
    const h = instanceHandle >>> 0;
    const ptr = m._aion_anim_inst_get_bone_palette_ptr(h);
    const nFloats = m._aion_anim_inst_get_bone_palette_floats(h) >>> 0;
    if (!ptr || nFloats === 0) return null;
    const view = new Float32Array(m.HEAPF32.buffer, ptr, nFloats);
    return copy ? view.slice() : view;
  },

  getInstanceBoneMatrix(instanceHandle = 0, boneName = '', outMat16 = null) {
    if (!this.initialized || !boneName) return null;
    const m = this.module;
    if (typeof m._aion_anim_inst_get_bone_matrix !== 'function') return null;
    if (!this._boneMatTmpPtr) this._boneMatTmpPtr = m._malloc(64);
    const ok = this._withCStr(String(boneName), (bp) =>
      m._aion_anim_inst_get_bone_matrix(instanceHandle >>> 0, bp, this._boneMatTmpPtr)
    );
    if (!ok) return null;
    const view = new Float32Array(m.HEAPF32.buffer, this._boneMatTmpPtr, 16);
    if (outMat16 && outMat16.length >= 16) {
      outMat16.set(view);
      return outMat16;
    }
    return view.slice();
  },

  setMorphWeight(morphName, weight, instanceHandle = 0) {
    if (!this.initialized || !morphName || typeof this.module?._aion_anim_inst_set_morph_weight !== 'function') return false;
    return Boolean(this._withCStr(String(morphName), (mp) =>
      this.module._aion_anim_inst_set_morph_weight(instanceHandle >>> 0, mp, Number(weight) || 0.0)
    ));
  },

  getSlotVerticesView(slot, instanceHandle = 0) {
    if (!this.initialized) return null;
    const m = this.module;
    const h = instanceHandle >>> 0;
    const vtxCount = typeof m._aion_anim_inst_slot_get_vertex_count === 'function'
      ? m._aion_anim_inst_slot_get_vertex_count(h, slot)
      : m._aion_anim_slot_get_vertex_count(slot);
    const ptr = typeof m._aion_anim_inst_slot_get_vertices_ptr === 'function'
      ? m._aion_anim_inst_slot_get_vertices_ptr(h, slot)
      : m._aion_anim_slot_get_vertices_ptr(slot);
    if (!ptr || vtxCount <= 0) return null;
    return new Float32Array(m.HEAPF32.buffer, ptr, vtxCount * 8);
  },

  getSlotSkinned64Data(slot, instanceHandle = 0) {
    if (!this.initialized) return null;
    const m = this.module;
    const h = instanceHandle >>> 0;
    if (typeof m._aion_anim_inst_slot_get_skinned64_ptr !== 'function') return null;
    const bytes = m._aion_anim_inst_slot_get_skinned64_bytes(h, slot) >>> 0;
    const ptr = m._aion_anim_inst_slot_get_skinned64_ptr(h, slot);
    if (!ptr || bytes === 0) return null;
    return new Uint8Array(m.HEAPU8.buffer, ptr, bytes).slice();
  },

  getSlotBounds(slot, instanceHandle = 0) {
    if (!this.initialized) return [0, 0, 0, 0, 0, 0];
    const m = this.module;
    const h = instanceHandle >>> 0;
    if (typeof m._aion_anim_inst_slot_get_bound === 'function') {
      return [0, 1, 2, 3, 4, 5].map((i) => m._aion_anim_inst_slot_get_bound(h, slot, i));
    }
    return [0, 1, 2, 3, 4, 5].map((i) => m._aion_anim_slot_get_bound(slot, i));
  }

  // ---------- Fase 3: CryPhysics + CryEntitySystem + brush.lst ----------
};
