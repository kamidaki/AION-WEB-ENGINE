// frontend/js/wasm/WasmLevelSceneLoader.js
// Level scene XML/skybox/VisArea loader and mission asset assembly.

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

  async loadLevelSceneAssets(levelName = 'login', onProgress = () => { }, options = {}) {
    await this.init();
    const isLoginScene = /^login$/i.test(levelName);
    const levelPrefix = `levels/${String(levelName || 'login').toLowerCase()}`;
    const availablePaks = this.mountedPaks.length > 0 ? await (async () => {
      try {
        const r = await fetch(`/api/byoc/paks?lang=${encodeURIComponent(this.clientConfig?.activeLanguage || 'bra')}`);
        if (r.ok) { const j = await r.json(); return j.paks || []; }
      } catch { }
      return [];
    })() : [];

    // 1. Read mission_mission0.xml & leveldata.xml from mounted Level.pak / loose cache
    let missionXmlText = '';
    const missionBytes = await this.readEntryBytesAsync(`${levelPrefix}/mission_mission0.xml`);
    if (missionBytes && missionBytes.byteLength > 0) {
      missionXmlText = new TextDecoder('utf-8').decode(missionBytes);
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
      timeEnvs.find((t) => /^daylight$/i.test(t.name || '')) ||
      timeEnvs.find((t) => /^default$/i.test(t.name || '')) ||
      timeEnvs[0] ||
      {};

    const cameraSources = [];
    for (const m of missionXmlText.matchAll(/<Entity\s+([^>]*EntityClass="CameraSource"[^>]*?)\/?>/gi)) {
      cameraSources.push(this._parseXmlAttrMap(m[1]));
    }
    const wantCamName = options?.cameraName ? String(options.cameraName).toLowerCase() : '';
    const activeCamRaw =
      (wantCamName ? cameraSources.find((c) => (c.Name || '').toLowerCase() === wantCamName) : null) ||
      (isLoginScene ? (cameraSources.find((c) => /^camera_login_07$/i.test(c.Name || '')) || cameraSources.find((c) => /^camera_login/i.test(c.Name || '')) || cameraSources[0]) : null) ||
      null;

    let cameraPreset = null;
    if (activeCamRaw && activeCamRaw.Pos) {
      const p = activeCamRaw.Pos.split(',').map(Number);
      const a = (activeCamRaw.Angles || '0,0,90').split(',').map(Number);
      if (p.length >= 3 && p.every(Number.isFinite)) {
        const pitchRad = (Number(a[0]) || 0) * (Math.PI / 180.0);
        const yawRad = (Number(a[2]) || 0) * (Math.PI / 180.0);
        // CryEngine CameraSource looks along -Y_cry at Angles=(0,0,0), turning +X at Yaw=+90
        const fxCry = Math.sin(yawRad) * Math.cos(pitchRad);
        const fyCry = -Math.cos(yawRad) * Math.cos(pitchRad);
        const fzCry = -Math.sin(pitchRad);
        const fovRad = Number(activeCamRaw.FOV);
        cameraPreset = {
          name: activeCamRaw.Name || 'Camera_Login_07',
          pos: [p[0], p[2], -p[1]],
          dir: [fxCry, fzCry, -fyCry],
          fovRad: Number.isFinite(fovRad) && fovRad > 0.2 ? fovRad : 1.5708,
          fovIsHorizontal: true,
          near: 0.5,
          far: Math.max(4000, Number(activeTimeEnv.view_dist) * 2.5 || 5000),
          allowOrbit: !isLoginScene,
          disableHoverParallax: isLoginScene
        };
      }
    }

    const parseRgb255 = (str, fallback) => {
      if (!str) return fallback;
      const parts = str.split(',').map((s) => Math.max(0, Math.min(1, Number(s) / 255.0)));
      return parts.length >= 3 && parts.every(Number.isFinite) ? [parts[0], parts[1], parts[2]] : fallback;
    };
    const sunMatch = missionXmlText.match(/<Lighting_000\s+([^>]+?)\/?>/i);
    const sunAttrs = sunMatch ? this._parseXmlAttrMap(sunMatch[1]) : {};
    const sunVecRaw = (sunAttrs.SunVector || '0.64,0.71,0.29').split(',').map(Number);
    const fogEnd = Math.max(100, Number(activeTimeEnv.fog_end) || 1200);
    const environmentLighting = {
      sunDir: sunVecRaw.length >= 3 ? [sunVecRaw[0], Math.abs(sunVecRaw[2]) || 0.35, -sunVecRaw[1]] : [0.58, 0.45, -0.68],
      sunColor: parseRgb255(activeTimeEnv.env_color, [0.95, 0.85, 0.72]),
      ambientColor: [0.42, 0.46, 0.54],
      fogColor: parseRgb255(activeTimeEnv.fog_color, [0.85, 0.80, 0.72]),
      fogDensity: Number((0.45 / fogEnd).toFixed(6))
    };

    // 2. Dynamically mount & load SkyBox + SkyDome referenced by TimeEnvOption
    const skyboxFaces = [];
    if (activeTimeEnv.sky_box_name && availablePaks.length > 0) {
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
        skyboxFaces.push(...this._buildCrySkyboxFaces(t12, t34, t5));
      }
    }

    let skydome = null;
    if (activeTimeEnv.skydome_name) {
      const domeXmlName = `${activeTimeEnv.skydome_name.split('.')[0].toLowerCase()}.xml`;
      const xmlMatch = this.listEntries('.xml').find((e) => e.toLowerCase().endsWith(`/${domeXmlName}`) || e.toLowerCase() === domeXmlName);
      if (xmlMatch) {
        const decoded = await this.decodeXmlFromPakAsync(xmlMatch);
        const paramsNode = decoded?.tree?.children?.find((c) => /skydome/i.test(c.tag))?.children?.find((c) => /params/i.test(c.tag));
        const domeCgfPath = paramsNode?.attrs?.path?.replace(/\\/g, '/').toLowerCase();
        if (domeCgfPath) {
          onProgress?.(`MONTANDO SKYDOME: ${domeCgfPath.split('/').pop()}...`);
          await this.locateAndMountMissingPaks([domeCgfPath], onProgress);
          const domeMesh = await this.loadCgfFromPakAsync(domeCgfPath, 0.01);
          if (domeMesh) {
            const mtl = domeMesh.material || {};
            const texRefs = [mtl.diffuseTex, mtl.emissiveTex].filter(Boolean);
            await this.locateAndMountMissingPaks(texRefs, onProgress);
            const allDds = this.listEntries('.dds');
            const matBundle = await this.loadMaterialBundleForMesh(domeMesh, null, allDds);
            skydome = { mesh: domeMesh, materialBundle: matBundle };
          }
        }
      }
    }

    // 3. Dynamically resolve brush.lst instances near focus point / active camera
    // (For full-map streaming on non-login levels, rawBrushScene + rawObjectsScene + levelInfo are also returned.)
    const worldProps = [];
    const levelInfo = isLoginScene ? null : await this.parseLevelDataXml(levelName);
    const [brushScene, objectsScene] = await Promise.all([
      this.loadBrushScene(`${levelPrefix}/brush.lst`, 1.0),
      isLoginScene ? Promise.resolve(null) : this.loadObjectsLstScene(`${levelPrefix}/objects.lst`, levelInfo?.mapWorldSize || 3072.0)
    ]);
    const shouldPreloadSubset = isLoginScene;
    if (brushScene && brushScene.instances.length > 0 && shouldPreloadSubset) {
      const focusPos = Array.isArray(options?.focusPos) && options.focusPos.length >= 3
        ? options.focusPos
        : (cameraPreset?.pos || [0, 0, 0]);
      const isSelectCam = isLoginScene && /^camera_select/i.test(cameraPreset?.name || '');
      const hasV5SelectRoom = isSelectCam && brushScene.geoms.some((g) => /login_c50_select/i.test(g || ''));
      const maxBrushDist = isSelectCam ? 16.0 : (isLoginScene ? 750.0 : 300.0);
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
          nearby.push({ inst, geomPath, dist });
        }
      }
      nearby.sort((a, b) => a.dist - b.dist);
      const activeInstances = nearby.slice(0, isLoginScene ? 48 : 160);
      if (activeInstances.length > 0) {
        onProgress?.(`RESOLVENDO ${activeInstances.length} OBJETOS DE ${levelName.toUpperCase()}...`);
        const uniqueGeoms = [...new Set(activeInstances.map((x) => x.geomPath))];
        await this.locateAndMountMissingPaks(uniqueGeoms, onProgress);

        const loadedGeoms = new Map();
        const ddsToLocate = new Set();
        for (const gp of uniqueGeoms) {
          if (gp.toLowerCase().endsWith('.cga') && typeof this.loadCgaFromPakAsync === 'function') {
            const cga = await this.loadCgaFromPakAsync(gp, 0.01);
            if (cga && cga.ok) {
              loadedGeoms.set(gp, cga);
              continue;
            }
          }
          const mesh = await this.loadCgfFromPakAsync(gp, 0.01);
          if (mesh) {
            loadedGeoms.set(gp, mesh);
            const mtl = mesh.material || {};
            if (mtl.diffuseTex) ddsToLocate.add(mtl.diffuseTex);
            if (mtl.normalTex) ddsToLocate.add(mtl.normalTex);
            if (mtl.specularTex) ddsToLocate.add(mtl.specularTex);
            if (mtl.emissiveTex) ddsToLocate.add(mtl.emissiveTex);
          }
        }
        if (ddsToLocate.size > 0) {
          onProgress?.('CARREGANDO TEXTURAS DDS DA CENA...');
          await this.locateAndMountMissingPaks([...ddsToLocate], onProgress);
        }
        const allDds = this.listEntries('.dds');
        const matBundles = new Map();
        for (const [gp, mesh] of loadedGeoms.entries()) {
          if (mesh.isCga && mesh.materialBundle) {
            matBundles.set(gp, mesh.materialBundle);
          } else {
            matBundles.set(gp, await this.loadMaterialBundleForMesh(mesh, null, allDds));
          }
        }

        for (let idx = 0; idx < activeInstances.length; idx++) {
          const { inst, geomPath } = activeInstances[idx];
          const mesh = loadedGeoms.get(geomPath);
          if (!mesh) continue;
          const mb = matBundles.get(geomPath) || {};
          const shader = String(mb.shaderName || mesh.material?.shaderName || '');
          const opacity = mb.opacity ?? mesh.material?.opacity ?? 1.0;
          const isUnlitBg = /nolight|sky|aion_bg_/i.test(shader);
          const isTransparent =
            opacity < 0.999 ||
            (mb.diffuse && mb.diffuse.bcFormat === 4) ||
            /deform|flicker|transparent|cloud/i.test(shader);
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
            ignoreFog: isUnlitBg ? 1.0 : 0.0,
            isTransparent,
            depthWrite: !isTransparent,
            alphaTest: mesh.material?.alphaTest || 0.0,
            opacity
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

    // 4. Dynamically resolve authentic Login BGM from Sounds/music if not yet mounted
    const musicCandidates = ['sounds/music/login_bgm-main.ogg', 'sounds/music/login_bgm-light.ogg'];
    await this.locateAndMountMissingPaks(musicCandidates, null);
    const oggs = this.listEntries('.ogg');
    const musicTrack =
      oggs.find((e) => /login_bgm-main\.ogg$/i.test(e)) ||
      oggs.find((e) => /login_bgm-light\.ogg$/i.test(e)) ||
      null;

    const charSelectAnchors = {};
    const particleEmitters = [];
    const deferredLights = [];
    if (missionXmlText) {
      if (isLoginScene) {
        for (const m of missionXmlText.matchAll(/<Entity\s+([^>]*Name="Character_Position_(?:LSelect|DSelect)"[^>]*?)\/?>/gi)) {
          const ea = this._parseXmlAttrMap(m[1]);
          const p = (ea.Pos || '').split(',').map(Number);
          const a = (ea.Angles || '0,0,180').split(',').map(Number);
          if (p.length >= 3 && p.every(Number.isFinite)) {
            const key = /LSelect/i.test(ea.Name || '') ? 'light' : 'dark';
            charSelectAnchors[key] = {
              pos: [p[0], p[2], -p[1]],
              yawRad: ((Number(a[2]) || 0) * Math.PI) / 180.0
            };
          }
        }
      }

      const camPos = cameraPreset?.pos || (Array.isArray(options?.focusPos) ? options.focusPos : null);
      const isSelectMode = Boolean(wantCamName && /^camera_select/i.test(wantCamName));
      const isLoginCamera = Boolean(isLoginScene && !isSelectMode);
      const layerMatchesContext = (layerName = '') => {
        if (!isLoginScene) return true;
        if (isSelectMode) return /^(?:select_fx|select_\[race\]|select_\[class\]|customization|fx)$/i.test(layerName);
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

      for (const m of missionXmlText.matchAll(/<Entity\b([^>]*EntityClass="ParticleEffect"[^>]*)>([\s\S]*?)<\/Entity>/gi)) {
        const ea = this._parseXmlAttrMap(m[1]);
        const layer = ea.Layer || '';
        const p = (ea.Pos || '').split(',').map(Number);
        if (p.length < 3 || !p.every(Number.isFinite)) continue;
        const webPos = [p[0], p[2], -p[1]];
        if (!layerMatchesContext(layer) && !withinFocus(webPos, 160)) continue;
        if (!withinFocus(webPos, isLoginScene ? 450 : 280)) continue;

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
        if (!layerMatchesContext(layer) && !withinFocus(webPos, 160)) continue;
        if (!withinFocus(webPos, isLoginScene ? 450 : 280)) continue;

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
        deferredLights.push({
          name: ea.Name || 'DeferredLight',
          layer,
          pos: webPos,
          color: normColor,
          intensity: Number.isFinite(mult) && mult > 0 ? mult : 1.0,
          radius: Number.isFinite(outerR) && outerR > 0 ? outerR : 8.0
        });
      }
    }

    const visAreas = this._parseVisAreasFromMissionXml(missionXmlText);

    return {
      levelName,
      levelInfo,
      rawBrushScene: brushScene,
      rawObjectsScene: objectsScene,
      visAreas,
      cameraPreset,
      charSelectAnchors,
      particleEmitters,
      deferredLights,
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

  _parseVisAreasFromMissionXml(missionXmlText) {
    if (!missionXmlText) return [];
    const out = [];
    for (const m of missionXmlText.matchAll(/<Object\b([^>]*Type="(?:VisArea|Portal)"[^>]*)>([\s\S]*?)<\/Object>/gi)) {
      const attrs = this._parseXmlAttrMap(m[1]);
      const type = String(attrs.Type || '');
      const height = Math.max(0.5, Number(attrs.Height) || 8.0);
      const pts = [];
      for (const pm of m[2].matchAll(/<Point\b([^>]+?)\/?>/gi)) {
        const pa = this._parseXmlAttrMap(pm[1]);
        const coords = (pa.Pos || '').split(',').map(Number);
        if (coords.length >= 3 && coords.every(Number.isFinite)) {
          pts.push([coords[0], coords[2], -coords[1]]);
        }
      }
      if (pts.length < 3) continue;
      let minX = Infinity, minY = Infinity, minZ = Infinity;
      let maxX = -Infinity, maxZ = -Infinity;
      for (const p of pts) {
        if (p[0] < minX) minX = p[0];
        if (p[0] > maxX) maxX = p[0];
        if (p[1] < minY) minY = p[1];
        if (p[2] < minZ) minZ = p[2];
        if (p[2] > maxZ) maxZ = p[2];
      }
      const maxY = minY + height;
      const parseRgb = (str, fallback) => {
        const parts = String(str || '').split(',').map(Number);
        return (parts.length >= 3 && parts.every(Number.isFinite)) ? [parts[0], parts[1], parts[2]] : fallback;
      };
      out.push({
        name: attrs.Name || type,
        isPortal: /^Portal$/i.test(type),
        affectedBySun: attrs.AffectedBySun !== '0',
        skyOnly: attrs.SkyOnly === '1',
        hideEntitiesThroughPortals: attrs.HideEntitiesThroughPortals === '1',
        viewDistRatio: Number(attrs.ViewDistRatio) || 100,
        ambientColor: parseRgb(attrs.AmbientColor, [0.45, 0.45, 0.45]),
        dynAmbientColor: parseRgb(attrs.DynAmbientColor, [0, 0, 0]),
        height,
        minY,
        maxY,
        bounds: [minX, minY, minZ, maxX, maxY, maxZ],
        polygonXZ: pts.map((p) => [p[0], p[2]])
      });
    }
    return out;
  }
};
