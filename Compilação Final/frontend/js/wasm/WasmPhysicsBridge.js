// frontend/js/wasm/WasmPhysicsBridge.js
// CryPhysics collision boxes/OBBs/TriMeshes, raycast, living player physics, spring-arm camera, pathing & skill chains.

export const wasmPhysicsMethods = {
  async loadBrushScene(virtualPath = 'brush.lst', worldScale = 0.08) {
    if (!this.initialized) return null;
    if (!(await this.ensureEntryAvailable(virtualPath))) return null;
    const m = this.module;
    const ok = this._withCStr(virtualPath, (p) => m._aion_scene_parse_brush_lst_from_pak(p, worldScale));
    if (!ok) return null;

    const geomCount = m._aion_scene_get_brush_geom_count();
    const geoms = [];
    for (let i = 0; i < geomCount; i++) {
      geoms.push(m.UTF8ToString(m._aion_scene_get_brush_geom_name(i)));
    }
    const instCount = m._aion_scene_get_brush_instance_count();
    const hasCollisionApi = typeof m._aion_scene_get_brush_instance_is_collision === 'function';
    const hasEventMaskApi = typeof m._aion_scene_get_brush_instance_event_mask === 'function';
    const instances = [];
    for (let i = 0; i < instCount; i++) {
      const ptr = m._aion_scene_get_brush_instance_matrix(i);
      const modelMatrix = ptr
        ? new Float32Array(m.HEAPF32.buffer, ptr, 16).slice()
        : new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
      instances.push({
        id: m._aion_scene_get_brush_instance_id(i),
        geomIndex: m._aion_scene_get_brush_instance_geom(i),
        isCollisionOnly: hasCollisionApi ? Boolean(m._aion_scene_get_brush_instance_is_collision(i)) : false,
        eventMask: hasEventMaskApi ? (m._aion_scene_get_brush_instance_event_mask(i) >>> 0) : 0,
        modelMatrix
      });
    }
    return { geoms, instances };
  },

  async loadObjectsLstScene(virtualPath = 'objects.lst', mapWorldSize = 3072.0) {
    if (!this.initialized || typeof this.module._aion_scene_parse_objects_lst_from_pak !== 'function') return null;
    if (!(await this.ensureEntryAvailable(virtualPath))) return null;
    const m = this.module;
    const ok = this._withCStr(virtualPath, (p) => m._aion_scene_parse_objects_lst_from_pak(p, mapWorldSize));
    if (!ok) return null;
    const count = m._aion_scene_get_object_count();
    const ptr = m._aion_scene_get_object_data_ptr();
    const records = (ptr && count > 0) ? new Float32Array(m.HEAPF32.buffer, ptr, count * 6).slice() : new Float32Array(0);
    return { count, records };
  },

  registerPhysicsTerrainAndEntities(entities = []) {
    if (!this.initialized) return { ok: false, entityIds: [], entityCount: 0 };
    const m = this.module;
    m._aion_phys_reset();
    const terrainOk = Boolean(m._aion_phys_register_last_terrain());
    const entityIds = [];
    for (const ent of entities) {
      const minB = ent.minBounds || [-0.5, 0, -0.5];
      const maxB = ent.maxBounds || [0.5, 2.0, 0.5];
      const assignedId = this._withCStr(ent.label || 'Entity', (lp) =>
        m._aion_phys_register_box(
          lp,
          minB[0], minB[1], minB[2],
          maxB[0], maxB[1], maxB[2],
          ent.preferredId ?? -1
        )
      );
      entityIds.push(assignedId);
    }
    return {
      ok: terrainOk || entityIds.length > 0,
      terrainOk,
      entityIds,
      entityCount: m._aion_phys_get_entity_count()
    };
  },

  registerPhysicsEntityBox(label, minBounds, maxBounds, preferredId = -1) {
    if (!this.initialized) return -1;
    const minB = minBounds || [-0.5, 0, -0.5];
    const maxB = maxBounds || [0.5, 2.0, 0.5];
    return this._withCStr(label || 'Entity', (lp) =>
      this.module._aion_phys_register_box(
        lp,
        minB[0], minB[1], minB[2],
        maxB[0], maxB[1], maxB[2],
        preferredId
      )
    );
  },

  updatePhysicsEntityBox(entityId, minBounds, maxBounds) {
    if (!this.initialized || entityId < 0) return false;
    return Boolean(this.module._aion_phys_update_box(
      entityId,
      minBounds[0], minBounds[1], minBounds[2],
      maxBounds[0], maxBounds[1], maxBounds[2]
    ));
  },

  raycastWorld(origin, dir, maxDist = 300.0) {
    if (!this.initialized || !origin || !dir) return { hit: false };
    const m = this.module;
    const hit = m._aion_phys_raycast(origin[0], origin[1], origin[2], dir[0], dir[1], dir[2], maxDist);
    if (!hit) return { hit: false };
    return {
      hit: true,
      entityId: m._aion_phys_get_hit_entity_id(),
      isTerrain: Boolean(m._aion_phys_get_hit_is_terrain()),
      distance: m._aion_phys_get_hit_distance(),
      hitPos: [m._aion_phys_get_hit_vec(0), m._aion_phys_get_hit_vec(1), m._aion_phys_get_hit_vec(2)],
      hitNormal: [m._aion_phys_get_hit_vec(3), m._aion_phys_get_hit_vec(4), m._aion_phys_get_hit_vec(5)],
      label: m.UTF8ToString(m._aion_phys_get_hit_label())
    };
  },

  getPhysicsEntityCount() {
    if (!this.initialized || typeof this.module._aion_phys_get_entity_count !== 'function') return 0;
    return this.module._aion_phys_get_entity_count() >>> 0;
  },

  registerPhysicsEntityObb(label, center, halfExtents, rot3x3ColMajor = null, preferredId = -1) {
    if (!this.initialized || typeof this.module._aion_phys_register_obb !== 'function') return -1;
    if (!center || !halfExtents) return -1;
    const m = this.module;
    let rotPtr = 0;
    if (rot3x3ColMajor && rot3x3ColMajor.length >= 9) {
      rotPtr = m._malloc(9 * 4);
      m.HEAPF32.set(rot3x3ColMajor instanceof Float32Array ? rot3x3ColMajor : new Float32Array(rot3x3ColMajor.slice(0, 9)), rotPtr >>> 2);
    }
    try {
      return this._withCStr(label || 'ObbEntity', (lp) =>
        m._aion_phys_register_obb(
          lp,
          Number(center[0]) || 0, Number(center[1]) || 0, Number(center[2]) || 0,
          Number(halfExtents[0]) || 0.5, Number(halfExtents[1]) || 0.5, Number(halfExtents[2]) || 0.5,
          rotPtr,
          preferredId
        )
      );
    } finally {
      if (rotPtr) m._free(rotPtr);
    }
  },

  registerPhysicsTriMesh(label, verticesStride3, indices, modelMatrix16 = null, preferredId = -1) {
    if (!this.initialized || typeof this.module._aion_phys_register_trimesh !== 'function') return -1;
    if (!verticesStride3 || !indices || verticesStride3.length < 9 || indices.length < 3) return -1;
    const m = this.module;
    const vCount = Math.floor(verticesStride3.length / 3);
    const iCount = indices.length;
    const vPtr = m._malloc(vCount * 3 * 4);
    const iPtr = m._malloc(iCount * 4);
    let mPtr = 0;
    try {
      const vArr = verticesStride3 instanceof Float32Array ? verticesStride3 : new Float32Array(verticesStride3);
      const iArr = indices instanceof Uint32Array ? indices : new Uint32Array(indices);
      m.HEAPF32.set(vArr.subarray(0, vCount * 3), vPtr >>> 2);
      m.HEAPU32.set(iArr, iPtr >>> 2);
      if (modelMatrix16 && modelMatrix16.length >= 16) {
        mPtr = m._malloc(16 * 4);
        const mArr = modelMatrix16 instanceof Float32Array ? modelMatrix16 : new Float32Array(modelMatrix16.slice(0, 16));
        m.HEAPF32.set(mArr, mPtr >>> 2);
      }
      return this._withCStr(label || 'TriMesh', (lp) =>
        m._aion_phys_register_trimesh(lp, vPtr, vCount, iPtr, iCount, mPtr, preferredId)
      );
    } finally {
      if (vPtr) m._free(vPtr);
      if (iPtr) m._free(iPtr);
      if (mPtr) m._free(mPtr);
    }
  },

  unregisterPhysicsEntity(entityId) {
    if (!this.initialized || entityId < 0 || typeof this.module._aion_phys_unregister_entity !== 'function') return false;
    return Boolean(this.module._aion_phys_unregister_entity(entityId));
  },

  createLivingPlayer(pos = [0, 0, 0], radius = 0.4, height = 1.8) {
    if (!this.initialized || typeof this.module._aion_phys_create_living !== 'function') return -1;
    return this.module._aion_phys_create_living(
      Number(pos[0]) || 0,
      Number(pos[1]) || 0,
      Number(pos[2]) || 0,
      Number(radius) || 0.4,
      Number(height) || 1.8
    );
  },

  hasLivingPlayer() {
    if (!this.initialized || typeof this.module._aion_phys_get_living_entity_id !== 'function') return false;
    return this.module._aion_phys_get_living_entity_id() >= 0;
  },

  setLivingPlayerPos(pos = [0, 0, 0], resetVelocity = true) {
    if (!this.initialized || typeof this.module._aion_phys_set_living_pos !== 'function') return false;
    return Boolean(this.module._aion_phys_set_living_pos(
      Number(pos[0]) || 0,
      Number(pos[1]) || 0,
      Number(pos[2]) || 0,
      resetVelocity ? 1 : 0
    ));
  },

  stepLivingPlayer(dt, wishVelOrX = [0, 0, 0], jumpOrY = 0, flyOrZ = 0, jumpOpt = 0, flyOpt = 0) {
    if (!this.initialized || typeof this.module._aion_phys_step_living !== 'function') return null;
    let wx = 0, wy = 0, wz = 0, jumpFlag = 0, flyMode = 0;
    if (Array.isArray(wishVelOrX) || ArrayBuffer.isView(wishVelOrX)) {
      wx = Number(wishVelOrX[0]) || 0;
      wy = Number(wishVelOrX[1]) || 0;
      wz = Number(wishVelOrX[2]) || 0;
      jumpFlag = jumpOrY | 0;
      flyMode = flyOrZ | 0;
    } else {
      wx = Number(wishVelOrX) || 0;
      wy = Number(jumpOrY) || 0;
      wz = Number(flyOrZ) || 0;
      jumpFlag = jumpOpt | 0;
      flyMode = flyOpt | 0;
    }
    const m = this.module;
    const ok = m._aion_phys_step_living(
      Number(dt) || 0,
      wx,
      wy,
      wz,
      jumpFlag,
      flyMode
    );
    if (!ok) return null;
    const flags = m._aion_phys_get_living_flags();
    return {
      active: Boolean(flags & 1),
      bFlying: Boolean(flags & 2),
      bOnStairs: Boolean(flags & 4),
      bInWater: Boolean(flags & 8),
      moveMode: (flags >> 4) & 3,
      entityId: m._aion_phys_get_living_entity_id(),
      pos: [m._aion_phys_get_living_vec(0), m._aion_phys_get_living_vec(1), m._aion_phys_get_living_vec(2)],
      vel: [m._aion_phys_get_living_vec(3), m._aion_phys_get_living_vec(4), m._aion_phys_get_living_vec(5)],
      groundNormal: [m._aion_phys_get_living_vec(6), m._aion_phys_get_living_vec(7), m._aion_phys_get_living_vec(8)],
      groundHeight: m._aion_phys_get_living_vec(9),
      camOffset: [m._aion_phys_get_living_vec(10), m._aion_phys_get_living_vec(11), m._aion_phys_get_living_vec(12)]
    };
  },

  computeCameraSpringArm(pivot = [0, 0, 0], camDir = [0, 0, 1], desiredDist = 8.5, opts = {}) {
    if (!this.initialized || typeof this.module._aion_phys_camera_spring_arm !== 'function') return null;
    const m = this.module;
    const ok = m._aion_phys_camera_spring_arm(
      Number(pivot[0]) || 0,
      Number(pivot[1]) || 0,
      Number(pivot[2]) || 0,
      Number(camDir[0]) || 0,
      Number(camDir[1]) || 0,
      Number(camDir[2]) || 1,
      Number(desiredDist) || 8.5,
      Number(opts.minDist ?? 0.6),
      Number(opts.radiusPad ?? 0.25),
      Number(opts.smoothAlpha ?? 0.2),
      opts.resetHistory ? 1 : 0
    );
    if (!ok) return null;
    const flags = m._aion_phys_get_cam_spring_flags();
    return {
      occluded: Boolean(flags & 1),
      cameraPos: [m._aion_phys_get_cam_spring_vec(0), m._aion_phys_get_cam_spring_vec(1), m._aion_phys_get_cam_spring_vec(2)],
      hitPos: [m._aion_phys_get_cam_spring_vec(3), m._aion_phys_get_cam_spring_vec(4), m._aion_phys_get_cam_spring_vec(5)],
      hitNormal: [m._aion_phys_get_cam_spring_vec(6), m._aion_phys_get_cam_spring_vec(7), m._aion_phys_get_cam_spring_vec(8)],
      resolvedDistance: m._aion_phys_get_cam_spring_vec(9),
      hitDistance: m._aion_phys_get_cam_spring_vec(10)
    };
  },

  pathReset() {
    if (this.initialized && typeof this.module._aion_path_reset === 'function') this.module._aion_path_reset();
  },

  pathLoadBinary(bytes) {
    if (!this.initialized || !bytes || typeof this.module._aion_path_load_binary !== 'function') return false;
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const m = this.module;
    const ptr = m._malloc(u8.byteLength);
    try {
      m.HEAPU8.set(u8, ptr);
      return Boolean(m._aion_path_load_binary(ptr, u8.byteLength >>> 0));
    } finally {
      m._free(ptr);
    }
  },

  pathLoadSeqBytes(seqName, bytes) {
    if (!this.initialized || !bytes || typeof this.module._aion_path_load_seq_bytes !== 'function') return false;
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const m = this.module;
    const ptr = m._malloc(u8.byteLength);
    try {
      m.HEAPU8.set(u8, ptr);
      return this._withCStr(String(seqName || 'flight.seq'), (np) => Boolean(m._aion_path_load_seq_bytes(np, ptr, u8.byteLength >>> 0)));
    } finally {
      m._free(ptr);
    }
  },

  async pathLoadSeqFromPakAsync(virtualPath) {
    if (!this.initialized || !virtualPath || typeof this.module._aion_path_load_seq_from_pak !== 'function') return false;
    if (!(await this.ensureEntryAvailable(virtualPath))) return false;
    return this._withCStr(virtualPath, (vp) => Boolean(this.module._aion_path_load_seq_from_pak(vp)));
  },

  pathGetSeqDuration() {
    if (!this.initialized || typeof this.module._aion_path_get_seq_duration !== 'function') return 0;
    return this.module._aion_path_get_seq_duration();
  },

  pathGetSeqKeyCount() {
    if (!this.initialized || typeof this.module._aion_path_get_seq_key_count !== 'function') return 0;
    return this.module._aion_path_get_seq_key_count() >>> 0;
  },

  pathClearObstacles() {
    if (this.initialized && typeof this.module._aion_path_clear_obstacles === 'function') {
      this.module._aion_path_clear_obstacles();
    }
  },

  pathAddObstacle(minVec3, maxVec3) {
    if (!this.initialized || typeof this.module._aion_path_add_obstacle !== 'function') return;
    this.module._aion_path_add_obstacle(
      Number(minVec3?.[0]) || 0, Number(minVec3?.[1]) || 0, Number(minVec3?.[2]) || 0,
      Number(maxVec3?.[0]) || 0, Number(maxVec3?.[1]) || 0, Number(maxVec3?.[2]) || 0
    );
  },

  pathEvalSeqAtTime(timeSec) {
    if (!this.initialized || typeof this.module._aion_path_eval_seq_json !== 'function') return null;
    return this._parseWasmJsonPtr(this.module._aion_path_eval_seq_json(Number(timeSec) || 0), null);
  },

  pathCheckLineOfSight(fromVec3, toVec3, stepSize = 0.5) {
    if (!this.initialized || typeof this.module._aion_path_check_los !== 'function') return true;
    return Boolean(
      this.module._aion_path_check_los(
        fromVec3[0], fromVec3[1], fromVec3[2],
        toVec3[0], toVec3[1], toVec3[2],
        Number(stepSize) || 0.5
      )
    );
  },

  pathFindDetour(startVec3, endVec3) {
    if (!this.initialized || typeof this.module._aion_path_find_detour_json !== 'function') return [];
    return this._parseWasmJsonPtr(
      this.module._aion_path_find_detour_json(startVec3[0], startVec3[1], startVec3[2], endVec3[0], endVec3[1], endVec3[2]),
      []
    ) || [];
  },

  chainReset() {
    if (this.initialized && typeof this.module._aion_chain_reset === 'function') this.module._aion_chain_reset();
  },

  chainAddEdge(preCategory, nextSkillId, nextName = '', reqLevel = 1, probPct = 100, timeWindowMs = 5000) {
    if (!this.initialized || !preCategory || typeof this.module._aion_chain_add_edge !== 'function') return false;
    return this._withCStr(String(preCategory), (pp) =>
      this._withCStr(String(nextName || ''), (np) =>
        Boolean(this.module._aion_chain_add_edge(pp, nextSkillId >>> 0, np, reqLevel >>> 0, probPct >>> 0, timeWindowMs >>> 0))
      )
    );
  },

  chainBuildFromCatalog() {
    if (!this.initialized || typeof this.module._aion_chain_build_from_catalog !== 'function') return 0;
    return this.module._aion_chain_build_from_catalog() >>> 0;
  },

  chainGetEdgeCount() {
    if (!this.initialized || typeof this.module._aion_chain_get_edge_count !== 'function') return 0;
    return this.module._aion_chain_get_edge_count() >>> 0;
  },

  chainQueryNext(triggerCatOrName, classId = 0, weaponType = 0) {
    if (!this.initialized || !triggerCatOrName || typeof this.module._aion_chain_query_next_json !== 'function') return [];
    return this._withCStr(String(triggerCatOrName), (tp) =>
      this._parseWasmJsonPtr(this.module._aion_chain_query_next_json(tp, classId >>> 0, weaponType >>> 0), [])
    ) || [];
  }

};
