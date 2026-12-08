// public/js/scene/CharacterLODManager.js
// Clean browser runtime port of Crysystem/ncsoft/CharacterLODManager
// Schedules skeletal animation cadence, skinned mesh LODs, and attachment culling by camera distance.

export class CharacterLODManager {
  constructor(options = {}) {
    this.enabled = options.enabled !== false;
    this.siegeMode = Boolean(options.siegeMode);
    this.maxVisibleChars = Math.max(10, Math.min(500, Number(options.maxVisibleChars) || (this.siegeMode ? 50 : 100)));
    this.nearDist = Number(options.nearDist) || (this.siegeMode ? 10.0 : 15.0);
    this.midDist = Number(options.midDist) || (this.siegeMode ? 25.0 : 35.0);
    this.farDist = Number(options.farDist) || (this.siegeMode ? 50.0 : 70.0);
  }

  setMaxVisibleCharacters(maxChars) {
    const clamped = Math.max(10, Math.min(500, Math.round(Number(maxChars) || 100)));
    this.maxVisibleChars = clamped;
  }

  setLODDistances(nearDist = 15.0, midDist = 35.0, farDist = 70.0) {
    this.nearDist = Math.max(1.0, Number(nearDist) || 15.0);
    this.midDist = Math.max(this.nearDist + 1.0, Number(midDist) || 35.0);
    this.farDist = Math.max(this.midDist + 1.0, Number(farDist) || 70.0);
  }

  setSiegeOptimization(enable) {
    this.siegeMode = Boolean(enable);
    if (this.siegeMode) {
      this.maxVisibleChars = 50;
      this.nearDist = 10.0;
      this.midDist = 25.0;
      this.farDist = 50.0;
    } else {
      this.maxVisibleChars = 100;
      this.nearDist = 15.0;
      this.midDist = 35.0;
      this.farDist = 70.0;
    }
  }

  /**
   * Computes LOD tier (0 = full 60Hz, 1 = mid 30Hz, 2 = far 12Hz, 3 = frozen/culled)
   * and attachment/shadow flags from distance to camera.
   */
  evaluateEntityLod(distanceMeters, { isLocalPlayer = false } = {}) {
    if (!this.enabled || isLocalPlayer) {
      return {
        lodTier: 0,
        animIntervalSec: 0.0,
        renderAttachments: true,
        castShadow: true,
        visible: true
      };
    }
    const d = Math.max(0.0, Number(distanceMeters) || 0.0);
    if (d <= this.nearDist) {
      return { lodTier: 0, animIntervalSec: 0.0, renderAttachments: true, castShadow: true, visible: true };
    }
    if (d <= this.midDist) {
      return { lodTier: 1, animIntervalSec: 1.0 / 30.0, renderAttachments: true, castShadow: true, visible: true };
    }
    if (d <= this.farDist) {
      return { lodTier: 2, animIntervalSec: 1.0 / 12.0, renderAttachments: !this.siegeMode, castShadow: false, visible: true };
    }
    return {
      lodTier: 3,
      animIntervalSec: 0.25,
      renderAttachments: false,
      castShadow: false,
      visible: d <= (this.farDist * 1.8)
    };
  }
}

export default CharacterLODManager;
