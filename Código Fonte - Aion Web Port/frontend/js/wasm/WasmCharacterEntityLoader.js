// frontend/js/wasm/WasmCharacterEntityLoader.js
// Skinned PC/NPC mesh resolution, equipment attachment assembly, creation presets & voice previews.

import { resolvePcCode, resolvePcCafCandidates, AnimState } from '../scene/AnimationController.js';
import { aionColorToRgb, aionDyeColorToRgb, rgbToAionColor, decodeCustomPresetDetailHex } from './WasmAppearanceCodec.js';

function resolveItemMeshName(itemDef) {
  if (!itemDef) return '';
  const mc = String(itemDef.meshChange || '').trim();
  // In client_items.xml, mesh_change is often a boolean flag ("0"/"1") rather than a mesh filename
  return (mc && /[a-z_]/i.test(mc)) ? mc : String(itemDef.mesh || '').trim();
}

export const wasmCharacterEntityMethods = {
  async resolveCharacterAttachmentsAsync({
    code = 'lf',
    visibleItems = [],
    race = 0,
    gender = 1,
    classId = 1,
    scale = 0.01,
    animState = AnimState.IDLE
  } = {}) {
    await this.init();
    await this.ensureClientCatalogsAsync?.();
    const visList = Array.isArray(visibleItems) ? visibleItems.filter((x) => Number(x?.itemId) > 0) : [];
    const attachments = [];
    const racePrefix = Number(race) === 1 ? 'd' : 'l';
    const genderChar = Number(gender) === 0 ? 'm' : 'f';
    const effectiveCode = code || `${racePrefix}${genderChar}`;

    for (const vis of visList) {
      const itemDef = this.lookupItemById?.(vis.itemId);
      if (!itemDef) continue;
      const eqSlot = String(itemDef.equipmentSlots || '').toLowerCase();
      const wType = String(itemDef.weaponType || '').toLowerCase();
      const visSlot = Number(vis.slot) || 0;
      const rawMesh = resolveItemMeshName(itemDef);
      const cleanM = String(rawMesh || '').trim().replace(/\\/g, '/').replace(/^\/+/, '').replace(/\.cgf$/i, '').toLowerCase();
      if (!cleanM) continue;

      if (eqSlot.includes('wing') || visSlot === 32768) {
        const wingCands = [
          cleanM.includes('/') ? `${cleanM}.cgf` : `objects/pc/wing/${effectiveCode}${cleanM}.cgf`,
          `objects/pc/wing/${racePrefix}f${cleanM}.cgf`,
          `objects/pc/wing/df${cleanM}.cgf`,
          `objects/pc/wing/${cleanM}.cgf`
        ];
        await this.locateAndMountMissingPaks?.(wingCands);
        const wingEntries = new Set((this.listEntries('.cgf') || []).map((e) => e.toLowerCase()));
        const matchedWing = wingCands.find((c) => wingEntries.has(c.toLowerCase()));
        if (matchedWing) {
          const wingMesh = await this.loadCgfFromPakAsync(matchedWing, scale);
          if (wingMesh && wingMesh.vertexCount > 0) {
            const mtl = wingMesh.material || {};
            await this.locateAndMountMissingPaks?.([mtl.diffuseTex, mtl.normalTex, mtl.specularTex, mtl.emissiveTex].filter(Boolean));
            const materialBundle = await this.loadMaterialBundleForMesh(wingMesh, null, this.listEntries('.dds'), true);
            materialBundle.twoSided = true;
            attachments.push({
              kind: 'wing',
              boneName: 'Wing_bone',
              activeBone: 'Wing_bone',
              sheathedBone: 'Wing_bone',
              itemId: vis.itemId,
              meshPath: matchedWing,
              mesh: wingMesh,
              materialBundle,
              dyeColor: vis.color || 0
            });
          }
        }
        continue;
      }

      const isArmorOrAccessory = /head|torso|body|leg|glove|foot|shoulder|waist|ear|ring|neck|wing/.test(eqSlot);
      const isWeaponOrShield = !isArmorOrAccessory && (Boolean(wType) || /main|sub|shield/.test(eqSlot));
      if (!isWeaponOrShield) continue;

      const aType = String(itemDef.armorType || '').toLowerCase();
      const isShield = wType.includes('shield') || aType.includes('shield') || /(?:^|\/)(?:sh_|shield_)/i.test(cleanM);
      const isHarp = wType.includes('harp') || /(?:^|\/)ha_/i.test(cleanM);
      const isDualPairedMesh = wType.includes('2h_blade') || wType.includes('gauntlet');
      const isOffhand = visSlot === 2 || eqSlot === 'sub' || (eqSlot === 'main_or_sub' && attachments.some((a) => a.activeBone === 'Rhand_bone'));
      const isDaggerWaist = !isShield && !isHarp && (wType.includes('dagger') || /(?:^|\/)da_/i.test(cleanM));
      const isGunHip = !isShield && !isHarp && (wType.includes('gun') || /(?:^|\/)gu_/i.test(cleanM));
      const isCombatAnim = animState === AnimState.COMBAT_IDLE
        || animState === AnimState.ATTACK
        || animState === AnimState.CAST
        || animState === AnimState.CLASS_SHOWCASE;

      const pushLoadedAttachment = async (cands, kind, activeBone, sheathedBone) => {
        await this.locateAndMountMissingPaks?.(cands);
        const wpnEntries = new Set((this.listEntries('.cgf') || []).map((e) => e.toLowerCase()));
        const matched = cands.find((c) => wpnEntries.has(c.toLowerCase()));
        if (!matched) return false;
        const wpnMesh = await this.loadCgfFromPakAsync(matched, scale);
        if (!wpnMesh || wpnMesh.vertexCount <= 0) return false;
        const mtl = wpnMesh.material || {};
        await this.locateAndMountMissingPaks?.([mtl.diffuseTex, mtl.normalTex, mtl.specularTex, mtl.emissiveTex].filter(Boolean));
        const materialBundle = await this.loadMaterialBundleForMesh(wpnMesh, null, this.listEntries('.dds'), true);
        attachments.push({
          kind,
          weaponType: wType,
          boneName: isCombatAnim ? activeBone : sheathedBone,
          activeBone,
          sheathedBone,
          itemId: vis.itemId,
          meshPath: matched,
          mesh: wpnMesh,
          materialBundle,
          dyeColor: vis.color || 0
        });
        return true;
      };

      const basePrefix = cleanM.includes('/') ? cleanM : `objects/items/${cleanM}`;
      if (isHarp) {
        // Native harp_fix.h rules: Harp on Lhand_bone (sheathed Lback_bone), Stick on Rhand_bone (hidden when sheathed)
        await pushLoadedAttachment([`${basePrefix}.cgf`, `${cleanM}.cgf`], 'weapon', 'Lhand_bone', 'Lback_bone');
        await pushLoadedAttachment(
          [`${basePrefix}_stick.cgf`, 'objects/items/ha_test_stick.cgf'],
          'weapon',
          'Rhand_bone',
          ''
        );
        continue;
      }

      if (isDualPairedMesh) {
        // Native Classic 5.0 types 4 (gauntlet) & 8 (2h_blade): _r.cgf in Rhand_bone and _l.cgf in Lhand_bone
        if (!isOffhand) {
          await pushLoadedAttachment([`${basePrefix}_r.cgf`, `${basePrefix}.cgf`, `${cleanM}.cgf`], 'weapon', 'Rhand_bone', 'Rback_bone');
          const hasExplicitOffhand = visList.some((other) => other !== vis && (Number(other.slot) === 2));
          if (!hasExplicitOffhand) {
            await pushLoadedAttachment([`${basePrefix}_l.cgf`, `${basePrefix}.cgf`, `${cleanM}.cgf`], 'weapon', 'Lhand_bone', 'Lback_bone');
          }
        } else {
          await pushLoadedAttachment([`${basePrefix}_l.cgf`, `${basePrefix}.cgf`, `${cleanM}.cgf`], 'weapon', 'Lhand_bone', 'Lback_bone');
        }
        continue;
      }

      const activeBone = isShield ? 'Shield_bone' : (isOffhand ? 'Lhand_bone' : 'Rhand_bone');
      const sheathedBone = isShield
        ? 'Back_bone'
        : (isDaggerWaist
            ? (isOffhand ? 'Rwaist_bone' : 'Lwaist_bone')
            : (isGunHip
                ? (isOffhand ? 'Lhip_bone' : 'Rhip_bone')
                : (isOffhand ? 'Lback_bone' : 'Rback_bone')));
      await pushLoadedAttachment(
        cleanM.includes('/') ? [`${cleanM}.cgf`] : [`objects/items/${cleanM}.cgf`, `${cleanM}.cgf`],
        isShield ? 'shield' : 'weapon',
        activeBone,
        sheathedBone
      );
    }
    return attachments;
  },

  async loadSkinnedCharacterAsync({
    race = 0,
    gender = 1,
    classId = 1,
    visibleItems = [],
    animState = AnimState.IDLE,
    scale = 0.01,
    appearance = null,
    armorMode = null,
    armorSetOverride = null,
    instanceHandle = 0,
    useNewInstance = false,
    useGpuSkinning = true
  } = {}) {
    await this.init();
    await this.ensureClientCatalogsAsync?.();
    const code = resolvePcCode(race, gender);
    const meshDir = `objects/pc/${code}/mesh`;
    const skeletonPath = `${meshDir}/${code}.cgf`;
    const calPath = `${meshDir}/${code}.cal`;

    const heightNum = Number(appearance?.height);
    const heightMul = (Number.isFinite(heightNum) && heightNum >= 0.7 && heightNum <= 1.3) ? heightNum : 1.0;
    const effScale = scale * heightMul;
    const SLOT = {
      body: 0, head: 1, leg: 2, hand: 3, foot: 4, shoulder: 5, hair: 6,
      waist: 7, helmet: 8, earring: 9, cloth: 10, tail: 11, emblem: 12
    };
    const skinTint = aionColorToRgb(appearance?.skinRGB);
    const hairTint = aionColorToRgb(appearance?.hairRGB);
    const eyeTint = aionColorToRgb(appearance?.eyeRGB);
    const lipTint = aionColorToRgb(appearance?.lipRGB);
    const pad3 = (n) => String(Math.max(1, Number(n) || 1)).padStart(3, '0');

    const slotSpecs = [];
    const noMeshSlots = new Set();
    const visList = Array.isArray(visibleItems) ? visibleItems.filter((x) => Number(x?.itemId) > 0) : [];
    const addResolvedPart = (pathCandidate, slotIdx, dyeColor = 0) => {
      if (!pathCandidate) return;
      slotSpecs.push({
        slot: slotIdx,
        path: pathCandidate,
        scale: effScale,
        rootOffsetY: 0.0,
        diffuseOverride: null,
        tint: { skin: skinTint, hair: hairTint, eye: eyeTint, lip: lipTint, dye: aionDyeColorToRgb(dyeColor) }
      });
    };

    addResolvedPart(`${meshDir}/${code}${pad3(appearance?.face)}_head.cgf`, SLOT.head);
    addResolvedPart(`${meshDir}/${code}001_head.cgf`, SLOT.head);
    addResolvedPart(`${meshDir}/${code}${pad3(appearance?.hair)}_hair.cgf`, SLOT.hair);
    addResolvedPart(`${meshDir}/${code}001_hair.cgf`, SLOT.hair);
    for (const vis of visList) {
      const itemDef = this.lookupItemById?.(vis.itemId);
      const eqSlot = String(itemDef?.equipmentSlots || '').toLowerCase();
      if (eqSlot && !/head|torso|leg|glove|foot|shoulder|waist|ear/.test(eqSlot)) continue;
      const targetSlot = /ear/.test(eqSlot) ? SLOT.earring
        : /head/.test(eqSlot) ? SLOT.helmet
          : /torso|body/.test(eqSlot) ? SLOT.body
            : /leg/.test(eqSlot) ? SLOT.leg
              : /glove/.test(eqSlot) ? SLOT.hand
                : /foot/.test(eqSlot) ? SLOT.foot
                  : /shoulder/.test(eqSlot) ? SLOT.shoulder
                    : SLOT.waist;
      const meshName = resolveItemMeshName(itemDef);
      if (!meshName || /nomesh/i.test(String(itemDef?.name || ''))) {
        if (targetSlot !== SLOT.helmet) noMeshSlots.add(targetSlot);
        continue;
      }
      const cleanM = meshName.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\.cgf$/i, '').toLowerCase();
      if (!cleanM) continue;
      const fullPath = cleanM.includes('/')
        ? `${cleanM}.cgf`
        : `${meshDir}/${cleanM.startsWith(code) ? cleanM : code + cleanM}.cgf`;
      addResolvedPart(fullPath, targetSlot, vis.color);
    }

    const armorTag = armorMode === 'light' ? 'rb' : (armorMode === 'heavy' ? 'pl' : 'ch');
    const overrideSets = Array.isArray(armorSetOverride)
      ? armorSetOverride.filter(Boolean)
      : (armorSetOverride ? [String(armorSetOverride)] : []);
    const buildSetCandidates = (partSuffixes) => {
      const out = [];
      for (const prefix of overrideSets) {
        for (const suf of partSuffixes) out.push(`${meshDir}/${prefix}_${suf}.cgf`);
      }
      return out;
    };
    const fallbackStarter = [
      { slot: SLOT.body, paths: [...buildSetCandidates(['body']), `${meshDir}/${code}${armorTag}_a001_body.cgf`, `${meshDir}/${code}ch_a001_body.cgf`] },
      { slot: SLOT.leg, paths: [...buildSetCandidates(['leg', 'a_leg']), `${meshDir}/${code}${armorTag}_a001a_leg.cgf`, `${meshDir}/${code}${armorTag}_a001_leg.cgf`, `${meshDir}/${code}ch_a001a_leg.cgf`, `${meshDir}/${code}ch_a001_leg.cgf`] },
      { slot: SLOT.hand, paths: [...buildSetCandidates(['hand', 'handshort']), `${meshDir}/${code}${armorTag}_a001a_hand.cgf`, `${meshDir}/${code}${armorTag}_a001_hand.cgf`, `${meshDir}/${code}ch_a001a_hand.cgf`, `${meshDir}/${code}ch_a001_hand.cgf`] },
      { slot: SLOT.foot, paths: [...buildSetCandidates(['foot', 'footshort']), `${meshDir}/${code}${armorTag}_a001_foot.cgf`, `${meshDir}/${code}ch_a001_foot.cgf`] },
      ...(overrideSets.length > 0 ? [{ slot: SLOT.shoulder, paths: buildSetCandidates(['shoulder']) }] : [])
    ];
    for (const fb of fallbackStarter) {
      // Always append starter fallback paths AFTER equipped candidates so an unresolved equipped path
      // gracefully falls back to starter geometry instead of producing an invisible/hollow torso or limbs.
      if (!noMeshSlots.has(fb.slot)) {
        for (const p of fb.paths) {
          addResolvedPart(p, fb.slot);
        }
      }
    }

    const cafCandidates = resolvePcCafCandidates(code, animState, classId);
    const locateTargets = [
      skeletonPath,
      calPath,
      ...slotSpecs.map((s) => s.path),
      ...cafCandidates
    ];
    await this.locateAndMountMissingPaks?.(locateTargets);

    const exactEntryByLower = new Map();
    for (const e of (this.listEntries('.cgf') || [])) {
      const low = e.toLowerCase();
      if (!exactEntryByLower.has(low)) exactEntryByLower.set(low, e);
    }
    const dedupSlots = [];
    const filledSlots = new Set();
    for (const sp of slotSpecs) {
      if (filledSlots.has(sp.slot)) continue;
      const exactPath = exactEntryByLower.get(sp.path.toLowerCase());
      if (exactPath) {
        dedupSlots.push({ ...sp, path: exactPath });
        filledSlots.add(sp.slot);
      }
    }
    if (!exactEntryByLower.has(skeletonPath.toLowerCase()) || dedupSlots.length === 0) {
      return { ok: false, code, slots: [] };
    }

    const allCafSet = new Set((this.listEntries('.caf') || []).map((e) => e.toLowerCase()));
    const matchedCaf = cafCandidates.find((c) => allCafSet.has(c.toLowerCase())) || cafCandidates[0];

    const animRes = await this.initAnimationSystem({
      skeletonPath,
      cafPath: matchedCaf,
      calPath,
      slots: dedupSlots,
      instanceHandle,
      useNewInstance,
      cpuSkin: !useGpuSkinning
    });
    if (!animRes || !animRes.slots?.length) {
      return { ok: false, code, slots: [] };
    }
    const applyCharacterCutoutPolicy = (bundle, slotIdx, nameHint = '') => {
      if (!bundle) return;
      const curAlphaTest = Number(bundle.alphaTest) || 0;
      const hint = `${bundle.shaderName || ''} ${nameHint || ''}`;
      // BC1 (DXT1, bcFormat===2) opaque blocks always output alpha=1.0 and only output alpha=0.0 on
      // explicit 1-bit punch-through cutouts (eyelashes, skirt hems, collars, hair strands).
      // DXT5 (bcFormat===4) stores specular/tint masks in alpha, so only alpha-test when native aT > 0 or hair/cutout.
      const isBc1Diffuse = Number(bundle.diffuse?.bcFormat) === 2;
      const isExplicitCutout = (slotIdx === SLOT.hair)
        || curAlphaTest > 0
        || /hair|lash|feather|fringe|wing|leaf|alpha/i.test(hint);
      if (isExplicitCutout) {
        // Clamp BC1/hair cutout threshold to [0.36..0.46] so alpha=0 cutouts never punch Z-depth holes
        // and mipmapped hair strands retain full volume instead of eroding at high aT=0.70.
        bundle.alphaTest = Math.max(0.36, Math.min(0.46, curAlphaTest > 0 ? curAlphaTest : 0.40));
      } else if (isBc1Diffuse) {
        bundle.alphaTest = 0.36;
      } else {
        bundle.alphaTest = 0.0;
      }
      // Keep character clothes, armor skirts/sleeves/collars, helmets, hair & accessories double-sided globally
      // (both WebGPU and WebGL2 flip normals on backfaces) so thin-sheet parts never appear hollow!
      bundle.twoSided = true;
    };

    for (const sl of animRes.slots) {
      const spec = dedupSlots.find((s) => s.slot === sl.slot);
      const slotHint = sl.name || spec?.path || '';
      if (sl.materialBundle) {
        sl.materialBundle.tint = spec?.tint || null;
        applyCharacterCutoutPolicy(sl.materialBundle, sl.slot, slotHint);
      }
      if (Array.isArray(sl.submeshes)) {
        for (const sm of sl.submeshes) {
          if (!sm?.materialBundle) continue;
          sm.materialBundle.tint = spec?.tint || null;
          applyCharacterCutoutPolicy(sm.materialBundle, sl.slot, `${slotHint} ${sm.name || sm.materialName || ''}`);
        }
      }
    }

    const attachments = await this.resolveCharacterAttachmentsAsync({
      code,
      visibleItems: visList,
      race,
      gender,
      classId,
      scale: effScale,
      animState
    });

    return {
      ok: true,
      code,
      race: Number(race) || 0,
      gender: Number(gender ?? 1),
      classId: Number(classId) || 1,
      animState,
      attachments,
      ...animRes
    };
  },


  async loadCreateInfosAsync() {
    if (this._createInfosCache) return this._createInfosCache;
    await this.init();
    await this.locateAndMountMissingPaks?.(['ui/CreateInfos.xml', 'CreateInfos.xml', 'data/ui/CreateInfos.xml']);
    const xmlPath = (this.listEntries('.xml') || []).find((e) => /(?:^|\/)createinfos\.xml$/i.test(e)) || 'CreateInfos.xml';
    const dec = await this.decodeXmlFromPakAsync(xmlPath);

    const DEFAULT_HAIR = [[36, 28, 24], [85, 54, 51], [160, 120, 74], [222, 188, 126], [190, 90, 78], [130, 82, 130], [72, 114, 152], [95, 82, 112], [220, 224, 232], [255, 255, 255]];
    const DEFAULT_SKIN = [[240, 220, 215], [248, 218, 209], [238, 198, 193], [223, 196, 180], [204, 168, 146], [182, 144, 122], [156, 118, 98], [207, 219, 234], [176, 188, 210], [140, 148, 174]];
    const DEFAULT_EYE = [[76, 62, 52], [116, 92, 68], [68, 102, 136], [88, 138, 116], [148, 118, 64], [142, 78, 142], [178, 72, 82], [166, 130, 192], [110, 146, 198], [200, 192, 170]];
    const DEFAULT_LIP = [[181, 105, 105], [209, 132, 132], [232, 148, 156], [184, 72, 84], [146, 56, 66], [218, 142, 120], [236, 182, 170], [158, 152, 184], [138, 112, 142], [196, 98, 126]];

    const catalog = {};
    for (const code of ['lm', 'lf', 'dm', 'df']) {
      catalog[code] = {
        hairCount: (code === 'lf' || code === 'df') ? 62 : 50,
        faceCount: 31,
        feature1Count: 7,
        feature2Count: 14,
        bumpCount: 5,
        expressionCount: 7,
        voiceCount: 4,
        hairColors: DEFAULT_HAIR,
        skinColors: DEFAULT_SKIN,
        eyeColors: DEFAULT_EYE,
        lipColors: DEFAULT_LIP,
        bodyPresets: Array.from({ length: 10 }, (_, idx) => ({ desc: `Corpo ${idx + 1}`, preset: `${code}body${idx + 1}` }))
      };
    }

    const apps = dec?.tree?.children?.[0]?.children || [];
    for (const app of apps) {
      const nm = String(app.children?.find((c) => c.tag === 'name')?.text || '').trim().toLowerCase();
      const attrNode = app.children?.find((c) => c.tag === 'attr');
      if (!nm || !attrNode) continue;
      for (const rNode of (attrNode.children || [])) {
        const code = String(rNode.tag || '').toLowerCase();
        if (!catalog[code]) continue;
        const items = rNode.children || [];
        if (nm === 'hair') catalog[code].hairCount = Math.max(1, items.length);
        else if (nm === 'face') catalog[code].faceCount = Math.max(1, items.length);
        else if (nm === 'feature1') catalog[code].feature1Count = Math.max(1, items.length);
        else if (nm === 'feature2') catalog[code].feature2Count = Math.max(1, items.length);
        else if (nm === 'bump') catalog[code].bumpCount = Math.max(1, items.length);
        else if (nm === 'expression') catalog[code].expressionCount = Math.max(1, items.length);
        else if (nm === 'voice') catalog[code].voiceCount = Math.max(1, items.length);
        else if (nm === 'preset_body') {
          const bps = items.map((it) => ({
            desc: String(it.children?.find((c) => c.tag === 'desc')?.text || '').trim(),
            preset: String(it.children?.find((c) => c.tag === 'preset')?.text || '').trim()
          })).filter((b) => b.preset);
          if (bps.length > 0) catalog[code].bodyPresets = bps;
        }
        else if (['hair_color', 'skin_color', 'eye_color', 'lip_color'].includes(nm)) {
          const cols = items.map((it) => {
            const cText = it.children?.find((c) => c.tag === 'color')?.text || '';
            const parts = cText.split(',').map((s) => Number(s.trim()));
            return (parts.length >= 3 && parts.slice(0, 3).every(Number.isFinite))
              ? parts.slice(0, 3).map((v) => Math.max(0, Math.min(255, Math.round(v))))
              : null;
          }).filter(Boolean);
          if (cols.length > 0) {
            if (nm === 'hair_color') catalog[code].hairColors = cols;
            else if (nm === 'skin_color') catalog[code].skinColors = cols;
            else if (nm === 'eye_color') catalog[code].eyeColors = cols;
            else if (nm === 'lip_color') catalog[code].lipColors = cols;
          }
        }
      }
    }
    this._createInfosCache = catalog;
    return catalog;
  },

  async listFeaturedPresetsAsync(code = 'lf') {
    await this.init();
    await this.locateAndMountMissingPaks?.(['custompreset/FeaturedPresets.xml', 'FeaturedPresets.xml', 'ui/FeaturedPresets.xml']);
    const p = (this.listEntries('.xml') || []).find((e) => /(?:^|\/)featuredpresets\.xml$/i.test(e)) || 'FeaturedPresets.xml';
    const dec = await this.decodeXmlFromPakAsync(p);
    const raceNode = (dec?.tree?.children || []).find((c) => String(c.tag || '').toLowerCase() === String(code || 'lf').toLowerCase());
    if (!raceNode) return [];
    const out = [];
    for (const item of (raceNode.children || [])) {
      const widgetPreset = item.children?.find((c) => c.tag === 'widget_preset')?.text?.trim() || '';
      const preset = item.children?.find((c) => c.tag === 'Preset')?.text?.trim() || '';
      if (preset) out.push({ widgetPreset, preset });
    }
    return out;
  },

  async loadCustomPresetAsync(presetName = '') {
    const clean = String(presetName || '').trim().replace(/^preset_/i, '').replace(/\.xml$/i, '');
    if (!clean) return null;
    await this.init();
    const candidates = [
      `custompreset/preset_${clean}.xml`,
      `preset_${clean}.xml`,
      `custompreset/preset_${clean.toLowerCase()}.xml`,
      `preset_${clean.toLowerCase()}.xml`
    ];
    await this.locateAndMountMissingPaks?.(candidates);
    const xmls = this.listEntries('.xml') || [];
    const match = xmls.find((e) => new RegExp(`(?:^|/)preset_${clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.xml$`, 'i').test(e));
    if (!match) return null;
    const dec = await this.decodeXmlFromPakAsync(match);
    const cp = dec?.tree?.children?.[0];
    if (!cp) return null;
    const getText = (tag) => cp.children?.find((c) => c.tag === tag)?.text?.trim() || '';
    const parseColorInt = (str, fb) => rgbToAionColor(str, fb);
    const scaleF = Math.max(0.85, Math.min(1.15, Number(getText('scale')) || 1.0));
    return {
      name: getText('name') || clean,
      face: Math.max(1, (Number(getText('face_type')) || 0) + 1),
      hair: Math.max(1, (Number(getText('hair_type')) || 0) + 1),
      feature1: Number(getText('feat_type1')) || 0,
      feature2: Number(getText('feat_type2')) || 0,
      skinRGB: parseColorInt(getText('skin_color'), 0xFFB4C4DF),
      hairRGB: parseColorInt(getText('hair_color'), 0xFF20283A),
      eyeRGB: parseColorInt(getText('eye_color'), 0xFF886644),
      lipRGB: parseColorInt(getText('lip_color'), 0xFF6969B5),
      sliders: decodeCustomPresetDetailHex(getText('detail')),
      height: scaleF
    };
  },

  async playVoicePreviewAsync({ race = 0, gender = 1, classId = 1, voiceIdx = 0 } = {}) {
    await this.init();
    const gCode = Number(gender) === 0 ? 'm' : 'f';
    const rCode = Number(race) === 1 ? 'd' : 'l';
    const letter = ['a', 'b', 'c', 'd'][Math.max(0, Math.min(3, Number(voiceIdx) || 0))] || 'a';
    const clsFolder = Number(classId) === 2 || Number(classId) === 1 ? 'fighter'
      : Number(classId) === 5 ? 'assassin'
        : Number(classId) === 4 ? 'ranger'
          : Number(classId) === 7 || Number(classId) === 8 ? 'mage'
            : Number(classId) === 11 ? 'chanter'
              : Number(classId) === 10 ? 'cleric'
                : 'assassin';
    const cand = `sounds/voice/login/vlogin1_${clsFolder}_${gCode}${rCode}${letter}.ogg`;
    await this.locateAndMountMissingPaks?.([cand, 'sounds/voice/login/vlogin1_assassin_fla.ogg']);
    const oggs = (this.listEntries('.ogg') || []).filter((e) => /vlogin/i.test(e));
    const exact = oggs.find((e) => e.toLowerCase().endsWith(`vlogin1_${clsFolder}_${gCode}${rCode}${letter}.ogg`))
      || oggs.find((e) => e.toLowerCase().includes(`_${gCode}${rCode}${letter}.ogg`))
      || oggs.find((e) => e.toLowerCase().includes(`${gCode}${rCode}${letter}.ogg`))
      || oggs[0];
    if (!exact) return { ok: false, path: null };
    this.playSound2D(exact, 0.85, false);
    return { ok: true, path: exact };
  },


  async spawnLightweightAnimInstanceAsync({
    skeletonPath,
    calPath = null,
    cafPath = null,
    scale = 0.01
  } = {}) {
    if (!this.initialized || !this.module || !skeletonPath) return 0;
    const m = this.module;
    if (typeof m._aion_anim_create_instance !== 'function') return 0;
    if (!(await this.ensureEntryAvailable(skeletonPath))) return 0;
    const h = this.createAnimInstance();
    if (!h) return 0;
    const skelOk = this._withCStr(skeletonPath, (p) => m._aion_anim_inst_load_skeleton_from_pak(h, p));
    if (!skelOk) {
      this.destroyAnimInstance(h);
      return 0;
    }
    if (calPath) await this.loadCalForInstance(h, calPath);
    if (cafPath && await this.ensureEntryAvailable(cafPath)) {
      this._withCStr(cafPath, (p) => m._aion_anim_inst_load_caf_from_pak(h, p, 0, 0.0, 1));
    }
    // Scale hint is stored only when slots exist; ensure palette exists via update(0, cpuSkin=0)
    m._aion_anim_inst_update(h, 0.0, 0);
    return h;
  },

  async resolveEntityMeshAsync(ent) {
    if (!ent) return null;
    await this.ensureClientCatalogsAsync();
    if (!this._entityMeshCache) this._entityMeshCache = new Map();

    const isNpc = Boolean(ent.isNpc);
    const visItems = Array.isArray(ent.visibleItems) ? ent.visibleItems.filter((x) => Number(x?.itemId) > 0) : [];
    const equipSig = visItems.map((x) => `${x.slot}:${x.itemId}:${x.color || 0}`).sort().join(',');
    const app = ent.appearance || null;
    const appSig = app ? `${app.skinRGB || 0}_${app.hairRGB || 0}_${app.face || 0}_${app.hair || 0}` : '';
    const cacheKey = isNpc
      ? `npc_${ent.templateId || 0}`
      : `pc_${ent.race || 0}_${ent.gender || 0}_${appSig}_${equipSig}`;
    if (this._entityMeshCache.has(cacheKey)) {
      return this._entityMeshCache.get(cacheKey);
    }

    const parts = [];
    let isSkinned = false;
    let instanceHandle = 0;
    let duration = 0;
    let bonePalette = null;
    let animSpec = null;
    let attachments = [];
    const hasRealWasmAnim = Boolean(
      this.module &&
      typeof this.module._aion_anim_create_instance === 'function' &&
      (this.listEntries?.('.cgf') || []).length > 0
    );

    if (isNpc && ent.templateId) {
      await this.ensureItemAndNpcCatalogsAsync?.();
      const npc = this.lookupNpcById(ent.templateId);
      const modelScale = 0.01 * ((Number(npc?.scale) || 100) / 100.0);
      if (npc && npc.dir && npc.mesh) {
        const cleanDir = npc.dir.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').toLowerCase();
        const meshLower = npc.mesh.toLowerCase();
        const leafDir = cleanDir.split('/').pop();
        const candidates = [
          `objects/${cleanDir}/${meshLower}.cgf`,
          `objects/${cleanDir}/mesh/${meshLower}.cgf`,
          `objects/npc/${leafDir}/${meshLower}.cgf`
        ];
        await this.locateAndMountMissingPaks?.(candidates);

        if (hasRealWasmAnim) {
          const cgfEntries = new Set((this.listEntries('.cgf') || []).map((e) => e.toLowerCase()));
          const matchedCgf = candidates.find((c) => cgfEntries.has(c.toLowerCase()));
          if (matchedCgf) {
            const baseDir = matchedCgf.replace(/\/[^/]+$/, '');
            const calCand = matchedCgf.replace(/\.cgf$/i, '.cal');
            const cafCands = [
              `${baseDir}/${meshLower}_nidle_001_loop.caf`,
              `${baseDir}/${meshLower}_nidle_001.caf`,
              `${baseDir}/${meshLower}_nidle.caf`,
              `${baseDir}/${meshLower}_cidle_001_loop.caf`,
              `${baseDir}/${meshLower}_cidle.caf`,
              `${meshLower}_nidle_001_loop.caf`,
              `${meshLower}_nidle.caf`
            ];
            await this.locateAndMountMissingPaks?.([calCand, ...cafCands]);
            const animRes = await this.initAnimationSystem({
              skeletonPath: matchedCgf,
              calPath: calCand,
              cafPath: cafCands[0],
              slots: [{ slot: 0, path: matchedCgf, scale: modelScale, rootOffsetY: 0.0 }],
              useNewInstance: true,
              cpuSkin: false
            });
            if (animRes && animRes.slots?.length > 0 && animRes.boneCount > 0) {
              isSkinned = true;
              instanceHandle = animRes.instanceHandle;
              duration = animRes.duration || 2.0;
              bonePalette = animRes.bonePalette || null;
              animSpec = {
                isNpc: true,
                baseDir,
                meshLower,
                skeletonPath: matchedCgf,
                calPath: calCand,
                cafPath: animRes.activeCaf || cafCands[0],
                cafCandidates: cafCands,
                scale: modelScale
              };
              for (const sl of animRes.slots) {
                const normalizeNpcBundle = (mb) => {
                  if (!mb) return;
                  const aT = Number(mb.alphaTest) || 0;
                  const isBc1 = Number(mb.diffuse?.bcFormat) === 2;
                  if (aT > 0) mb.alphaTest = Math.max(0.36, Math.min(0.46, aT));
                  else if (isBc1) mb.alphaTest = 0.36;
                  mb.twoSided = true;
                };
                normalizeNpcBundle(sl.materialBundle);
                if (Array.isArray(sl.submeshes)) {
                  for (const sm of sl.submeshes) normalizeNpcBundle(sm?.materialBundle);
                }
                parts.push({
                  mesh: {
                    name: sl.name,
                    vertexCount: sl.vertexCount,
                    indexCount: sl.indexCount,
                    vertexStride: sl.vertexStride || 64,
                    skinned64: sl.skinned64,
                    vertices: sl.vertices,
                    indices: sl.indices,
                    bounds: sl.bounds
                  },
                  materialBundle: sl.materialBundle,
                  submeshes: sl.submeshes || null,
                  path: sl.name,
                  slotIndex: sl.slot,
                  isSkinned: true
                });
              }
            }
          }
        }

        if (parts.length === 0) {
          for (const cgfPath of candidates) {
            const m = await this.loadCgfFromPakAsync(cgfPath, modelScale);
            if (m && m.vertices && m.indices && m.vertexCount > 0) {
              const materialBundle = await this.loadMaterialBundleForMesh(m, null, null);
              parts.push({ mesh: m, materialBundle, path: cgfPath });
              break;
            }
          }
        }
      }
      if (parts.length === 0 && npc?.pcType) {
        const pt = String(npc.pcType).toLowerCase();
        const npcRace = pt.includes('dark') ? 1 : 0;
        const npcGender = pt.endsWith('_f') || pt.includes('female') ? 1 : 0;
        const parseCsvRgb = (s) => rgbToAionColor(s, 0);
        const slotBitMap = { main: 1, sub: 2, head: 4, torso: 8, glove: 16, foot: 32, shoulder: 2048, leg: 4096, wing: 32768 };
        const npcVisItems = [];
        for (const [eqKey, eqName] of Object.entries(npc.equipments || {})) {
          if (!eqName) continue;
          const itemDef = this.lookupItemByName?.(eqName);
          if (itemDef?.id) {
            npcVisItems.push({ slot: slotBitMap[eqKey] || 0, itemId: itemDef.id, color: 0 });
          }
        }
        const npcApp = {
          face: Number(npc.faceType) || 1,
          hair: Number(npc.hairType) || 1,
          skinRGB: parseCsvRgb(npc.faceColor),
          hairRGB: parseCsvRgb(npc.hairColor)
        };
        const skinned = await this.loadSkinnedCharacterAsync({
          race: npcRace,
          gender: npcGender,
          classId: 1,
          visibleItems: npcVisItems,
          animState: AnimState.IDLE,
          scale: modelScale,
          appearance: npcApp,
          useNewInstance: true,
          useGpuSkinning: true
        });
        if (skinned && skinned.ok && skinned.slots?.length > 0) {
          const code = skinned.code || resolvePcCode(npcRace, npcGender);
          isSkinned = true;
          instanceHandle = skinned.instanceHandle;
          duration = skinned.duration || 2.0;
          bonePalette = skinned.bonePalette || null;
          attachments = skinned.attachments || [];
          animSpec = {
            skeletonPath: `objects/pc/${code}/mesh/${code}.cgf`,
            calPath: `objects/pc/${code}/mesh/${code}.cal`,
            cafPath: skinned.activeCaf || '',
            code,
            classId: 1,
            scale: modelScale
          };
          for (const sl of skinned.slots) {
            parts.push({
              mesh: {
                name: sl.name,
                vertexCount: sl.vertexCount,
                indexCount: sl.indexCount,
                vertexStride: sl.vertexStride || 64,
                skinned64: sl.skinned64,
                vertices: sl.vertices,
                indices: sl.indices,
                bounds: sl.bounds
              },
              materialBundle: sl.materialBundle,
              submeshes: sl.submeshes || null,
              path: sl.name,
              slotIndex: sl.slot,
              isSkinned: true
            });
          }
        }
      }
    } else if (!isNpc) {
      if (hasRealWasmAnim) {
        const skinned = await this.loadSkinnedCharacterAsync({
          race: ent.race ?? 0,
          gender: ent.gender ?? 1,
          classId: ent.classId ?? 1,
          visibleItems: visItems,
          animState: AnimState.IDLE,
          scale: 0.01,
          appearance: app,
          useNewInstance: true,
          useGpuSkinning: true
        });
        if (skinned && skinned.ok && skinned.slots?.length > 0) {
          const code = skinned.code || resolvePcCode(ent.race ?? 0, ent.gender ?? 1);
          isSkinned = true;
          instanceHandle = skinned.instanceHandle;
          duration = skinned.duration || 2.0;
          bonePalette = skinned.bonePalette || null;
          attachments = skinned.attachments || [];
          animSpec = {
            skeletonPath: `objects/pc/${code}/mesh/${code}.cgf`,
            calPath: `objects/pc/${code}/mesh/${code}.cal`,
            cafPath: skinned.activeCaf || '',
            code,
            classId: ent.classId ?? 1,
            scale: 0.01
          };
          for (const sl of skinned.slots) {
            parts.push({
              mesh: {
                name: sl.name,
                vertexCount: sl.vertexCount,
                indexCount: sl.indexCount,
                vertexStride: sl.vertexStride || 64,
                skinned64: sl.skinned64,
                vertices: sl.vertices,
                indices: sl.indices,
                bounds: sl.bounds
              },
              materialBundle: sl.materialBundle,
              submeshes: sl.submeshes || null,
              path: sl.name,
              slotIndex: sl.slot,
              isSkinned: true
            });
          }
        }
      }

      if (parts.length === 0) {
        const racePrefix = Number(ent.race) === 1 ? 'd' : 'l';
        const genderChar = Number(ent.gender) === 0 ? 'm' : 'f';
        const code = `${racePrefix}${genderChar}`;
        const pad3 = (n) => String(Math.max(1, Number(n) || 1)).padStart(3, '0');
        const skinTint = aionColorToRgb(app?.skinRGB);
        const hairTint = aionColorToRgb(app?.hairRGB);
        const pcPartEntries = [];
        for (const vis of visItems) {
          const itemDef = this.lookupItemById(vis.itemId);
          const eqSlot = String(itemDef?.equipmentSlots || '').toLowerCase();
          if (eqSlot && !/torso|leg|glove|foot|shoulder|waist/.test(eqSlot)) continue;
          const meshName = resolveItemMeshName(itemDef);
          if (meshName) {
            const cleanM = meshName.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\.cgf$/i, '').toLowerCase();
            if (!cleanM) continue;
            const p = cleanM.includes('/')
              ? `${cleanM}.cgf`
              : (cleanM.startsWith(code) ? `objects/pc/${code}/mesh/${cleanM}.cgf` : `objects/pc/${code}/mesh/${code}${cleanM}.cgf`);
            pcPartEntries.push({ path: p, dyeColor: vis.color || 0 });
          }
        }
        // Authentic base head/hair + verified Classic 5.0 starter body/armor set fallback when no torso/body loaded
        const faceNum = pad3(app?.face);
        const hairNum = pad3(app?.hair);
        pcPartEntries.push({ path: `objects/pc/${code}/mesh/${code}${faceNum}_head.cgf`, dyeColor: 0 });
        if (faceNum !== '001') pcPartEntries.push({ path: `objects/pc/${code}/mesh/${code}001_head.cgf`, dyeColor: 0 });
        pcPartEntries.push({ path: `objects/pc/${code}/mesh/${code}${hairNum}_hair.cgf`, dyeColor: 0 });
        if (hairNum !== '001') pcPartEntries.push({ path: `objects/pc/${code}/mesh/${code}001_hair.cgf`, dyeColor: 0 });

        const dyeByPath = new Map();
        const uniquePaths = [];
        for (const entry of pcPartEntries) {
          if (!dyeByPath.has(entry.path)) {
            dyeByPath.set(entry.path, entry.dyeColor);
            uniquePaths.push(entry.path);
          }
        }
        await this.locateAndMountMissingPaks?.(uniquePaths);
        const loadedMeshes = [];
        let loadedHead = false;
        let loadedHair = false;
        for (const cgfPath of uniquePaths) {
          const isHead = /_head\.cgf$/i.test(cgfPath);
          const isHair = /_hair\.cgf$/i.test(cgfPath);
          if ((isHead && loadedHead) || (isHair && loadedHair)) continue;
          const m = await this.loadCgfFromPakAsync(cgfPath, 0.01);
          if (m && m.vertices && m.indices && m.vertexCount > 0) {
            if (isHead) loadedHead = true;
            if (isHair) loadedHair = true;
            loadedMeshes.push({ mesh: m, path: cgfPath, dyeColor: dyeByPath.get(cgfPath) || 0 });
          }
        }
        const hasBodyMesh = loadedMeshes.some((p) => /_(?:body|torso)(?:[a-z0-9]*)?\.cgf$/i.test(p.path));
        if (!hasBodyMesh) {
          const starterParts = [
            `objects/pc/${code}/mesh/${code}ch_a001_body.cgf`,
            `objects/pc/${code}/mesh/${code}ch_a001_leg.cgf`,
            `objects/pc/${code}/mesh/${code}ch_a001_hand.cgf`,
            `objects/pc/${code}/mesh/${code}ch_a001_foot.cgf`,
            `objects/pc/${code}/mesh/${code}ch_a001_shoulder.cgf`
          ];
          await this.locateAndMountMissingPaks?.(starterParts);
          for (const sp of starterParts) {
            if (loadedMeshes.some((p) => p.path === sp)) continue;
            const m = await this.loadCgfFromPakAsync(sp, 0.01);
            if (m && m.vertices && m.indices && m.vertexCount > 0) {
              loadedMeshes.push({ mesh: m, path: sp, dyeColor: 0 });
            }
          }
        }
        if (loadedMeshes.length > 0) {
          const texRefs = new Set();
          const addTexRef = (r) => {
            const clean = String(r || '').trim().replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
            if (!clean) return;
            texRefs.add(clean);
            if (clean.includes('/mesh/')) texRefs.add(clean.replace('/mesh/', '/texture/'));
          };
          for (const lm of loadedMeshes) {
            const mtl = lm.mesh.material || {};
            addTexRef(mtl.diffuseTex);
            addTexRef(mtl.normalTex);
            addTexRef(mtl.specularTex);
            addTexRef(mtl.emissiveTex);
          }
          if (texRefs.size > 0) {
            await this.locateAndMountMissingPaks?.([...texRefs]);
          }
          const allDds = this.listEntries('.dds');
          for (const lm of loadedMeshes) {
            const materialBundle = await this.loadMaterialBundleForMesh(lm.mesh, null, allDds, true);
            materialBundle.tint = {
              skin: skinTint,
              hair: hairTint,
              dye: aionDyeColorToRgb(lm.dyeColor)
            };
            parts.push({ mesh: lm.mesh, materialBundle, path: lm.path });
          }
        }
      }
    }

    if (parts.length === 0) {
      this._entityMeshCache.set(cacheKey, null);
      return null;
    }

    const result = {
      parts,
      mesh: parts[0].mesh,
      materialBundle: parts[0].materialBundle,
      path: parts[0].path,
      cacheKey,
      isSkinned,
      instanceHandle,
      primaryHandleClaimed: false,
      duration,
      bonePalette,
      animSpec,
      attachments
    };
    this._entityMeshCache.set(cacheKey, result);
    return result;
  }

};
