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
    const rawSlotRecords = [];
    const allTexLookups = new Set();
    const pushTexLookup = (tRef) => {
      const clean = String(tRef || '').trim().replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
      if (!clean) return;
      allTexLookups.add(clean);
      if (clean.includes('/mesh/')) allTexLookups.add(clean.replace('/mesh/', '/texture/'));
    };
    const pushWithCompanions = (rawTex) => {
      pushTexLookup(rawTex);
      const clean = String(rawTex || '').trim().replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
      if (clean.endsWith('.dds') && !/_(?:ddn|sp|illum|ilum|glow|aura|mask|matid)\.dds$/i.test(clean)) {
        const stem = clean.slice(0, -4);
        for (const suf of ['_ddn.dds', '_sp.dds', '_illum.dds', '_glow.dds', '_mask.dds']) pushTexLookup(stem + suf);
      }
    };

    // Pass 1 (synchronous C++ metadata & geometry copy): collect ALL texture references across ALL slots in one batch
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
      pushWithCompanions(diffuseTex);
      pushWithCompanions(s.diffuseOverride);
      for (const tRef of [normalTex, specularTex, emissiveTex]) {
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
        pushWithCompanions(sd); pushTexLookup(sn); pushTexLookup(ss); pushTexLookup(se);
        const ic = m._aion_anim_inst_slot_get_submesh_index_count(h, s.slot, si) >>> 0;
        if (ic === 0) continue;
        rawSubmeshes.push({
          firstIndex: m._aion_anim_inst_slot_get_submesh_first_index(h, s.slot, si) >>> 0,
          indexCount: ic,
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

      const skinned64 = (s64Ptr && s64Bytes === vertexCount * 64)
        ? new Uint8Array(m.HEAPU8.buffer, s64Ptr, s64Bytes).slice()
        : null;
      const vertices = vtxPtr
        ? new Float32Array(m.HEAPF32.buffer, vtxPtr, vertexCount * 8).slice()
        : new Float32Array(0);
      const morphCount = typeof m._aion_anim_inst_get_morph_count === 'function'
        ? (m._aion_anim_inst_get_morph_count(h, s.slot) >>> 0)
        : 0;

      rawSlotRecords.push({
        s,
        vertexCount,
        indexCount,
        skinned64,
        vertices,
        indices: new Uint32Array(m.HEAPU32.buffer, idxPtr, indexCount).slice(),
        bounds: [0, 1, 2, 3, 4, 5].map((i) => m._aion_anim_inst_slot_get_bound(h, s.slot, i)),
        morphCount,
        rootMat: {
          shaderName,
          diffuseTex,
          normalTex,
          specularTex,
          emissiveTex,
          specLevel: m._aion_anim_inst_slot_get_mtl_param(h, s.slot, 0),
          specShininess: m._aion_anim_inst_slot_get_mtl_param(h, s.slot, 1),
          selfIllum: m._aion_anim_inst_slot_get_mtl_param(h, s.slot, 2),
          twoSided: m._aion_anim_inst_slot_get_mtl_param(h, s.slot, 3) > 0.5,
          additive: m._aion_anim_inst_slot_get_mtl_param(h, s.slot, 4) > 0.5,
          opacity: m._aion_anim_inst_slot_get_mtl_param(h, s.slot, 5),
          alphaTest: m._aion_anim_inst_slot_get_mtl_param(h, s.slot, 6)
        },
        rawSubmeshes
      });
    }

    // Single batched PAK mount for EVERY texture across ALL slots (replaces 8 serial roundtrips)
    if (allTexLookups.size > 0) {
      await this.locateAndMountMissingPaks?.([...allTexLookups]);
    }
    const resolvedSlotDds = this.listEntries('.dds');

    // Pass 2 (concurrent across all slots & submeshes): decode all DDS bundles in parallel!
    const loadedSlots = await Promise.all(rawSlotRecords.map(async (rec) => {
      const { s, rootMat, rawSubmeshes } = rec;
      const [materialBundle, submeshes] = await Promise.all([
        this.loadMaterialBundleForMesh(
          { name: s.path, material: rootMat },
          s.diffuseOverride || null,
          resolvedSlotDds,
          true
        ),
        rawSubmeshes.length > 0
          ? Promise.all(rawSubmeshes.map(async (rs) => {
              const smBundle = await this.loadMaterialBundleForMesh(
                { name: s.path, material: rs.material },
                s.diffuseOverride || null,
                resolvedSlotDds,
                true
              );
              smBundle.twoSided = Boolean(rs.material.twoSided || smBundle.twoSided);
              smBundle.additive = Boolean(rs.material.additive || smBundle.additive);
              if (!smBundle.additive) smBundle.opacity = rs.material.opacity;
              smBundle.alphaTest = rs.material.alphaTest;
              return { firstIndex: rs.firstIndex, indexCount: rs.indexCount, materialBundle: smBundle };
            }))
          : Promise.resolve([])
      ]);
      materialBundle.twoSided = Boolean(rootMat.twoSided || materialBundle.twoSided);
      materialBundle.additive = Boolean(rootMat.additive || materialBundle.additive);
      if (!materialBundle.additive && Number.isFinite(rootMat.opacity) && rootMat.opacity > 0) materialBundle.opacity = rootMat.opacity;
      if (Number.isFinite(rootMat.alphaTest) && rootMat.alphaTest > 0) materialBundle.alphaTest = rootMat.alphaTest;

      return {
        slot: s.slot,
        instanceHandle: h,
        label: s.label || s.path,
        name: s.path,
        vertexCount: rec.vertexCount,
        indexCount: rec.indexCount,
        vertexStride: rec.skinned64 ? 64 : 32,
        skinned64: rec.skinned64,
        vertices: rec.vertices,
        indices: rec.indices,
        bounds: rec.bounds,
        morphCount: rec.morphCount,
        materialBundle,
        submeshes: submeshes.length > 0 ? submeshes : null
      };
    }));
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
      const skelDir = String(skeletonPath).replace(/\\/g, '/').replace(/\/[^/]+$/, '').toLowerCase();
      const rawCalHit = this.resolveCalClip(h, 'nidle_001')
        || this.resolveCalClip(h, 'nidle_002')
        || this.resolveCalClip(h, 'nidle')
        || this.resolveCalClip(h, 'idle_001')
        || this.resolveCalClip(h, 'idle')
        || this.resolveCalClip(h, 'stand')
        || this.resolveCalClip(h, 'wait')
        || this.resolveCalClip(h, 'cidle_001');
      if (rawCalHit) {
        const norm = String(rawCalHit).replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
        const calCands = [...new Set([
          norm.startsWith('objects/') ? norm : `objects/${norm}`,
          `${skelDir}/${norm.split('/').pop()}`,
          norm
        ])];
        await this.locateAndMountMissingPaks?.(calCands);
        for (const c of calCands) {
          if (await this.ensureEntryAvailable(c)) {
            activeCafPath = c;
            break;
          }
        }
      }
    }

    let cafOk = false;
    if (activeCafPath && await this.ensureEntryAvailable(activeCafPath)) {
      cafOk = Boolean(this._withCStr(activeCafPath, (p) =>
        m._aion_anim_inst_load_caf_from_pak(h, p, layer | 0, Number(blendSec) || 0.0, loop ? 1 : 0)
      ));
    }

    const validSlots = (Array.isArray(slots) ? slots : []).filter((s) => Boolean(s?.path));
    const slotAvail = await Promise.all(validSlots.map((s) => this.ensureEntryAvailable(s.path)));
    const okSpecSlots = [];
    for (let si = 0; si < validSlots.length; si++) {
      if (!slotAvail[si]) continue;
      const s = validSlots[si];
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
      let locateOk = true;
      try {
        await this.locateAndMountMissingPaks?.(list);
      } catch {
        locateOk = false;
      }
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
      let chosenIdx = -1;
      for (let i = 0; i < list.length; i++) {
        const cand = list[i];
        const hit = byLower.get(cand) || byBase.get(cand.split('/').pop()) || null;
        if (hit) {
          chosen = hit;
          chosenIdx = i;
          break;
        }
      }
      if (locateOk && (chosenIdx === 0 || (chosen && !/_nidle_001_loop\.caf$/i.test(chosen)))) {
        this._cafResolveCache.set(key, chosen);
      }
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

  findAnimBoneIndex(instanceHandle = 0, boneName = '') {
    if (!this.initialized || !boneName || typeof this.module?._aion_anim_inst_find_bone_index !== 'function') return -1;
    return this._withCStr(String(boneName), (bp) =>
      this.module._aion_anim_inst_find_bone_index(instanceHandle >>> 0, bp)
    );
  },

  setAnimBoneCustom(instanceHandle = 0, boneNameOrIdx, skinScale = [1, 1, 1], hierScale = [1, 1, 1], posOffset = [0, 0, 0]) {
    const m = this.module;
    if (!this.initialized || typeof m?._aion_anim_inst_set_bone_custom !== 'function') return false;
    const h = instanceHandle >>> 0;
    const idx = typeof boneNameOrIdx === 'number' ? (boneNameOrIdx | 0) : this.findAnimBoneIndex(h, boneNameOrIdx);
    if (idx < 0) return false;
    return Boolean(m._aion_anim_inst_set_bone_custom(
      h, idx,
      Number(skinScale?.[0]) || 1.0, Number(skinScale?.[1]) || 1.0, Number(skinScale?.[2]) || 1.0,
      Number(hierScale?.[0]) || 1.0, Number(hierScale?.[1]) || 1.0, Number(hierScale?.[2]) || 1.0,
      Number(posOffset?.[0]) || 0.0, Number(posOffset?.[1]) || 0.0, Number(posOffset?.[2]) || 0.0
    ));
  },

  clearAnimBoneCustoms(instanceHandle = 0) {
    if (!this.initialized || typeof this.module?._aion_anim_inst_clear_bone_customs !== 'function') return false;
    this.module._aion_anim_inst_clear_bone_customs(instanceHandle >>> 0);
    return true;
  },

  async loadSingleAnimSlotAsync(instanceHandle, slotSpec) {
    await this.init();
    const m = this.module;
    const h = instanceHandle >>> 0;
    if (!slotSpec?.path) return null;
    await this.locateAndMountMissingPaks?.([slotSpec.path]);
    if (!(await this.ensureEntryAvailable(slotSpec.path))) return null;
    const ok = this._withCStr(slotSpec.path, (p) =>
      m._aion_anim_inst_load_skinned_slot_from_pak(h, slotSpec.slot, p, slotSpec.scale ?? 0.01, slotSpec.rootOffsetY ?? 0.0)
    );
    if (!ok) return null;
    const slots = await this._extractAnimSlotBundlesAndGeometry(m, h, [slotSpec]);
    return slots[0] || null;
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
