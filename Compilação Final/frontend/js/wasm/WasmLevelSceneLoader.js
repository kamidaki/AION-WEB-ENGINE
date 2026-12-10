// frontend/js/wasm/WasmLevelSceneLoader.js
// Level scene XML/skybox/VisArea loader and mission asset assembly.

import { parseStaticDeferredLightsLst, parseLevelWaterMaterialsXml, buildWaterVolumePropsFromMissionXml, parseVisAreasFromMissionXml, hydrateAnimatedWorldPropsAsync } from './LevelEnvironmentHelpers.js';
import { parseParticlesLst } from '../scene/EnvironmentWeatherController.js';

export const wasmLevelSceneMethods = {
  _parseXmlAttrMap(attrText) {
    const out = {};
    const re = /([A-Za-z0-9_:-]+)\s*=\s*"([^"]*)"/g;
    let match;
    while ((match = re.exec(attrText)) !== null) {
      out[match[1]] = match[2];
    }
    return out;
  },

  _buildCrySkyboxFaces(tex12, tex34, tex5) {
    const S = 1800.0;
    const B = -450.0;
    const faces = [];
    const makeQuad = (id, tex, vertsData) => ({
      id,
      vertices: new Float32Array(vertsData),
      indices: new Uint32Array([0, 1, 2, 1, 3, 2]),
      texture: tex
    });
    if (tex12) {
      tex12.clamp = true;
      // North (-Z_web = +Y_cry): top half V 0.002..0.498
      faces.push(makeQuad('skybox_north', tex12, [
        -S, S, -S, 0, 0, 1, 0.002, 0.002,
        S, S, -S, 0, 0, 1, 0.998, 0.002,
        -S, B, -S, 0, 0, 1, 0.002, 0.498,
        S, B, -S, 0, 0, 1, 0.998, 0.498
      ]));
      // West (+X_web = +X_cry, Login_07 focal direction): bottom half V 0.998..0.502 per CRESky
      faces.push(makeQuad('skybox_west', tex12, [
        S, S, -S, -1, 0, 0, 0.002, 0.998,
        S, S, S, -1, 0, 0, 0.998, 0.998,
        S, B, -S, -1, 0, 0, 0.002, 0.502,
        S, B, S, -1, 0, 0, 0.998, 0.502
      ]));
    }
    if (tex34) {
      tex34.clamp = true;
      // South (+Z_web = -Y_cry): top half V 0.002..0.498
      faces.push(makeQuad('skybox_south', tex34, [
        S, S, S, 0, 0, -1, 0.002, 0.002,
        -S, S, S, 0, 0, -1, 0.998, 0.002,
        S, B, S, 0, 0, -1, 0.002, 0.498,
        -S, B, S, 0, 0, -1, 0.998, 0.498
      ]));
      // East (-X_web = -X_cry): bottom half V 0.998..0.502
      faces.push(makeQuad('skybox_east', tex34, [
        -S, S, S, 1, 0, 0, 0.002, 0.998,
        -S, S, -S, 1, 0, 0, 0.998, 0.998,
        -S, B, S, 1, 0, 0, 0.002, 0.502,
        -S, B, -S, 1, 0, 0, 0.998, 0.502
      ]));
    }
    if (tex5) {
      tex5.clamp = true;
      // Top (+Y_web = +Z_cry)
      faces.push(makeQuad('skybox_top', tex5, [
        -S, S, S, 0, -1, 0, 0.002, 0.002,
        S, S, S, 0, -1, 0, 0.998, 0.002,
        -S, S, -S, 0, -1, 0, 0.002, 0.998,
        S, S, -S, 0, -1, 0, 0.998, 0.998
      ]));
    }
    return faces;
  },

  clearLoginSceneCache() {
    this._loginAssetCache = null;
  },

  async loadLevelSceneAssets(levelName = 'login', onProgress = () => { }, options = {}) {
    await this.init();
    const isLoginScene = /^login$/i.test(levelName);
    const levelPrefix = `levels/${String(levelName || 'login').toLowerCase()}`;
    if (!isLoginScene && this.preloadManager) {
      this.preloadManager.scheduleZoneAssets(levelName);
    }
    const loginCache = isLoginScene
      ? (this._loginAssetCache ||= {
          availablePaks: null,
          missionXmlText: null,
          brushScene: null,
          loadedGeoms: new Map(),
          matBundles: new Map(),
          skyboxByKey: new Map(),
          skydomeByKey: new Map()
        })
      : null;

    let availablePaks = [];
    if (loginCache?.availablePaks) {
      availablePaks = loginCache.availablePaks;
    } else if (this.mountedPaks.length > 0) {
      try {
        const r = await fetch(`/api/byoc/paks?lang=${encodeURIComponent(this.clientConfig?.activeLanguage || 'bra')}`);
        if (r.ok) { const j = await r.json(); availablePaks = j.paks || []; }
      } catch { }
      if (loginCache && availablePaks.length > 0) loginCache.availablePaks = availablePaks;
    }

    // 1. Read mission_mission0.xml & leveldata.xml from mounted Level.pak / loose cache
    let missionXmlText = loginCache?.missionXmlText || '';
    if (!missionXmlText) {
      if (isLoginScene) {
        await this.locateAndMountMissingPaks?.([`${levelPrefix}/mission_mission0.xml`, `${levelPrefix}/brush.lst`, `${levelPrefix}/leveldata.xml`]);
      }
      const missionBytes = await this.readEntryBytesAsync(`${levelPrefix}/mission_mission0.xml`);
      if (missionBytes && missionBytes.byteLength > 0) {
        missionXmlText = new TextDecoder('utf-8').decode(missionBytes);
        if (loginCache) loginCache.missionXmlText = missionXmlText;
      }
    }

    const timeEnvs = [];
    for (const m of missionXmlText.matchAll(/<TimeEnvOption\s+([^>]+?)\/?>/gi)) {
      timeEnvs.push(this._parseXmlAttrMap(m[1]));
    }
    const wantTimeEnv = options?.timeEnvName ? String(options.timeEnvName).toLowerCase() : '';
    const activeTimeEnv =
      (wantTimeEnv ? timeEnvs.find((t) => (t.name || '').toLowerCase() === wantTimeEnv) : null) ||
      (isLoginScene ? timeEnvs.find((t) => /^login_07$/i.test(t.name || '')) : null) ||
      (isLoginScene ? timeEnvs.find((t) => /^login/i.test(t.name || '')) : null) ||
      (!isLoginScene ? timeEnvs.find((t) => /daylight/i.test(t.name || '') && Boolean(t.skydome_name)) : null) ||
      timeEnvs.find((t) => /^daylight$/i.test(t.name || '')) ||
      timeEnvs.find((t) => /^default$/i.test(t.name || '')) ||
      timeEnvs[0] ||
      {};
    if (!isLoginScene && !activeTimeEnv.skydome_name) {
      const domeFallback = timeEnvs.find((t) => /daylight/i.test(t.name || '') && Boolean(t.skydome_name))
        || timeEnvs.find((t) => Boolean(t.skydome_name));
      if (domeFallback?.skydome_name) activeTimeEnv.skydome_name = domeFallback.skydome_name;
    }

    const cameraSources = [];
    for (const m of missionXmlText.matchAll(/<Entity\s+([^>]*EntityClass="CameraSource"[^>]*?)\/?>/gi)) {
      cameraSources.push(this._parseXmlAttrMap(m[1]));
    }
    const wantCamName = options?.cameraName ? String(options.cameraName).toLowerCase() : '';
    const activeCamRaw =
      (wantCamName ? cameraSources.find((c) => (c.Name || '').toLowerCase() === wantCamName) : null) ||
      (isLoginScene ? (cameraSources.find((c) => /^camera_login_07$/i.test(c.Name || '')) || cameraSources.find((c) => /^camera_login/i.test(c.Name || '')) || cameraSources[0]) : null) ||
      null;

    const buildCameraPreset = (rawCam) => {
      if (!rawCam || !rawCam.Pos) return null;
      const p = rawCam.Pos.split(',').map(Number);
      const a = (rawCam.Angles || '0,0,90').split(',').map(Number);
      if (p.length < 3 || !p.every(Number.isFinite)) return null;
      const pitchRad = (Number(a[0]) || 0) * (Math.PI / 180.0);
      const yawRad = (Number(a[2]) || 0) * (Math.PI / 180.0);
      // CryEngine CameraSource looks along -Y_cry at Angles=(0,0,0), turning +X at Yaw=+90
      const fxCry = Math.sin(yawRad) * Math.cos(pitchRad);
      const fyCry = -Math.cos(yawRad) * Math.cos(pitchRad);
      const fzCry = -Math.sin(pitchRad);
      const rawFov = Number(rawCam.FOV);
      const isRaceCamera = /^camera_race/i.test(rawCam.Name || '');
      const isSelectCamera = /^camera_select/i.test(rawCam.Name || '');
      // CryEngine 1 CCamera derives vertical FOV linearly via fFov * (height/width): at 16:9,
      // Camera_Select_* (1.0472 rad = 60 deg) produces vFov = 33.75 deg (halfTanY = 0.3033),
      // framing the cathedral arch apex right behind "Character Selection" and character feet at 84%.
      const effFovRad = Number.isFinite(rawFov) && rawFov > 0.2
        ? (isSelectCamera
            ? (rawFov * (9.0 / 16.0))
            : (isRaceCamera ? (2.0 * Math.atan(Math.tan(rawFov * 0.5) * 0.78)) : rawFov))
        : (isSelectCamera ? (1.0472 * (9.0 / 16.0)) : 1.5708);
      return {
        name: rawCam.Name || 'Camera_Login_07',
        pos: [p[0], p[2], -p[1]],
        dir: [fxCry, fzCry, -fyCry],
        fovRad: effFovRad,
        fovIsHorizontal: !isSelectCamera,
        near: 0.35,
        far: Math.max(4000, Number(activeTimeEnv.view_dist) * 2.5 || 5000),
        allowOrbit: !isLoginScene,
        disableHoverParallax: isLoginScene
      };
    };

    const camerasByName = {};
    if (isLoginScene) {
      for (const cs of cameraSources) {
        if (!cs?.Name) continue;
        const built = buildCameraPreset(cs);
        if (built) camerasByName[cs.Name.toLowerCase()] = built;
      }
    }
    const cameraPreset = buildCameraPreset(activeCamRaw);

    const parseRgb255 = (str, fallback) => {
      if (!str) return fallback;
      const parts = str.split(',').map((s) => Math.max(0, Math.min(1, Number(s) / 255.0)));
      return parts.length >= 3 && parts.every(Number.isFinite) ? [parts[0], parts[1], parts[2]] : fallback;
    };
    const sunMatch = missionXmlText.match(/<Lighting_000\s+([^>]+?)\/?>/i);
    const sunAttrs = sunMatch ? this._parseXmlAttrMap(sunMatch[1]) : {};
    const sunVecRaw = (sunAttrs.SunVector || '0.64,0.71,0.29').split(',').map(Number);
    const fogEnd = Math.max(100, Number(activeTimeEnv.fog_end) || 1200);
    const isRaceTimeEnv = isLoginScene && /^race_new$/i.test(activeTimeEnv.name || '');
    const isSelectStageCam = isLoginScene && /^camera_select/i.test(cameraPreset?.name || '');
    const isClassStageCam = isLoginScene && /^camera_(?:light|dark)_/i.test(cameraPreset?.name || '');
    const isCustomStageCam = isLoginScene && /^camera_custom/i.test(cameraPreset?.name || '');
    let environmentLighting;
    if (isRaceTimeEnv) {
      environmentLighting = {
        // Front-lit key light facing the +X_web winged showcase heroes (Aion0011..0013 parity)
        sunDir: [-0.74, 0.48, -0.47],
        sunColor: [1.14, 1.06, 1.00],
        ambientColor: [0.56, 0.52, 0.55],
        fogColor: parseRgb255(activeTimeEnv.fog_color, [0.25, 0.20, 0.20]),
        fogDensity: Number((0.18 / fogEnd).toFixed(6))
      };
    } else if (isSelectStageCam && cameraPreset?.dir) {
      // Character Selection Sanctuary (CH_CL_Select_LF): cool moonlit overhead-front key light
      // pouring through the cathedral arch + crisp silver-blue ambient (Aion0015..0017 parity)
      const cd = cameraPreset.dir;
      const sx = -cd[0] * 0.62 - cd[2] * 0.24;
      const sy = 0.72;
      const sz = -cd[2] * 0.62 + cd[0] * 0.24;
      const sLen = Math.hypot(sx, sy, sz) || 1.0;
      environmentLighting = {
        sunDir: [sx / sLen, sy / sLen, sz / sLen],
        sunColor: [1.06, 1.14, 1.26],
        ambientColor: [0.36, 0.44, 0.58],
        fogColor: parseRgb255(activeTimeEnv.fog_color, [0.059, 0.102, 0.259]),
        fogDensity: 0.0005
      };
    } else if (isCustomStageCam && cameraPreset?.dir) {
      // Dark gothic customizer studio lighting: crisp overhead + front key on character & lotus dais (Aion0017..0019)
      const cd = cameraPreset.dir;
      const sx = -cd[0] * 0.62 + cd[2] * 0.28;
      const sy = 0.72;
      const sz = -cd[2] * 0.62 - cd[0] * 0.28;
      const sLen = Math.hypot(sx, sy, sz) || 1.0;
      environmentLighting = {
        sunDir: [sx / sLen, sy / sLen, sz / sLen],
        sunColor: [1.08, 1.10, 1.18],
        ambientColor: [0.26, 0.30, 0.40],
        fogColor: [0.02, 0.03, 0.06],
        fogDensity: 0.016
      };
    } else if (isClassStageCam && cameraPreset?.dir) {
      // Nocturnal temple lighting: Elyos deep midnight indigo (Aion0000-0002), Asmodian crimson-burgundy (Aion0003)
      const isDarkClass = /^camera_dark_/i.test(cameraPreset.name || '');
      const cd = cameraPreset.dir;
      const sx = -cd[0] * 0.70 + cd[2] * 0.36;
      const sy = 0.58;
      const sz = -cd[2] * 0.70 - cd[0] * 0.36;
      const sLen = Math.hypot(sx, sy, sz) || 1.0;
      environmentLighting = isDarkClass ? {
        sunDir: [sx / sLen, sy / sLen, sz / sLen],
        sunColor: [1.14, 0.94, 0.90],
        ambientColor: [0.34, 0.14, 0.14],
        fogColor: [0.16, 0.022, 0.018],
        fogDensity: 0.038
      } : {
        sunDir: [sx / sLen, sy / sLen, sz / sLen],
        sunColor: [1.04, 1.12, 1.24],
        ambientColor: [0.22, 0.30, 0.48],
        fogColor: [0.032, 0.064, 0.168],
        fogDensity: 0.038
      };
    } else if (!isLoginScene) {
      // Authentic CryEngine outdoor daylight calibration (Aion0006/Aion0013 Sanctum parity):
      // env_color in TimeEnvOption is sRGB sky ambient tint; sky_sun_direction/height defines the directional sun.
      const azDeg = Number(activeTimeEnv.sky_sun_direction);
      const elDeg = Number(activeTimeEnv.sky_sun_height);
      let sunDir;
      if (Number.isFinite(azDeg) && Number.isFinite(elDeg)) {
        const azRad = (azDeg * Math.PI) / 180.0;
        const clampedEl = Math.max(28, Math.min(62, elDeg + 11));
        const elRad = (clampedEl * Math.PI) / 180.0;
        const cosEl = Math.cos(elRad);
        sunDir = [Math.sin(azRad) * cosEl, Math.sin(elRad), -Math.cos(azRad) * cosEl];
      } else {
        sunDir = sunVecRaw.length >= 3
          ? [sunVecRaw[0], Math.max(0.48, Math.abs(sunVecRaw[2]) || 0.55), -sunVecRaw[1]]
          : [-0.68, 0.58, -0.44];
      }
      const envSrgb = parseRgb255(activeTimeEnv.env_color, [0.70, 0.75, 0.88]);
      const toLinear = (c) => Math.pow(Math.max(0.02, Math.min(1.0, c)), 2.2);
      const isNightEnv = /night/i.test(activeTimeEnv.time_name || activeTimeEnv.name || '');
      const isDuskEnv = /dusk|dawn/i.test(activeTimeEnv.time_name || activeTimeEnv.name || '');
      const ambScale = isNightEnv ? 0.20 : 0.30;
      const ambientColor = [
        Math.max(0.07, toLinear(envSrgb[0]) * ambScale),
        Math.max(0.09, toLinear(envSrgb[1]) * ambScale),
        Math.max(0.14, toLinear(envSrgb[2]) * (ambScale * 1.12))
      ];
      const sunColor = isNightEnv
        ? [0.58, 0.68, 0.92]
        : (isDuskEnv ? [1.46, 1.08, 0.84] : [1.48, 1.36, 1.18]);
      environmentLighting = {
        sunDir,
        sunColor,
        ambientColor,
        fogColor: parseRgb255(activeTimeEnv.fog_color, [0.76, 0.78, 0.86]),
        fogDensity: Number((0.26 / fogEnd).toFixed(6)),
        fogStart: Math.max(0, Number(activeTimeEnv.fog_start) || 0),
        fogEnd
      };
    } else {
      environmentLighting = {
        sunDir: sunVecRaw.length >= 3 ? [sunVecRaw[0], Math.abs(sunVecRaw[2]) || 0.35, -sunVecRaw[1]] : [0.58, 0.45, -0.68],
        sunColor: parseRgb255(activeTimeEnv.env_color, [0.95, 0.85, 0.72]),
        ambientColor: [0.42, 0.46, 0.54],
        fogColor: parseRgb255(activeTimeEnv.fog_color, [0.85, 0.80, 0.72]),
        fogDensity: Number((0.45 / fogEnd).toFixed(6))
      };
    }

    // 2. Dynamically mount & load SkyBox + SkyDome referenced by TimeEnvOption
    const skyboxFaces = [];
    if (activeTimeEnv.sky_box_name && availablePaks.length > 0) {
      const skyKey = `${String(activeTimeEnv.sky_box_name).toLowerCase()}|${isClassStageCam ? 'cls' : 'std'}`;
      if (loginCache?.skyboxByKey?.has(skyKey)) {
        skyboxFaces.push(...loginCache.skyboxByKey.get(skyKey));
      } else {
        const segs = activeTimeEnv.sky_box_name.toLowerCase().split('.');
        const group = segs[0];
        const variant = segs[segs.length - 1];
        const skyPak =
          availablePaks.find((p) => p.key.startsWith(`data/skybox/${group}/`) && p.key.includes(variant)) ||
          availablePaks.find((p) => p.key.startsWith('data/skybox/') && p.key.includes(variant)) ||
          null;
        if (skyPak) {
          onProgress?.(`CARREGANDO SKYBOX: ${skyPak.filename}...`);
          const pakUrl = `/api/byoc/pak?path=${encodeURIComponent(skyPak.relPath || skyPak.key)}`;
          await this.mountPakStreamFromUrl(skyPak.key, pakUrl, skyPak.sizeBytes || 0, true, {
            bindRoot: skyPak.bindRoot || '',
            priority: skyPak.priority || 10
          });
          const skyDds = this.listEntries('.dds').filter((e) => e.toLowerCase().startsWith(skyPak.bindRoot || 'data/skybox/'));
          const f12 = skyDds.find((e) => /_12\.dds$/i.test(e));
          const f34 = skyDds.find((e) => /_34\.dds$/i.test(e));
          const f5 = skyDds.find((e) => /_5\.dds$/i.test(e));
          const [t12, t34, t5] = await Promise.all([
            f12 ? this.loadDdsFromPakAsync(f12) : null,
            f34 ? this.loadDdsFromPakAsync(f34) : null,
            f5 ? this.loadDdsFromPakAsync(f5) : null
          ]);
          const builtFaces = this._buildCrySkyboxFaces(t12, t34, t5);
          if (isClassStageCam) {
            // CH_CL_Select_LF fogs the distant skybox (view_dist=50, fog_end=100) into deep midnight navy blue
            for (const bf of builtFaces) bf.ignoreFog = 0.0;
          }
          skyboxFaces.push(...builtFaces);
          if (loginCache) loginCache.skyboxByKey.set(skyKey, builtFaces);
        }
      }
    }

    let skydome = null;
    if (activeTimeEnv.skydome_name) {
      const domeKey = String(activeTimeEnv.skydome_name).toLowerCase();
      if (loginCache?.skydomeByKey?.has(domeKey)) {
        skydome = loginCache.skydomeByKey.get(domeKey);
      } else {
        const domeSegs = activeTimeEnv.skydome_name.split('.');
        const domeXmlName = `${domeSegs[0].toLowerCase()}.xml`;
        const wantVariant = domeSegs.slice(1).join('.').toLowerCase();
        await this.locateAndMountMissingPaks([`skydome/xml/${domeXmlName}`, `data/skydome/xml/${domeXmlName}`], onProgress);
        const xmlMatch = this.listEntries('.xml').find((e) => e.toLowerCase().endsWith(`/${domeXmlName}`) || e.toLowerCase() === domeXmlName);
        if (xmlMatch) {
          const decoded = await this.decodeXmlFromPakAsync(xmlMatch);
          const skydomeNodes = (decoded?.tree?.children || []).filter((c) => /skydome/i.test(c.tag));
          const matchedDome =
            (wantVariant ? skydomeNodes.find((c) => String(c.attrs?.Name || '').toLowerCase() === wantVariant) : null) ||
            (wantVariant ? skydomeNodes.find((c) => String(c.attrs?.Name || '').toLowerCase().endsWith(domeSegs[domeSegs.length - 1].toLowerCase())) : null) ||
            skydomeNodes[0];
          const paramsNode = matchedDome?.children?.find((c) => /params/i.test(c.tag));
          const domeCgfPath = paramsNode?.attrs?.path?.replace(/\\/g, '/').toLowerCase();
          if (domeCgfPath) {
            onProgress?.(`MONTANDO SKYDOME: ${domeCgfPath.split('/').pop()}...`);
            await this.locateAndMountMissingPaks([domeCgfPath], onProgress);
            const domeMesh = await this.loadCgfFromPakAsync(domeCgfPath, 0.01);
            if (domeMesh) {
              const mtl = domeMesh.material || {};
              const texRefs = new Set([mtl.diffuseTex, mtl.emissiveTex].filter(Boolean));
              for (const sm of (domeMesh.submeshes || [])) {
                if (sm.material?.diffuseTex) texRefs.add(sm.material.diffuseTex);
                if (sm.material?.emissiveTex) texRefs.add(sm.material.emissiveTex);
              }
              if (texRefs.size > 0) await this.locateAndMountMissingPaks([...texRefs], onProgress);
              const subBundles = typeof this.loadSubmeshMaterialsForMesh === 'function' && (domeMesh.submeshes?.length || 0) > 1
                ? await this.loadSubmeshMaterialsForMesh(domeMesh, null)
                : [await this.loadMaterialBundleForMesh(domeMesh, null, null, true)];
              const submeshes = Array.isArray(domeMesh.submeshes) && domeMesh.submeshes.length > 0
                ? domeMesh.submeshes.map((sm, si) => ({
                    ...sm,
                    materialBundle: subBundles[si] || subBundles[0] || null
                  }))
                : null;
              skydome = {
                mesh: domeMesh,
                materialBundle: subBundles[0] || null,
                submeshes
              };
            }
          }
        }
        if (loginCache) loginCache.skydomeByKey.set(domeKey, skydome);
      }
    }

    // 3. Dynamically resolve brush.lst instances near focus point / active camera
    // (For full-map streaming on non-login levels, rawBrushScene + rawObjectsScene + levelInfo are also returned.)
    const worldProps = [];
    const levelInfo = isLoginScene ? null : await this.parseLevelDataXml(levelName);
    const [brushScene, objectsScene] = await Promise.all([
      loginCache?.brushScene ? Promise.resolve(loginCache.brushScene) : this.loadBrushScene(`${levelPrefix}/brush.lst`, 1.0),
      isLoginScene ? Promise.resolve(null) : this.loadObjectsLstScene(`${levelPrefix}/objects.lst`, levelInfo?.mapWorldSize || 3072.0)
    ]);
    if (loginCache && brushScene && !loginCache.brushScene) {
      loginCache.brushScene = brushScene;
    }
    const shouldPreloadSubset = isLoginScene;
    if (brushScene && brushScene.instances.length > 0 && shouldPreloadSubset) {
      const focusPos = Array.isArray(options?.focusPos) && options.focusPos.length >= 3
        ? options.focusPos
        : (cameraPreset?.pos || [0, 0, 0]);
      const camNameStr = cameraPreset?.name || '';
      const isSelectCam = isLoginScene && /^camera_select/i.test(camNameStr);
      const isRaceCam = isLoginScene && /^camera_race/i.test(camNameStr);
      const isClassCam = isLoginScene && /^camera_(?:light|dark)_/i.test(camNameStr);
      const isCustomCam = isLoginScene && /^camera_custom/i.test(camNameStr);
      const hasV5SelectRoom = isSelectCam && brushScene.geoms.some((g) => /login_c50_select/i.test(g || ''));
      const maxBrushDist = isSelectCam
        ? 16.0
        : isCustomCam
          ? 14.0
          : isRaceCam
            ? 80.0
            : isClassCam
              ? 110.0
              : (isLoginScene ? 750.0 : 300.0);
      const brushLimit = isClassCam ? 140 : (isLoginScene ? 48 : 160);
      const nearby = [];
      for (let i = 0; i < brushScene.instances.length; i++) {
        const inst = brushScene.instances[i];
        if (!isLoginScene && inst.isCollisionOnly) continue;
        const geomPath = String(brushScene.geoms[inst.geomIndex] || '').replace(/\\/g, '/').toLowerCase();
        if (!geomPath) continue;
        if (!isLoginScene && /collision_wall|walk_obstacle|occluder/i.test(geomPath)) continue;
        if (hasV5SelectRoom && /login_c27_select_/i.test(geomPath)) continue;
        const dx = inst.modelMatrix[12] - focusPos[0];
        const dy = inst.modelMatrix[13] - focusPos[1];
        const dz = inst.modelMatrix[14] - focusPos[2];
        const dist = Math.hypot(dx, dy, dz);
        if (dist <= maxBrushDist) {
          // Prioritize temple architecture/skybox/floor ahead of foliage bushes in Select Class
          const prio = isClassCam && /na_d_bush/i.test(geomPath) ? 1 : 0;
          nearby.push({ inst, geomPath, dist, prio });
        }
      }
      nearby.sort((a, b) => (a.prio - b.prio) || (a.dist - b.dist));
      const activeInstances = nearby.slice(0, brushLimit);
      if (activeInstances.length > 0) {
        onProgress?.(`RESOLVENDO ${activeInstances.length} OBJETOS DE ${levelName.toUpperCase()}...`);
        const uniqueGeoms = [...new Set(activeInstances.map((x) => x.geomPath))];
        const uncachedGeoms = loginCache ? uniqueGeoms.filter((gp) => !loginCache.loadedGeoms.has(gp)) : uniqueGeoms;
        if (uncachedGeoms.length > 0) {
          await this.locateAndMountMissingPaks(uncachedGeoms, onProgress);
        }

        const loadedGeoms = new Map();
        const ddsToLocate = new Set();
        const newlyLoaded = [];
        for (const gp of uniqueGeoms) {
          if (loginCache?.loadedGeoms?.has(gp)) {
            loadedGeoms.set(gp, loginCache.loadedGeoms.get(gp));
            continue;
          }
          if (gp.toLowerCase().endsWith('.cga') && typeof this.loadCgaFromPakAsync === 'function') {
            const cga = await this.loadCgaFromPakAsync(gp, 0.01);
            if (cga && cga.ok) {
              loadedGeoms.set(gp, cga);
              if (loginCache) loginCache.loadedGeoms.set(gp, cga);
              newlyLoaded.push([gp, cga]);
              continue;
            }
          }
          const mesh = await this.loadCgfFromPakAsync(gp, 0.01);
          if (mesh) {
            loadedGeoms.set(gp, mesh);
            if (loginCache) loginCache.loadedGeoms.set(gp, mesh);
            newlyLoaded.push([gp, mesh]);
            const mtl = mesh.material || {};
            if (mtl.diffuseTex) ddsToLocate.add(mtl.diffuseTex);
            if (mtl.normalTex) ddsToLocate.add(mtl.normalTex);
            if (mtl.specularTex) ddsToLocate.add(mtl.specularTex);
            if (mtl.emissiveTex) ddsToLocate.add(mtl.emissiveTex);
            for (const sm of (mesh.submeshes || [])) {
              const smM = sm?.material || {};
              if (smM.diffuseTex) ddsToLocate.add(smM.diffuseTex);
              if (smM.normalTex) ddsToLocate.add(smM.normalTex);
              if (smM.specularTex) ddsToLocate.add(smM.specularTex);
              if (smM.emissiveTex) ddsToLocate.add(smM.emissiveTex);
            }
          }
        }
        if (ddsToLocate.size > 0) {
          onProgress?.('CARREGANDO TEXTURAS DDS DA CENA...');
          await this.locateAndMountMissingPaks([...ddsToLocate], onProgress);
        }
        const allDds = newlyLoaded.length > 0 ? this.listEntries('.dds') : [];
        const matBundles = new Map();
        for (const [gp, mesh] of loadedGeoms.entries()) {
          if (loginCache?.matBundles?.has(gp)) {
            matBundles.set(gp, loginCache.matBundles.get(gp));
            continue;
          }
          let mb;
          if (mesh.isCga && mesh.materialBundle) {
            mb = mesh.materialBundle;
          } else if (Array.isArray(mesh.submeshes) && mesh.submeshes.length > 1 && typeof this.loadSubmeshMaterialsForMesh === 'function') {
            const subBundles = await this.loadSubmeshMaterialsForMesh(mesh, allDds);
            for (let si = 0; si < mesh.submeshes.length; si++) {
              mesh.submeshes[si].materialBundle = subBundles[si] || subBundles[0] || {};
            }
            mb = subBundles[0] || {};
          } else {
            mb = await this.loadMaterialBundleForMesh(mesh, null, allDds);
          }
          matBundles.set(gp, mb);
          if (loginCache) loginCache.matBundles.set(gp, mb);
        }

        for (let idx = 0; idx < activeInstances.length; idx++) {
          const { inst, geomPath } = activeInstances[idx];
          const mesh = loadedGeoms.get(geomPath);
          if (!mesh) continue;
          const mb = matBundles.get(geomPath) || {};
          const shader = String(mb.shaderName || mesh.material?.shaderName || '');
          const opacity = mb.opacity ?? mesh.material?.opacity ?? 1.0;
          const isUnlitBg = /nolight|sky|bg_?deform/i.test(shader);
          const isOpaqueSelectBackdrop = isSelectCam && /login_c50_select/i.test(geomPath);
          const isClassBackdropWall = isClassCam && /loginskybox/i.test(geomPath);
          const isTransparent = !isOpaqueSelectBackdrop && (
            opacity < 0.999 ||
            (mb.diffuse && mb.diffuse.bcFormat === 4) ||
            /deform|flicker|transparent|cloud/i.test(shader)
          );
          worldProps.push({
            id: `brush_${inst.id}_${idx}`,
            name: geomPath,
            label: geomPath.split('/').pop(),
            mesh,
            materialBundle: mb,
            modelMatrix: inst.modelMatrix,
            isCga: Boolean(mesh.isCga),
            animHandle: mesh.isCga ? (mesh.instanceHandle >>> 0) : 0,
            animDuration: mesh.isCga ? (mesh.duration || 1.0) : 0,
            bonePalette: mesh.isCga ? mesh.bonePalette : null,
            unlit: isUnlitBg,
            ignoreFog: (isUnlitBg && !isClassBackdropWall) ? 1.0 : 0.0,
            isTransparent,
            depthWrite: !isTransparent,
            alphaTest: mesh.material?.alphaTest || 0.0,
            opacity
          });
        }

        // Authentic Login.login_watervolume rippling mirror floor under Class Selection pedestals (AAion0014/0015/Aion0000..0003)
        if (isLoginScene && isClassCam) {
          const isDarkClass = /^camera_dark_/i.test(wantCamName || '');
          const waterCenter = isDarkClass ? [656.0, 299.45, -1844.0] : [970.0, 299.45, -1534.0];
          const halfSpan = 95.0;
          const uvScale = 22.0;
          const waterVerts = new Float32Array([
            -halfSpan, 0, -halfSpan,  0, 1, 0,  0, 0,
             halfSpan, 0, -halfSpan,  0, 1, 0,  uvScale, 0,
             halfSpan, 0,  halfSpan,  0, 1, 0,  uvScale, uvScale,
            -halfSpan, 0,  halfSpan,  0, 1, 0,  0, uvScale
          ]);
          const waterIndices = new Uint32Array([0, 2, 1, 0, 3, 2]);
          const waterTexCands = [
            'textures/water/water_ripples_01.dds',
            'textures/water/waterbump.dds',
            'textures/water/water_normal.dds',
            'textures/water/oceanwaves_ddn.dds'
          ];
          await this.locateAndMountMissingPaks?.(waterTexCands);
          const waterDdsList = this.listEntries('.dds') || [];
          const findWaterTex = (re) => waterDdsList.find((e) => re.test(e)) || null;
          const ripplePath = findWaterTex(/water_ripples_01\.dds$/i) || findWaterTex(/water.*ripple.*\.dds$/i);
          const bumpPath = findWaterTex(/waterbump\.dds$/i) || findWaterTex(/oceanwaves_ddn\.dds$/i) || findWaterTex(/water.*(?:ddn|normal).*\.dds$/i);
          const ddsOpts = { wantRgbaFallback: !this.preferBcNative };
          const [rippleTex, bumpTex] = await Promise.all([
            ripplePath ? this.loadDdsFromPakAsync(ripplePath, ddsOpts).catch(() => null) : Promise.resolve(null),
            bumpPath ? this.loadDdsFromPakAsync(bumpPath, ddsOpts).catch(() => null) : Promise.resolve(null)
          ]);
          const waterMat = new Float32Array([
            1, 0, 0, 0,
            0, 1, 0, 0,
            0, 0, 1, 0,
            waterCenter[0], waterCenter[1], waterCenter[2], 1
          ]);
          worldProps.push({
            id: isDarkClass ? 'login_class_water_dark' : 'login_class_water_light',
            name: 'login_watervolume',
            label: 'login_watervolume',
            mesh: {
              vertices: waterVerts,
              indices: waterIndices,
              material: { shaderName: 'login_water', opacity: 0.92, specLevel: 0.95, specShininess: 145.0 }
            },
            materialBundle: {
              diffuse: rippleTex,
              normal: bumpTex || rippleTex,
              shaderName: 'login_water',
              waterTint: isDarkClass ? [0.16, 0.08, 0.10] : [0.05, 0.13, 0.24],
              specularGain: 2.2,
              detailArrayScales: [0.42, 0.42],
              specLevel: 0.95,
              specShininess: 145.0,
              selfIllum: 0.0,
              twoSided: true,
              opacity: 0.90
            },
            modelMatrix: waterMat,
            unlit: false,
            ignoreFog: 0.0,
            isTransparent: true,
            depthWrite: false,
            twoSided: true,
            alphaTest: 0.0,
            opacity: 0.90
          });
        }
      }
    }

    // Dynamically compute Login viewport framing bounds from actual Billboard_01a geometry & decoded DDS content
    if (isLoginScene && cameraPreset && /^camera_login/i.test(cameraPreset.name || '')) {
      const bbProp = worldProps.find((p) => /billboard_01a/i.test(p.name) && p.mesh?.vertices?.length >= 8);
      if (bbProp) {
        const fwd = cameraPreset.dir;
        const fwdLen = Math.hypot(fwd[0], fwd[1], fwd[2]) || 1;
        const fx = fwd[0] / fwdLen, fy = fwd[1] / fwdLen, fz = fwd[2] / fwdLen;
        let rx = fz, ry = 0, rz = -fx;
        const rLen = Math.hypot(rx, ry, rz) || 1;
        rx /= rLen; rz /= rLen;
        const ux = ry * fz - rz * fy, uy = rz * fx - rx * fz, uz = rx * fy - ry * fx;
        const m = bbProp.modelMatrix;
        const verts = bbProp.mesh.vertices;
        let maxTanX = 0, maxTanY = 0;
        for (let vi = 0; vi < verts.length; vi += 8) {
          const lx = verts[vi], ly = verts[vi + 1], lz = verts[vi + 2];
          const wx = m[0] * lx + m[4] * ly + m[8] * lz + m[12];
          const wy = m[1] * lx + m[5] * ly + m[9] * lz + m[13];
          const wz = m[2] * lx + m[6] * ly + m[10] * lz + m[14];
          const dx = wx - cameraPreset.pos[0];
          const dy = wy - cameraPreset.pos[1];
          const dz = wz - cameraPreset.pos[2];
          const depth = dx * fx + dy * fy + dz * fz;
          if (depth > 0.1) {
            maxTanX = Math.max(maxTanX, Math.abs(dx * rx + dy * ry + dz * rz) / depth);
            maxTanY = Math.max(maxTanY, Math.abs(dx * ux + dy * uy + dz * uz) / depth);
          }
        }
        let uFraction = 1.0, vFraction = 1.0;
        const diffTex = bbProp.materialBundle?.diffuse;
        if (diffTex?.rgbaData && diffTex.width > 0 && diffTex.height > 0) {
          const w = diffTex.width, h = diffTex.height, data = diffTex.rgbaData;
          let minC = w, maxC = -1, minR = h, maxR = -1;
          const step = 4;
          for (let y = 0; y < h; y += step) {
            for (let x = 0; x < w; x += step) {
              const idx4 = (y * w + x) * 4;
              if (data[idx4] + data[idx4 + 1] + data[idx4 + 2] > 18) {
                if (x < minC) minC = x;
                if (x > maxC) maxC = x;
                if (y < minR) minR = y;
                if (y > maxR) maxR = y;
              }
            }
          }
          if (maxC > minC && maxR > minR) {
            uFraction = Math.min(1.0, Math.max(0.55, (maxC - minC) / w));
            vFraction = Math.min(1.0, Math.max(0.55, (maxR - minR) / h));
          }
        }
        if (maxTanX > 0.1 && maxTanY > 0.1) {
          cameraPreset.maxHalfTanX = maxTanX * uFraction;
          cameraPreset.maxHalfTanY = maxTanY * vFraction;
        }
      }
    }

    // 4. Dynamically resolve authentic BGM: Login theme for login, MusicLibrary XML tracks for world zones
    const musicCandidates = [];
    if (!isLoginScene && Array.isArray(levelInfo?.musicLibraries) && levelInfo.musicLibraries.length > 0) {
      for (const lib of levelInfo.musicLibraries) {
        const bgmXmlPath = `${levelPrefix}/music/${String(lib.file || '').toLowerCase()}`;
        const bgmBytes = await this.readEntryBytesAsync(bgmXmlPath);
        if (bgmBytes && bgmBytes.byteLength > 0) {
          const bgmText = new TextDecoder('utf-8').decode(bgmBytes);
          for (const pm of bgmText.matchAll(/<Pattern\b[^>]*\bFilename="([^"]+\.ogg)"/gi)) {
            const track = pm[1].replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
            if (track && !musicCandidates.includes(track)) musicCandidates.push(track);
            if (musicCandidates.length >= 6) break;
          }
        }
      }
    }
    if (isLoginScene || musicCandidates.length === 0) {
      musicCandidates.push('sounds/music/login_bgm-main.ogg', 'sounds/music/login_bgm-light.ogg');
    }
    await this.locateAndMountMissingPaks(musicCandidates, null);
    const oggs = this.listEntries('.ogg');
    const oggsByLower = new Map(oggs.map((e) => [e.toLowerCase(), e]));
    let musicTrack = null;
    for (const cand of musicCandidates) {
      const hit = oggsByLower.get(cand) || oggs.find((e) => e.toLowerCase().endsWith('/' + cand.split('/').pop()));
      if (hit) { musicTrack = hit; break; }
    }
    if (!musicTrack) {
      musicTrack = oggs.find((e) => /login_bgm-main\.ogg$/i.test(e)) || oggs.find((e) => /login_bgm-light\.ogg$/i.test(e)) || null;
    }

    const charSelectAnchors = {};
    const customAnchors = {};
    const raceShowcaseEntities = [];
    const classAnchors = {};
    const particleEmitters = [];
    const deferredLights = [];
    if (missionXmlText) {
      if (isLoginScene) {
        for (const m of missionXmlText.matchAll(/<Entity\b([^>]*Name="(?:Character_Position_|CLASS_Position_)[^"]*"[^>]*)>([\s\S]*?)<\/Entity>/gi)) {
          const ea = this._parseXmlAttrMap(m[1]);
          const p = (ea.Pos || '').split(',').map(Number);
          const a = (ea.Angles || '0,0,180').split(',').map(Number);
          if (p.length < 3 || !p.every(Number.isFinite)) continue;
          const webPos = [p[0], p[2], -p[1]];
          const yawRad = ((Number(a[2]) || 0) * Math.PI) / 180.0;
          const anglesDeg = [Number(a[0]) || 0, Number(a[1]) || 0, Number(a[2]) || 0];
          const nm = ea.Name || '';
          if (/^Character_Position_(?:LSelect|DSelect)$/i.test(nm)) {
            charSelectAnchors[/LSelect/i.test(nm) ? 'light' : 'dark'] = { pos: webPos, yawRad, anglesDeg };
          } else if (/^Character_Position_(?:Lcustom|Dcustom)$/i.test(nm)) {
            customAnchors[/Lcustom/i.test(nm) ? 'light' : 'dark'] = { pos: webPos, yawRad, anglesDeg };
          } else if (/^Character_Position_(?:L_New|D_New)$/i.test(nm)) {
            const pMatch = m[2].match(/<Properties\s+([^>]*?)\/?>/i);
            const pa = pMatch ? this._parseXmlAttrMap(pMatch[1]) : {};
            raceShowcaseEntities.push({
              name: nm,
              side: /L_New/i.test(nm) ? 'light' : 'dark',
              pos: webPos,
              yawRad,
              anglesDeg,
              modelPath: String(pa.object_Model || '').replace(/\\/g, '/').toLowerCase()
            });
          } else if (/^CLASS_Position_[LD]\d+$/i.test(nm)) {
            classAnchors[nm.toUpperCase()] = { pos: webPos, yawRad, anglesDeg };
          }
        }
      }

      const camPos = cameraPreset?.pos || (Array.isArray(options?.focusPos) ? options.focusPos : null);
      const isSelectMode = Boolean(wantCamName && /^camera_select/i.test(wantCamName));
      const isRaceMode = Boolean(wantCamName && /^camera_race/i.test(wantCamName));
      const isClassMode = Boolean(wantCamName && /^camera_(?:light|dark)_/i.test(wantCamName));
      const isCustomMode = Boolean(wantCamName && /^camera_custom/i.test(wantCamName));
      const isLoginCamera = Boolean(isLoginScene && !isSelectMode && !isRaceMode && !isClassMode && !isCustomMode);
      const layerMatchesContext = (layerName = '') => {
        if (!isLoginScene) return true;
        if (isSelectMode) return /^(?:select_fx|select_\[character\]|fx)$/i.test(layerName);
        if (isRaceMode) return /^select_\[race\]$/i.test(layerName);
        if (isClassMode) return /^select_\[class\]$/i.test(layerName);
        if (isCustomMode) return /^customization$/i.test(layerName);
        if (isLoginCamera) return /^(?:login_screen|fx)$/i.test(layerName) || /login/i.test(layerName);
        return true;
      };
      const withinFocus = (posArr, maxR = 260) => {
        if (!camPos) return true;
        const dx = posArr[0] - camPos[0];
        const dy = posArr[1] - camPos[1];
        const dz = posArr[2] - camPos[2];
        return (dx * dx + dy * dy + dz * dz) <= maxR * maxR;
      };
      const focusMaxR = isCustomMode ? 24 : (isRaceMode ? 45 : (isClassMode ? 80 : (isSelectMode ? 120 : (isLoginScene ? 450 : 280))));

      for (const m of missionXmlText.matchAll(/<Entity\b([^>]*EntityClass="ParticleEffect"[^>]*)>([\s\S]*?)<\/Entity>/gi)) {
        const ea = this._parseXmlAttrMap(m[1]);
        const layer = ea.Layer || '';
        const p = (ea.Pos || '').split(',').map(Number);
        if (p.length < 3 || !p.every(Number.isFinite)) continue;
        const webPos = [p[0], p[2], -p[1]];
        if (!layerMatchesContext(layer)) continue;
        if (isLoginScene && !withinFocus(webPos, focusMaxR)) continue;

        const propMatch = m[2].match(/<Properties\s+([^>]*?)\/?>/i);
        const pa = propMatch ? this._parseXmlAttrMap(propMatch[1]) : {};
        if (pa.bActive === '0') continue;
        const eScaleParts = (ea.Scale || '1,1,1').split(',').map(Number);
        const entScale = Number.isFinite(eScaleParts[0]) ? eScaleParts[0] : 1.0;
        const propScale = Number(pa.Scale);
        particleEmitters.push({
          name: ea.Name || 'ParticleEffect',
          layer,
          pos: webPos,
          scale: entScale * (Number.isFinite(propScale) && propScale > 0 ? propScale : 1.0),
          effectName: pa.ParticleEffect || ea.Name || 'default'
        });
      }

      for (const m of missionXmlText.matchAll(/<Entity\b([^>]*EntityClass="DeferredLight"[^>]*)>([\s\S]*?)<\/Entity>/gi)) {
        const ea = this._parseXmlAttrMap(m[1]);
        const layer = ea.Layer || '';
        const p = (ea.Pos || '').split(',').map(Number);
        if (p.length < 3 || !p.every(Number.isFinite)) continue;
        const webPos = [p[0], p[2], -p[1]];
        const dlMaxR = isSelectMode ? 220 : focusMaxR;
        if (!layerMatchesContext(layer) && !(isSelectMode && withinFocus(webPos, dlMaxR))) continue;
        if (isLoginScene && !withinFocus(webPos, dlMaxR)) continue;

        const propMatch = m[2].match(/<Properties\s+([^>]*?)\/?>/i);
        const pa = propMatch ? this._parseXmlAttrMap(propMatch[1]) : {};
        if (pa.bActive === '0') continue;
        const clr = parseRgb255(pa.clrDiffuse || '1,1,1', [1.0, 0.9, 0.75]);
        // CryEngine clrDiffuse in Mission XML may already be normalized [0..1]
        const rawParts = (pa.clrDiffuse || '1,1,1').split(',').map(Number);
        const normColor = (rawParts.length >= 3 && rawParts.every(Number.isFinite) && Math.max(...rawParts) <= 1.0)
          ? [rawParts[0], rawParts[1], rawParts[2]]
          : clr;
        const mult = Number(pa.DiffuseMultiplier);
        const outerR = Number(pa.OuterRadius);
        const isSmallRedRim = isClassMode && normColor[0] > 0.75 && normColor[1] < 0.45 && (outerR || 2) <= 3.0;
        deferredLights.push({
          name: ea.Name || 'DeferredLight',
          layer,
          pos: webPos,
          color: isSmallRedRim ? [0.52, 0.72, 1.0] : normColor,
          intensity: (Number.isFinite(mult) && mult > 0 ? mult : 1.0) * (isSmallRedRim ? 0.35 : 1.0),
          radius: Number.isFinite(outerR) && outerR > 0 ? outerR : 8.0
        });
      }
      if (isSelectMode && cameraPreset?.pos) {
        // Inject warm sanctuary candelabra rim lights flanking the character dais (matches env_lf_fire.fire.candle positions)
        const isDarkSelect = /dark/i.test(wantCamName || '');
        const candleCoords = isDarkSelect
          ? [[1407.77, 280.1, -1063.2], [1412.84, 280.1, -1062.8]]
          : [[1427.52, 280.1, -1056.3], [1432.60, 280.1, -1056.3]];
        for (let ci = 0; ci < candleCoords.length; ci++) {
          deferredLights.push({
            name: `Sanctuary_Candle_Light_${ci}`,
            layer: 'Select_FX',
            pos: candleCoords[ci],
            color: [1.0, 0.68, 0.34],
            intensity: 1.35,
            radius: 14.0
          });
        }
      }
    }

    const ambientSpots = [];
    const suppressLoginSpots = isLoginScene && Boolean(
      wantCamName && (/^camera_(?:light|dark)_/i.test(wantCamName) || /^camera_custom/i.test(wantCamName) || /^camera_race/i.test(wantCamName))
    );
    if (missionXmlText && !suppressLoginSpots) {
      const camPos = cameraPreset?.pos || (Array.isArray(options?.focusPos) ? options.focusPos : null);
      const isSelectMode = Boolean(wantCamName && /^camera_select/i.test(wantCamName));
      const isLoginCamera = Boolean(isLoginScene && !isSelectMode);
      for (const m of missionXmlText.matchAll(/<Entity\b([^>]*EntityClass="SoundSpot"[^>]*)>([\s\S]*?)<\/Entity>/gi)) {
        const ea = this._parseXmlAttrMap(m[1]);
        const layer = ea.Layer || '';
        if (isLoginCamera && !/login|ambient/i.test(layer)) continue;
        if (isSelectMode && !/select|ambient/i.test(layer)) continue;
        const p = (ea.Pos || '').split(',').map(Number);
        if (p.length < 3 || !p.every(Number.isFinite)) continue;
        const webPos = [p[0], p[2], -p[1]];
        if (isLoginScene && camPos && Math.hypot(webPos[0] - camPos[0], webPos[1] - camPos[1], webPos[2] - camPos[2]) > 140) continue;
        const propMatch = m[2].match(/<Properties\s+([^>]*?)\/?>/i);
        const pa = propMatch ? this._parseXmlAttrMap(propMatch[1]) : {};
        if (pa.bPlay === '0' || pa.bEnabled === '0') continue;
        const rawFile = String(pa.sndSource || pa.sndSoundFile || pa.sndsound || '').replace(/\\/g, '/').replace(/^\/+/, '').trim();
        if (!rawFile) continue;
        const volRaw = Number(pa.iVolume);
        const volume = Number.isFinite(volRaw) ? Math.max(0.05, Math.min(1.0, volRaw > 1 ? (volRaw / 255.0) : volRaw)) : 0.35;
        ambientSpots.push({
          name: ea.Name || 'SoundSpot',
          layer,
          pos: webPos,
          path: rawFile.toLowerCase(),
          volume: Math.min(0.42, volume * 0.65),
          loop: pa.bLoop !== '0',
          minDist: Math.max(2, Number(pa.InnerRadius) || 8),
          maxDist: Math.max(20, Number(pa.OuterRadius) || 80)
        });
      }
      const hasLoginV5Ambient = isLoginCamera && ambientSpots.some((s) => /login_ambient_5/i.test(s.layer || ''));
      if (hasLoginV5Ambient) {
        for (let i = ambientSpots.length - 1; i >= 0; i--) {
          if (!/login_ambient_5/i.test(ambientSpots[i].layer || '')) ambientSpots.splice(i, 1);
        }
      }
      if (ambientSpots.length > 0) {
        await this.locateAndMountMissingPaks(ambientSpots.map((s) => s.path), null);
      }
    }

    // Load native staticdeferredlights.lst (220B CryEngine v3 light records) for world maps
    if (!isLoginScene) {
      try {
        const sdlBytes = await this.readEntryBytesAsync(`${levelPrefix}/staticdeferredlights.lst`);
        if (sdlBytes && sdlBytes.byteLength >= 16) {
          const staticLights = parseStaticDeferredLightsLst(sdlBytes);
          for (let li = 0; li < staticLights.length; li++) {
            deferredLights.push(staticLights[li]);
          }
        }
      } catch { }
      try {
        const plBytes = await this.readEntryBytesAsync(`${levelPrefix}/particles.lst`);
        if (plBytes && plBytes.byteLength >= 8) particleEmitters.push(...parseParticlesLst(plBytes));
      } catch { }
    }
    let waterMaterials = { byKey: new Map(), defaultWaterTint: null };
    let worldWaterTexBundle = null;
    if (!isLoginScene) {
      try {
        const matBytes = await this.readEntryBytesAsync(`${levelPrefix}/materials.xml`);
        if (matBytes && matBytes.byteLength > 0) {
          waterMaterials = parseLevelWaterMaterialsXml(new TextDecoder('utf-8').decode(matBytes));
        }
      } catch { }
      try {
        await this.locateAndMountMissingPaks?.(['textures/waterbump.dds', 'textures/water_ripples.dds'], null);
        const [wb, wr] = await Promise.all([
          this.loadDdsFromPakAsync('textures/waterbump.dds').catch(() => null),
          this.loadDdsFromPakAsync('textures/water_ripples.dds').catch(() => null)
        ]);
        if (wb || wr) worldWaterTexBundle = { normal: wb, diffuse: wr };
      } catch { }
    }

    const visAreas = this._parseVisAreasFromMissionXml(missionXmlText);
    const waterVolumeProps = this._buildWaterVolumePropsFromMissionXml(
      missionXmlText,
      isLoginScene ? (cameraPreset?.pos || (Array.isArray(options?.focusPos) ? options.focusPos : null)) : null,
      isLoginScene ? 220 : 1e9,
      { isLoginScene, waterMaterials, worldWaterTexBundle }
    );
    if (waterVolumeProps.length > 0) {
      worldProps.push(...waterVolumeProps);
    }
    if (!isLoginScene && missionXmlText) {
      const animatedProps = await hydrateAnimatedWorldPropsAsync(this, missionXmlText, Array.isArray(options?.focusPos) ? options.focusPos : null, 450).catch(() => []);
      if (animatedProps.length > 0) worldProps.push(...animatedProps);
    }

    return {
      levelName,
      levelInfo,
      rawBrushScene: brushScene,
      rawObjectsScene: objectsScene,
      visAreas,
      levelWaterTint: waterMaterials.defaultWaterTint || [0.10, 0.35, 0.36],
      cameraPreset,
      camerasByName,
      charSelectAnchors,
      customAnchors,
      raceShowcaseEntities,
      classAnchors,
      particleEmitters,
      deferredLights,
      ambientSpots,
      environmentLighting,
      skyboxFaces,
      skydome,
      worldProps,
      timeEnv: activeTimeEnv,
      audioCatalog: {
        uiClick: oggs.find((e) => /(?:^|\/)01open\.ogg$/i.test(e)) || oggs[0] || null,
        musicTrack
      }
    };
  },

  _buildWaterVolumePropsFromMissionXml(missionXmlText, focusPos = null, maxDist = 220, ctx = {}) {
    return buildWaterVolumePropsFromMissionXml(missionXmlText, focusPos, maxDist, ctx);
  },

  _parseVisAreasFromMissionXml(missionXmlText) {
    return parseVisAreasFromMissionXml(missionXmlText);
  }
};
