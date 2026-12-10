// public/js/ral/ShaderVariantManager.js
// AION WEB ENGINE — CryEngine Shader Permutation & Variant Manager
// Maps authentic AION CryEngine shader names (Illum, Water, Vegetation, TemplBeamProc, Glass)
// and invalidates shader cache metadata automatically when sc_renew.dat version changes.

export const ShaderMode = {
  ILLUM: 0,
  WATER: 1,
  VEGETATION: 2,
  TEMPL_BEAM_PROC: 3,
  GLASS: 4,
  SKIN_SSS: 5,
  HAIR_ANISO: 6,
  TERRAIN_SPLAT: 7,
  LOGIN_WATER: 8
};

const SHADER_VERSION_LS_KEY = 'aion_shader_cache_renew_version';

export class ShaderVariantManager {
  constructor(options = {}) {
    this.storage = options.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    this.shaderCacheVersion = '';
    this.qualityTier = 'HIGH';
    this.variants = new Map();
    this.invalidations = 0;
    this.basePipelinesCompiled = 0;
    this.lastActiveShaderMode = ShaderMode.ILLUM;
  }

  syncScRenewVersion(version) {
    const cleanVer = String(version || '').trim();
    if (!cleanVer) return false;
    let prevStored = '';
    try {
      prevStored = String(this.storage?.getItem?.(SHADER_VERSION_LS_KEY) || '').trim();
    } catch {}
    const changed = (this.shaderCacheVersion && this.shaderCacheVersion !== cleanVer)
      || (prevStored && prevStored !== cleanVer);
    this.shaderCacheVersion = cleanVer;
    if (changed) {
      this.variants.clear();
      this.invalidations++;
    }
    try {
      this.storage?.setItem?.(SHADER_VERSION_LS_KEY, cleanVer);
    } catch {}
    return changed;
  }

  setQualityTier(tier = 'HIGH', scRenewVersion = null) {
    const normTier = String(tier || 'HIGH').toUpperCase();
    if (scRenewVersion) this.syncScRenewVersion(scRenewVersion);
    if (this.qualityTier !== normTier) {
      this.qualityTier = normTier;
    }
  }

  /**
   * Maps CryEngine AION material shader names to numeric shader mode IDs for GPU uniforms.
   */
  resolveShaderMode(shaderName = '', hints = null) {
    const raw = String(shaderName || '').toLowerCase();
    if (hints?.isTerrainArray) return ShaderMode.TERRAIN_SPLAT;
    if (raw.includes('login_water') || raw.includes('login.login_water') || raw.includes('login_mirror')) {
      return ShaderMode.LOGIN_WATER;
    }
    if (raw.includes('water') || raw.includes('ocean') || raw.includes('river')) return ShaderMode.WATER;
    if (raw.includes('vegetation') || raw.includes('leaves') || raw.includes('leaf') || raw.includes('foliage') || raw.includes('grass') || raw.includes('deform') || raw.includes('cloth') || raw.includes('flag') || raw.includes('banner')) {
      return ShaderMode.VEGETATION;
    }
    if (raw.includes('beam') || raw.includes('particle') || raw.includes('additive') || raw.includes('fx')) {
      return ShaderMode.TEMPL_BEAM_PROC;
    }
    if (raw.includes('glass') || raw.includes('crystal')) return ShaderMode.GLASS;
    if (hints?.hasHairTint || raw.includes('hair') || raw.includes('fur')) return ShaderMode.HAIR_ANISO;
    if (hints?.hasSkinTint || raw.includes('skin') || raw.includes('flesh')) return ShaderMode.SKIN_SSS;
    if (!raw || raw === 'illum') return ShaderMode.ILLUM;
    return ShaderMode.ILLUM;
  }

  /**
   * Resolves (and caches) a concrete shader permutation key for material & lighting flags.
   */
  getOrCreateVariant({
    shaderName = 'Illum',
    hasNormalMap = false,
    hasSpecularMap = false,
    hasEmissiveMap = false,
    unlitMode = 0,
    alphaTest = 0,
    transparent = false,
    hasSkinTint = false,
    hasHairTint = false,
    isTerrainArray = false
  } = {}) {
    const shaderMode = this.resolveShaderMode(shaderName, { hasSkinTint, hasHairTint, isTerrainArray });
    this.lastActiveShaderMode = shaderMode;
    const key = [
      this.shaderCacheVersion || '0',
      this.qualityTier,
      shaderMode,
      hasNormalMap ? 'N1' : 'N0',
      hasSpecularMap ? 'S1' : 'S0',
      hasEmissiveMap ? 'E1' : 'E0',
      unlitMode > 0 ? `U${Math.round(unlitMode)}` : 'U0',
      alphaTest > 0 ? 'A1' : 'A0',
      transparent ? 'T1' : 'T0'
    ].join(':');

    let variant = this.variants.get(key);
    if (!variant) {
      variant = {
        key,
        shaderName: String(shaderName || 'Illum'),
        shaderMode,
        qualityTier: this.qualityTier,
        hasNormalMap: Boolean(hasNormalMap),
        hasSpecularMap: Boolean(hasSpecularMap),
        hasEmissiveMap: Boolean(hasEmissiveMap),
        unlitMode: Number(unlitMode || 0),
        alphaTest: Number(alphaTest || 0),
        transparent: Boolean(transparent),
        uses: 0
      };
      this.variants.set(key, variant);
    }
    variant.uses++;
    return variant;
  }

  getStats() {
    return {
      shaderCacheVersion: this.shaderCacheVersion || '-',
      qualityTier: this.qualityTier,
      activeVariants: this.variants.size,
      basePipelinesCompiled: this.basePipelinesCompiled,
      invalidations: this.invalidations,
      lastActiveShaderMode: this.lastActiveShaderMode
    };
  }
}

export default ShaderVariantManager;
