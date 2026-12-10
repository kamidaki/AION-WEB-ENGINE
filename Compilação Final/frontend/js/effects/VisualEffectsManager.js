// frontend/js/effects/VisualEffectsManager.js
// Unified Global Visual Effects Manager for AION WEB ENGINE.
// Manages lifecycle, pooling, budgets, events, and WebGPU/WebGL2-compatible execution
// across ALL 4 domains: World, Objects, NPCs/Players (Entities), and UI.

import { VISUAL_EFFECTS_CATALOG, VFX_DOMAINS, VFX_PRIORITY } from './VisualEffectsCatalog.js';

export class VisualEffectsManager {
  constructor(options = {}) {
    this.scene = options.scene || null;
    this.backendType = options.backendType || 'webgpu';
    this.maxActiveTotal = Math.max(16, Number(options.maxActiveTotal) || 160);
    this.domainBudgets = {
      [VFX_DOMAINS.WORLD]: Number(options.worldBudget) || 32,
      [VFX_DOMAINS.OBJECT]: Number(options.objectBudget) || 32,
      [VFX_DOMAINS.ENTITY]: Number(options.entityBudget) || 64,
      [VFX_DOMAINS.UI]: Number(options.uiBudget) || 48
    };

    this.catalog = new Map(Object.entries(VISUAL_EFFECTS_CATALOG));
    this.active = new Map(); // handleId -> instance
    this.pool = []; // recycled instance shells (zero GC churn)
    this._seq = 1;
    this._listeners = new Map();
    this._stats = {
      spawned: 0,
      expired: 0,
      stopped: 0,
      evicted: 0,
      pooledReused: 0
    };
    if (this.scene) this.attachScene(this.scene);
  }

  attachScene(scene) {
    this.scene = scene || null;
    const rawName = String(scene?.backend?.name || scene?.backend?.type || '').toLowerCase();
    if (rawName.includes('webgl')) this.backendType = 'webgl2';
    else if (rawName.includes('webgpu')) this.backendType = 'webgpu';
  }

  registerPreset(id, preset) {
    if (!id || !preset || !preset.domain) return false;
    this.catalog.set(id, { id, priority: VFX_PRIORITY.NORMAL, backends: ['webgpu', 'webgl2'], ...preset });
    return true;
  }

  hasPreset(id) {
    return this.catalog.has(id);
  }

  on(eventName, handler) {
    if (!eventName || typeof handler !== 'function') return () => {};
    if (!this._listeners.has(eventName)) this._listeners.set(eventName, new Set());
    this._listeners.get(eventName).add(handler);
    return () => this._listeners.get(eventName)?.delete(handler);
  }

  _emit(eventName, payload) {
    const set = this._listeners.get(eventName);
    if (!set) return;
    for (const fn of set) {
      try { fn(payload); } catch {}
    }
  }

  _acquireShell() {
    if (this.pool.length > 0) {
      this._stats.pooledReused++;
      return this.pool.pop();
    }
    return {};
  }

  _releaseShell(inst) {
    inst.handle = '';
    inst.effectId = '';
    inst.domain = '';
    inst.ownerId = null;
    inst.element = null;
    inst.payload = null;
    inst.decalId = null;
    if (this.pool.length < 128) this.pool.push(inst);
  }

  _enforceBudget(domain, incomingPriority) {
    const domainCap = this.domainBudgets[domain] || 48;
    const countDomain = () => {
      let c = 0;
      for (const inst of this.active.values()) if (inst.domain === domain) c++;
      return c;
    };

    const evictLowest = (filterDomain = null) => {
      let victim = null;
      for (const inst of this.active.values()) {
        if (filterDomain && inst.domain !== filterDomain) continue;
        if (inst.priority > incomingPriority) continue;
        if (!victim || inst.priority < victim.priority || (inst.priority === victim.priority && inst.startedAt < victim.startedAt)) {
          victim = inst;
        }
      }
      if (!victim) return false;
      this.stop(victim.handle, 'budget_evict');
      this._stats.evicted++;
      this._emit('budget_evict', { evictedHandle: victim.handle, effectId: victim.effectId, domain: victim.domain });
      return true;
    };

    while (countDomain() >= domainCap) {
      if (!evictLowest(domain)) return false;
    }
    while (this.active.size >= this.maxActiveTotal) {
      if (!evictLowest(null)) return false;
    }
    return true;
  }

  spawn(effectId, payload = {}) {
    const preset = this.catalog.get(effectId);
    if (!preset) return null;

    const domain = payload.domain || preset.domain;
    const priority = Number(payload.priority ?? preset.priority ?? VFX_PRIORITY.NORMAL);
    if (!this._enforceBudget(domain, priority)) return null;

    // Optional single-instance deduplication per (ownerId + effectId)
    const ownerId = payload.ownerId ?? null;
    if (ownerId !== null && payload.replaceExisting !== false && preset.loop) {
      for (const existing of this.active.values()) {
        if (existing.ownerId === ownerId && existing.effectId === effectId) {
          this.stop(existing.handle, 'replaced');
        }
      }
    }

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const durationMs = Number(payload.durationMs ?? preset.durationMs ?? 0);
    const loop = payload.loop !== undefined ? Boolean(payload.loop) : Boolean(preset.loop);
    const handle = `vfx_${this._seq++}`;

    const inst = this._acquireShell();
    inst.handle = handle;
    inst.effectId = effectId;
    inst.domain = domain;
    inst.kind = preset.kind;
    inst.priority = priority;
    inst.loop = loop;
    inst.startedAt = now;
    inst.elapsedMs = 0;
    inst.durationMs = durationMs;
    inst.ownerId = ownerId;
    inst.element = payload.element || null;
    inst.payload = payload;
    inst.preset = preset;
    inst.decalId = null;

    this._activateInstance(inst);
    this.active.set(handle, inst);
    this._stats.spawned++;
    this._emit('spawn', { handle, effectId, domain, ownerId });
    return handle;
  }

  _activateInstance(inst) {
    const p = inst.preset;
    const pl = inst.payload || {};

    // 1. UI Domain: GPU-composited class trigger
    if (inst.domain === VFX_DOMAINS.UI && p.kind === 'css_class' && inst.element?.classList) {
      const cls = p.cssClass;
      if (cls) {
        inst.element.classList.remove(cls);
        // Trigger clean restart without throwing in headless mocks
        if (typeof inst.element.offsetWidth === 'number') void inst.element.offsetWidth;
        inst.element.classList.add(cls);
        if (!inst.loop && inst.durationMs > 0 && typeof setTimeout === 'function') {
          inst._uiTimer = setTimeout(() => this.stop(inst.handle, 'expired'), inst.durationMs + 20);
          if (inst._uiTimer?.unref) inst._uiTimer.unref();
        }
      }
      return;
    }

    // 2. Decal Domain (Target Runic Rings / Object Selection Pulses)
    if (p.kind === 'decal' && this.scene?.decalManager) {
      const pos = pl.position || [0, 0, 0];
      const decalId = pl.decalId || (inst.ownerId ? `vfx_decal_${inst.ownerId}_${inst.effectId}` : inst.handle);
      this.scene.decalManager.upsert?.(decalId, {
        x: Number(pos[0]) || 0,
        y: Number(pos[1]) || 0,
        z: Number(pos[2]) || 0,
        radius: Number(pl.radius ?? p.radius ?? 1.35),
        variant: p.decalVariant || 'target_runic',
        colorRgb: pl.colorRgb || p.colorRgb || [255, 42, 34],
        spinSpeed: Number(pl.spinSpeed ?? p.spinSpeed ?? 0.6),
        ttl: inst.loop ? 0 : (inst.durationMs / 1000)
      });
      inst.decalId = decalId;
      return;
    }

    // 3. Scrolling Combat Text (White Damage & Gold STUN Popups — AAion0035)
    if (p.kind === 'combat_text' && this.scene?.combatTextManager) {
      const pos = pl.position || [0, 2, 0];
      this.scene.combatTextManager.spawn?.({
        text: pl.text || '',
        x: Number(pos[0]) || 0,
        y: Number(pos[1]) || 2.0,
        z: Number(pos[2]) || 0,
        kind: pl.sctKind || p.sctKind || 'hit',
        driftJitter: Number(pl.driftJitter || 0)
      });
      return;
    }

    // 4. Entity State Effects (Hit Flash, Enchant Glow, Spawn/Despawn Fade)
    if (pl.entity && (p.kind === 'hit_flash' || p.kind === 'enchant_glow' || p.kind === 'fade_spawn' || p.kind === 'fade_despawn')) {
      if (!pl.entity.vfxState) pl.entity.vfxState = {};
      if (p.kind === 'hit_flash') {
        pl.entity.vfxState.hitFlashUntil = inst.startedAt + (inst.durationMs || 220);
        pl.entity.vfxState.hitFlashColor = pl.color || p.color;
      } else if (p.kind === 'enchant_glow') {
        pl.entity.vfxState.enchantGlow = { color: pl.color || p.color, emissive: pl.emissive ?? p.emissive ?? 1.6 };
      } else if (p.kind === 'fade_spawn') {
        pl.entity.vfxState.spawnFadeStart = inst.startedAt;
        pl.entity.vfxState.spawnFadeDuration = inst.durationMs || 420;
      }
    }

    // 5. Dynamic 3D Burst Particles via scene.vfxSystem (WebGPU & WebGL2 compatible)
    if (p.kind === 'particles' && this.scene?.vfxSystem?.spawnBurst) {
      this.scene.vfxSystem.spawnBurst({
        position: pl.position || [0, 1, 0],
        bucket: pl.bucket || p.bucket || 'gold',
        count: Number(pl.count ?? p.count ?? 12),
        radius: Number(pl.radius ?? p.radius ?? 1.2),
        size: Number(pl.size ?? p.size ?? 0.45),
        motion: pl.motion || p.motion || 'radial',
        durationSec: (inst.durationMs || 900) / 1000,
        color: pl.color || p.color || [1, 0.85, 0.45]
      });
    }
  }

  _deactivateInstance(inst) {
    if (inst._uiTimer) {
      clearTimeout(inst._uiTimer);
      inst._uiTimer = null;
    }
    if (inst.domain === VFX_DOMAINS.UI && inst.preset?.cssClass && inst.element?.classList) {
      inst.element.classList.remove(inst.preset.cssClass);
    }
    if (inst.decalId && this.scene?.decalManager?.remove) {
      this.scene.decalManager.remove(inst.decalId);
    }
    if (inst.payload?.entity?.vfxState && inst.preset?.kind === 'enchant_glow') {
      inst.payload.entity.vfxState.enchantGlow = null;
    }
  }

  stop(handle, reason = 'stopped') {
    const inst = this.active.get(handle);
    if (!inst) return false;
    this._deactivateInstance(inst);
    this.active.delete(handle);
    if (reason === 'expired') this._stats.expired++;
    else if (reason !== 'budget_evict') this._stats.stopped++;
    this._emit(reason === 'expired' ? 'expire' : 'stop', { handle, effectId: inst.effectId, domain: inst.domain, reason });
    this._releaseShell(inst);
    return true;
  }

  stopByOwner(ownerId, effectId = null) {
    let count = 0;
    for (const inst of [...this.active.values()]) {
      if (inst.ownerId !== ownerId) continue;
      if (effectId && inst.effectId !== effectId) continue;
      if (this.stop(inst.handle, 'owner_stopped')) count++;
    }
    return count;
  }

  clearDomain(domain) {
    let count = 0;
    for (const inst of [...this.active.values()]) {
      if (inst.domain === domain && this.stop(inst.handle, 'domain_cleared')) count++;
    }
    return count;
  }

  update(dtSeconds = 0.016) {
    const dtMs = Math.max(0, Number(dtSeconds) || 0) * 1000;
    for (const inst of [...this.active.values()]) {
      inst.elapsedMs += dtMs;
      if (!inst.loop && inst.durationMs > 0 && inst.elapsedMs >= inst.durationMs) {
        this.stop(inst.handle, 'expired');
      }
    }
  }

  getStats() {
    const byDomain = { world: 0, object: 0, entity: 0, ui: 0 };
    for (const inst of this.active.values()) {
      if (byDomain[inst.domain] !== undefined) byDomain[inst.domain]++;
    }
    return {
      backendType: this.backendType,
      catalogSize: this.catalog.size,
      activeTotal: this.active.size,
      activeByDomain: byDomain,
      poolSize: this.pool.length,
      ...this._stats
    };
  }

  dispose() {
    for (const handle of [...this.active.keys()]) {
      this.stop(handle, 'disposed');
    }
    this._listeners.clear();
    this.pool.length = 0;
  }
}
