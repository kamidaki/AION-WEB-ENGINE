// frontend/js/wasm/WasmCatalogBridge.js
// Binary XML 0x80, HTML 0x81, L10N strings, items/NPCs/skills/quests/flypaths/zonemaps/goodslists catalog indexers.

export const wasmCatalogMethods = {
  resetXmlSystem() {
    if (this.initialized) this.module._aion_xml_reset();
  },

  decodeXmlBytes(virtualName, dataBytes) {
    if (!this.initialized || !dataBytes) return { ok: false, rootTag: '', nodeCount: 0, tree: null };
    const bytes = dataBytes instanceof Uint8Array ? dataBytes : new Uint8Array(dataBytes);
    if (bytes.byteLength === 0) return { ok: false, rootTag: '', nodeCount: 0, tree: null };
    const m = this.module;
    const ptr = m._malloc(bytes.byteLength);
    try {
      m.HEAPU8.set(bytes, ptr);
      const ok = Boolean(this._withCStr(virtualName || 'memory.xml', (np) => m._aion_xml_decode_bytes(np, ptr, bytes.byteLength)));
      const jsonStr = ok ? m.UTF8ToString(m._aion_xml_get_json()) : '';
      let tree = null;
      if (jsonStr) {
        try { tree = JSON.parse(jsonStr); } catch { }
      }
      return {
        ok,
        rootTag: m.UTF8ToString(m._aion_xml_get_root_tag()),
        nodeCount: m._aion_xml_get_node_count(),
        decodedCount: m._aion_xml_get_decoded_count(),
        tree
      };
    } finally {
      m._free(ptr);
    }
  },

  async decodeXmlFromPakAsync(virtualPath) {
    if (!this.initialized || !virtualPath) return { ok: false, rootTag: '', nodeCount: 0, tree: null };
    if (!(await this.ensureEntryAvailable(virtualPath))) return { ok: false, rootTag: '', nodeCount: 0, tree: null };
    const m = this.module;
    const ok = Boolean(this._withCStr(virtualPath, (p) => m._aion_xml_decode_from_pak(p)));
    const jsonStr = ok ? m.UTF8ToString(m._aion_xml_get_json()) : '';
    let tree = null;
    if (jsonStr) {
      try { tree = JSON.parse(jsonStr); } catch { }
    }
    return {
      ok,
      path: virtualPath,
      rootTag: ok ? m.UTF8ToString(m._aion_xml_get_root_tag()) : '',
      nodeCount: ok ? m._aion_xml_get_node_count() : 0,
      decodedCount: m._aion_xml_get_decoded_count(),
      tree
    };
  },

  async loadMaterialsFromPakAsync(virtualPath) {
    if (!this.initialized || !virtualPath) return { ok: false, materialCount: 0, materials: [] };
    if (!(await this.ensureEntryAvailable(virtualPath))) return { ok: false, materialCount: 0, materials: [] };
    const m = this.module;
    const ok = Boolean(this._withCStr(virtualPath, (p) => m._aion_xml_load_materials_from_pak(p)));
    let materials = [];
    try {
      materials = JSON.parse(m.UTF8ToString(m._aion_xml_get_materials_json()) || '[]');
    } catch { }
    return {
      ok,
      materialCount: m._aion_xml_get_material_count(),
      materials
    };
  },

  async loadStringsFromPakAsync(virtualPath) {
    if (!this.initialized || !virtualPath) return { count: 0, totalStrings: 0 };
    if (!(await this.ensureAllEntryLayersAvailable(virtualPath))) return { count: 0, totalStrings: this.module._aion_xml_get_string_count() };
    const m = this.module;
    const count = this._withCStr(virtualPath, (p) => m._aion_xml_load_strings_from_pak(p));
    this.evictCachedEntry(virtualPath);
    return { count, totalStrings: m._aion_xml_get_string_count() };
  },

  async reloadXmlFromClient(virtualPath) {
    if (!this.initialized || !virtualPath) return { ok: false, rootTag: '', nodeCount: 0, tree: null };
    const cleanPath = String(virtualPath).trim().replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
    try {
      const res = await fetch('/api/vfs/locate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paths: [cleanPath], lang: this.clientConfig?.activeLanguage || null })
      });
      if (res.ok) {
        const json = await res.json();
        const match = json?.matches?.[cleanPath];
        if (match?.loose && match.relPath) {
          await this.mountLooseFileFromUrl(
            cleanPath,
            `/api/vfs/file?path=${encodeURIComponent(match.relPath)}&nocache=${Date.now()}`,
            { bypassCache: true }
          );
        }
      }
    } catch { }
    const decoded = await this.decodeXmlFromPakAsync(cleanPath);
    if (decoded.ok && this.uiScreens) {
      for (const [k, scr] of Object.entries(this.uiScreens)) {
        if (scr?.path?.toLowerCase() === cleanPath) {
          this.uiScreens[k] = {
            path: cleanPath,
            rootTag: decoded.rootTag,
            nodeCount: decoded.nodeCount,
            tree: decoded.tree
          };
        }
      }
    }
    return decoded;
  },

  lookupString(strKey) {
    if (!this.initialized || !strKey) return '';
    return this._withCStr(strKey, (kp) => this.module.UTF8ToString(this.module._aion_xml_lookup_string(kp)));
  },

  lookupStringById(id) {
    if (!this.initialized || !id || typeof this.module._aion_xml_lookup_string_by_id !== 'function') return '';
    return this.module.UTF8ToString(this.module._aion_xml_lookup_string_by_id(id >>> 0));
  },

  async indexItemsCatalogFromPakAsync(virtualPath = 'items/client_items.xml') {
    if (!this.initialized || typeof this.module._aion_xml_index_items_from_pak !== 'function') return 0;
    if (!(await this.ensureEntryAvailable(virtualPath))) return 0;
    const count = this._withCStr(virtualPath, (p) => this.module._aion_xml_index_items_from_pak(p));
    this.evictCachedEntry(virtualPath);
    return count;
  },

  lookupItemById(itemId) {
    const id = Number(itemId);
    if (!this.initialized || !Number.isFinite(id) || id <= 0 || typeof this.module._aion_xml_lookup_item_json !== 'function') return null;
    if (!this._itemJsonCache) this._itemJsonCache = new Map();
    if (this._itemJsonCache.has(id)) return this._itemJsonCache.get(id);
    const json = this.module.UTF8ToString(this.module._aion_xml_lookup_item_json(id >>> 0));
    let parsed = null;
    if (json) {
      try { parsed = JSON.parse(json); } catch { }
    }
    this._itemJsonCache.set(id, parsed);
    return parsed;
  },

  lookupItemByName(itemName) {
    const key = String(itemName || '').trim().toLowerCase();
    if (!this.initialized || !key || typeof this.module._aion_xml_lookup_item_by_name_json !== 'function') return null;
    if (!this._itemByNameJsonCache) this._itemByNameJsonCache = new Map();
    if (this._itemByNameJsonCache.has(key)) return this._itemByNameJsonCache.get(key);
    const json = this._withCStr(key, (p) => this.module.UTF8ToString(this.module._aion_xml_lookup_item_by_name_json(p)));
    let parsed = null;
    if (json) {
      try { parsed = JSON.parse(json); } catch { }
    }
    this._itemByNameJsonCache.set(key, parsed);
    return parsed;
  },

  async ensureItemAndNpcCatalogsAsync() {
    if (!this.initialized) return { items: 0, npcs: 0 };
    if (!this._itemNpcIndexedPromise) {
      this._itemNpcIndexedPromise = (async () => {
        const xmls = typeof this.listEntries === 'function' ? this.listEntries('.xml') : [];
        const itemsPath = this._resolveCatalogPakPath(xmls, /(?:^|\/)items\/client_items\.xml$/i, null, ['items/client_items.xml', 'data/items/client_items.xml']);
        const npcsPath = this._resolveCatalogPakPath(xmls, /(?:^|\/)npcs\/client_npcs\.xml$/i, null, ['npcs/client_npcs.xml', 'data/npcs/client_npcs.xml']);
        const items = itemsPath ? await this.indexItemsCatalogFromPakAsync(itemsPath) : 0;
        const npcs = npcsPath ? await this.indexNpcsCatalogFromPakAsync(npcsPath) : 0;
        return { items, npcs };
      })().catch(() => ({ items: 0, npcs: 0 }));
    }
    return this._itemNpcIndexedPromise;
  },

  async ensureMovieCatalogsAsync() {
    if (!this.initialized) return { cutscenes: 0, movies: 0 };
    if (!this._movieCatalogPromise) {
      this._movieCatalogPromise = (async () => {
        if (typeof this.ensurePaksMountedForVirtualPaths === 'function') {
          await this.ensurePaksMountedForVirtualPaths(['cutscenes.xml', 'cs_ab1_001.seq']).catch(() => { });
        }
        const xmls = typeof this.listEntries === 'function' ? this.listEntries('.xml') : [];
        let cutscenes = 0;
        for (const cand of ['cutscene/cutscenes.xml', 'cutscenes.xml']) {
          const hit = xmls.find((e) => e.toLowerCase().endsWith(cand)) || cand;
          if (await this.ensureAllEntryLayersAvailable(hit).catch(() => false)) {
            cutscenes += this.movieIndexCatalog(hit, false);
          }
        }
        let movies = 0;
        const mvCand = xmls.find((e) => /(?:^|\/)cutscene\/cutscenemovies\.xml$/i.test(e)) || 'cutscene/cutscenemovies.xml';
        if (await this.ensureAllEntryLayersAvailable(mvCand).catch(() => false)) {
          movies = this.movieIndexCatalog(mvCand, true);
        }
        return { cutscenes, movies };
      })().catch(() => ({ cutscenes: 0, movies: 0 }));
    }
    return this._movieCatalogPromise;
  },

  prewarmSecondaryAssetsInBackground() {
    if (!this.initialized || this._bgPrewarmStarted) return;
    this._bgPrewarmStarted = true;
    const runPrewarm = () => {
      Promise.allSettled([
        this.ensureMovieCatalogsAsync(),
        this.ensurePaksMountedForVirtualPaths?.(['cutscene/cutscenes.xml', 'cs_ab1_001.seq'])
      ]).catch(() => { });
    };
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(() => runPrewarm(), { timeout: 4000 });
    } else {
      setTimeout(runPrewarm, 1500);
    }
  },

  decodeDialogHtmlBytes(dataBytes) {
    if (!this.initialized || !dataBytes || typeof this.module._aion_xml_decode_dialog_html_bytes !== 'function') {
      return { ok: false, html: '' };
    }
    const bytes = dataBytes instanceof Uint8Array ? dataBytes : new Uint8Array(dataBytes);
    if (bytes.byteLength === 0) return { ok: false, html: '' };
    const m = this.module;
    const ptr = m._malloc(bytes.byteLength);
    try {
      m.HEAPU8.set(bytes, ptr);
      const ok = Boolean(m._aion_xml_decode_dialog_html_bytes(ptr, bytes.byteLength));
      const html = ok && typeof m._aion_xml_get_decoded_html === 'function'
        ? m.UTF8ToString(m._aion_xml_get_decoded_html())
        : '';
      return { ok: ok && html.length > 0, html };
    } finally {
      m._free(ptr);
    }
  },

  async decodeDialogHtmlFromPakAsync(virtualPath) {
    if (!this.initialized || !virtualPath || typeof this.module._aion_xml_decode_dialog_html_from_pak !== 'function') {
      return { ok: false, path: virtualPath || '', html: '' };
    }
    if (!(await this.ensureAllEntryLayersAvailable(virtualPath))) {
      return { ok: false, path: virtualPath, html: '' };
    }
    const m = this.module;
    const ok = Boolean(this._withCStr(virtualPath, (p) => m._aion_xml_decode_dialog_html_from_pak(p)));
    const html = ok && typeof m._aion_xml_get_decoded_html === 'function'
      ? m.UTF8ToString(m._aion_xml_get_decoded_html())
      : '';
    return { ok: ok && html.length > 0, path: virtualPath, html };
  },

  async indexNpcsCatalogFromPakAsync(virtualPath = 'npcs/client_npcs.xml') {
    if (!this.initialized || typeof this.module._aion_xml_index_npcs_from_pak !== 'function') return 0;
    if (!(await this.ensureEntryAvailable(virtualPath))) return 0;
    const count = this._withCStr(virtualPath, (p) => this.module._aion_xml_index_npcs_from_pak(p));
    this.evictCachedEntry(virtualPath);
    return count;
  },

  lookupNpcById(npcId) {
    const id = Number(npcId);
    if (!this.initialized || !Number.isFinite(id) || id <= 0 || typeof this.module._aion_xml_lookup_npc_json !== 'function') return null;
    if (!this._npcJsonCache) this._npcJsonCache = new Map();
    if (this._npcJsonCache.has(id)) return this._npcJsonCache.get(id);
    const json = this.module.UTF8ToString(this.module._aion_xml_lookup_npc_json(id >>> 0));
    let parsed = null;
    if (json) {
      try { parsed = JSON.parse(json); } catch { }
    }
    this._npcJsonCache.set(id, parsed);
    return parsed;
  },

  resolveServerDisplayName(serverId) {
    const idNum = Number(serverId);
    if (this._serverListNames?.has(idNum)) {
      return this._serverListNames.get(idNum);
    }
    return Number.isFinite(idNum) && idNum > 0 ? `Server #${idNum}` : '';
  },

  resolveNpcDisplayName(ent) {
    if (!ent) return '';
    const npc = ent.templateId ? this.lookupNpcById(ent.templateId) : null;
    if (npc?.desc) {
      const s = this.lookupString(npc.desc);
      if (s && s !== npc.desc) return s;
    }
    if (ent.l10nId) {
      const s = this.lookupStringById(ent.l10nId);
      if (s) return s;
    }
    if (npc?.name) return npc.name;
    return ent.name || (ent.templateId ? `#${ent.templateId}` : '');
  },

  fixupText(rawText) {
    if (!this.initialized || rawText === undefined || rawText === null) return String(rawText || '');
    return this._withCStr(String(rawText), (tp) => this.module.UTF8ToString(this.module._aion_xml_fixup_text(tp)));
  },

  // ---------- CryNet Wire Crypto & World Entities (Adapter-Profile Driven) ----------

  resolveServerCardMeta(serverId) {
    return this._serverListMeta?.get(Number(serverId)) || null;
  },


  async resolveWorldLevelName(worldId) {
    const idStr = String(worldId || '').trim();
    if (!idStr) return '';
    if (!this._worldIdMapPromise) {
      this._worldIdMapPromise = (async () => {
        const map = new Map();
        await this.locateAndMountMissingPaks?.(['world/worldid.xml', 'worldid.xml']);
        const wid = await this.decodeXmlFromPakAsync('world/worldid.xml');
        for (const node of (wid?.tree?.children || [])) {
          const widVal = String(node?.attrs?.id || '').trim();
          const nm = String(node?.text || node?.attrs?.name || '').trim().toLowerCase();
          if (widVal && nm) map.set(widVal, nm);
        }
        this._worldIdMap = map;
        return map;
      })();
    }
    const map = await this._worldIdMapPromise;
    return map.get(idStr) || '';
  },

  resolveWorldLevelNameSync(worldId) {
    const idStr = String(worldId || '').trim();
    if (!idStr) return '';
    return this._worldIdMap?.get(idStr) || '';
  },

  async resolveWorldDisplayName(worldId) {
    const code = await this.resolveWorldLevelName(worldId);
    if (!code) return String(worldId || '');
    const levelStringsPath = this.listEntries('.xml').find((e) => /(?:^|\/)strings\/client_strings_level\.xml$/i.test(e));
    if (levelStringsPath && !this._levelStringsLoaded) {
      await this.loadStringsFromPakAsync(levelStringsPath);
      this._levelStringsLoaded = true;
    }
    const baseCode = code.toUpperCase();
    const candidates = [baseCode];
    if (/\d[a-z]$/i.test(baseCode)) candidates.push(baseCode.slice(0, -1));
    for (const c of candidates) {
      const key = `STR_ZONE_NAME_${c}`;
      const localized = this.lookupString(key);
      if (localized && localized !== key) return localized;
    }
    return baseCode;
  },

  async ensureClientCatalogsAsync() {
    if (!this._catalogsPromise) {
      this._catalogsPromise = (async () => {
        const stringPaths = [
          'strings/client_strings_ui.xml',
          'strings/client_strings_level.xml',
          'strings/client_strings_msg.xml',
          'strings/client_strings_npc.xml',
          'strings/client_strings_monster.xml',
          'strings/client_strings_etc.xml',
          'strings/client_strings_dic_people.xml',
          'strings/client_strings_dic_monster.xml',
          'strings/client_strings_item.xml',
          'strings/client_strings_item2.xml',
          'strings/client_strings_quest.xml',
          'strings/client_strings_skill.xml',
          'strings/client_strings_pc.xml',
          'strings/stringtable_dialog.xml',
          'strings/error/clienterrormsgs.xml'
        ];
        await this.locateAndMountMissingPaks?.([
          ...stringPaths,
          'ui/serverlist.xml',
          'data/ui/serverlist.xml',
          'pc/client_character_class_info.xml',
          'data/pc/client_character_class_info.xml',
          'pc/client_pcrace.xml',
          'items/client_items.xml',
          'items/special/client_items.xml',
          'items/special2/client_items.xml',
          'europe/items/client_items.xml',
          'npcs/client_npcs.xml',
          'data/npcs/client_npcs.xml'
        ]);
        const xmls = this.listEntries('.xml');
        for (const sp of stringPaths) {
          const found = xmls.find((e) => e.toLowerCase() === sp || e.toLowerCase().endsWith('/' + sp));
          if (found) await this.loadStringsFromPakAsync(found);
        }
        this._levelStringsLoaded = true;
        this._uiStringsLoaded = true;

        if (!this._serverListNames) {
          this._serverListNames = new Map();
          this._serverListMeta = new Map();
          // Ensure L10N/<lang>/Data/data.pak is mounted before decoding ui/serverlist.xml so localized names override Data/ui/ui.pak
          await this.locateAndMountMissingPaks?.(['ui/serverlist.xml', 'strings/client_strings_ui.xml']);
          const srvXmls = this.listEntries('.xml');
          const srvPath = srvXmls.find((e) => /(?:^|\/)ui\/serverlist\.xml$/i.test(e))
            || srvXmls.find((e) => /(?:^|\/)serverlist\.xml$/i.test(e))
            || 'ui/serverlist.xml';
          const srvXml = await this.decodeXmlFromPakAsync(srvPath);
          const walkSrv = (node) => {
            if (!node) return;
            if (node.tag === 'server') {
              const idNum = Number(node.attrs?.id ?? node.children?.find((c) => c.tag === 'id')?.text);
              const nameText = node.attrs?.name || node.children?.find((c) => c.tag === 'name')?.text || node.text || '';
              const bgImg = node.attrs?.bg_img || node.children?.find((c) => c.tag === 'bg_img')?.text || 'origin_server_dialog';
              const category = node.attrs?.category || node.children?.find((c) => c.tag === 'category')?.text || '';
              if (Number.isFinite(idNum) && idNum > 0) {
                const display = nameText.trim() ? (this.lookupString(nameText.trim()) || nameText.trim()) : String(idNum);
                if (nameText.trim()) this._serverListNames.set(idNum, display);
                this._serverListMeta.set(idNum, {
                  id: idNum,
                  name: display,
                  bgImg: String(bgImg || 'origin_server_dialog').trim(),
                  category: String(category || '').trim().toLowerCase()
                });
              }
            }
            for (const c of (node.children || [])) walkSrv(c);
          };
          walkSrv(srvXml?.tree);
        }

        if (!this._classInfoMap) {
          this._classInfoMap = new Map();
          const clsPath = xmls.find((e) => /(?:^|\/)pc\/client_character_class_info\.xml$/i.test(e)) || 'pc/client_character_class_info.xml';
          const clsXml = await this.decodeXmlFromPakAsync(clsPath);
          const infoByClassName = new Map();
          for (const node of (clsXml?.tree?.children || [])) {
            const getTag = (t) => node.children?.find((c) => c.tag === t)?.text?.trim() || '';
            const className = getTag('class_name');
            if (className) {
              const tagListNode = node.children?.find((c) => c.tag === 'tag_list');
              const tags = (tagListNode?.children || [])
                .map((tc) => (tc.children?.find((x) => x.tag === 'tag')?.text || tc.text || '').trim().toLowerCase())
                .filter(Boolean);
              const skillListNode = node.children?.find((c) => c.tag === 'skill_info_list');
              const skills = (skillListNode?.children || []).map((sc) => ({
                skillName: sc.children?.find((x) => x.tag === 'skill_name')?.text?.trim() || '',
                moviePath: sc.children?.find((x) => x.tag === 'skillmovie_name')?.text?.trim() || ''
              })).filter((s) => s.skillName || s.moviePath);
              infoByClassName.set(className.toLowerCase(), {
                xmlId: Number(getTag('id')) || 0,
                className,
                descRaw: getTag('desc'),
                stats: {
                  str: Number(getTag('str')) || 100,
                  vit: Number(getTag('vit')) || 100,
                  dex: Number(getTag('dex')) || 100,
                  agi: Number(getTag('agi')) || 100,
                  kno: Number(getTag('kno')) || 100,
                  wil: Number(getTag('wil')) || 100
                },
                tags,
                skills
              });
            }
          }
          this._classInfoByName = infoByClassName;

          // Classic 5.0 protocol classId -> authoritative L10N string key / ID from Strings.pak + client_character_class_info.xml
          const classicClassL10nRefs = {
            0: { key: 'STR_CLASS_NAME_WARRIOR', strId: 240000, xmlName: 'warrior' },
            1: { key: 'STR_CLASS_NAME_FIGHTER', strId: 240001, xmlName: 'fighter' },
            2: { key: 'STR_CLASS_NAME_KNIGHT', strId: 240002, xmlName: 'knight' },
            3: { key: 'STR_CLASS_NAME_SCOUT', strId: 240003, xmlName: 'scout' },
            4: { key: 'STR_CLASS_NAME_ASSASSIN', strId: 240004, xmlName: 'assassin' },
            5: { key: 'STR_CLASS_NAME_RANGER', strId: 240005, xmlName: 'ranger' },
            6: { key: 'STR_CLASS_NAME_MAGE', strId: 240006, xmlName: 'mage' },
            7: { key: 'STR_CLASS_NAME_WIZARD', strId: 240007, xmlName: 'wizard' },
            8: { key: 'STR_CLASS_NAME_ELEMENTALIST', strId: 240008, xmlName: 'elementallist' },
            9: { key: 'STR_CLASS_NAME_CLERIC', strId: 240009, xmlName: 'cleric' },
            10: { key: 'STR_CLASS_NAME_PRIEST', strId: 240010, xmlName: 'priest' },
            11: { key: 'STR_CLASS_NAME_CHANTER', strId: 240011, xmlName: 'chanter' },
            12: { key: 'STR_CLASS_NAME_MONK', strId: 907565, xmlName: 'monk' },
            13: { key: 'STR_CLASS_NAME_THUNDERER', strId: 907566, xmlName: 'thunderer' },
            15: { key: 'STR_CLASS_NAME_STRIKER', strId: 908460, xmlName: 'striker' },
            16: { key: 'STR_CLASS_NAME_BATTLEMASTER', strId: 908461, xmlName: 'battlemaster' },
            17: { key: 'STR_CLASS_NAME_ARTIST', strId: 1990003, xmlName: 'artist' },
            18: { key: 'STR_CLASS_NAME_ORCHESTRATOR', strId: 909301, xmlName: 'orchestrator' },
            19: { key: 'STR_CLASS_NAME_LUMINES', strId: 909302, xmlName: 'lumines' },
            20: { key: 'STR_CLASS_NAME_BARD', strId: 1990004, xmlName: 'bard' },
            21: { key: 'STR_CLASS_NAME_ENGINEER', strId: 913661, xmlName: 'engineer' },
            22: { key: 'STR_CLASS_NAME_GUNNER', strId: 913662, xmlName: 'gunner' },
            24: { key: 'STR_CLASS_NAME_REAPER', strId: 914615, xmlName: 'reaper' },
            25: { key: 'STR_CLASS_NAME_SOUL_REAPER', strId: 914138, xmlName: 'runeblade' }
          };
          for (const [cidStr, ref] of Object.entries(classicClassL10nRefs)) {
            const cid = Number(cidStr);
            const xmlInfo = infoByClassName.get(ref.xmlName);
            let loc = this.lookupString(ref.key);
            if (!loc || loc === ref.key) loc = this.lookupStringById(ref.strId);
            if ((!loc || loc === ref.key) && xmlInfo?.descRaw) {
              const s = this.lookupString(xmlInfo.descRaw);
              if (s && s !== xmlInfo.descRaw) loc = s;
            }
            if (loc && loc !== ref.key) {
              this._classInfoMap.set(cid, {
                id: cid,
                className: xmlInfo?.className || ref.xmlName,
                displayName: loc
              });
            }
          }
        }

        const itemPaths = xmls.filter((e) => /(?:^|\/)(?:items|items\/special|items\/special2|europe\/items)\/client_items[^/]*\.xml$/i.test(e));
        if (itemPaths.length > 0) {
          for (const itemPath of itemPaths) {
            await this.indexItemsCatalogFromPakAsync(itemPath);
          }
        } else {
          await this.indexItemsCatalogFromPakAsync('items/client_items.xml');
        }
        if (this._itemJsonCache) this._itemJsonCache.clear();

        const npcPaths = xmls.filter((e) => /(?:^|\/)npcs\/client_npcs[^/]*\.xml$/i.test(e));
        if (npcPaths.length > 0) {
          for (const npcPath of npcPaths) {
            await this.indexNpcsCatalogFromPakAsync(npcPath);
          }
        } else {
          await this.indexNpcsCatalogFromPakAsync('npcs/client_npcs.xml');
        }
        if (this._npcJsonCache) this._npcJsonCache.clear();
      })();
    }
    return this._catalogsPromise;
  },

  resolveClassDisplayNameSync(classId) {
    const id = Number(classId);
    const rawLang = String(this.clientConfig?.activeLanguage || '');
    const effLang = /^mob$/i.test(rawLang) ? String(this.clientConfig?.desktopBaseLanguage || 'bra') : rawLang;
    if (id === 10 && /^(bra|pt(-br)?)$/i.test(effLang)) return 'Clérigo';
    if (this._classInfoMap?.has(id)) {
      return this._classInfoMap.get(id).displayName;
    }
    const rss = this.lookupString(`STR_RSS_CLASS_STATE_CLASS_${id}`);
    if (rss && !rss.startsWith('STR_')) return rss;
    return Number.isFinite(id) ? String(id) : '';
  },

  async resolveClassDisplayName(classId) {
    await this.ensureClientCatalogsAsync();
    return this.resolveClassDisplayNameSync(classId);
  },


  _parseWasmJsonPtr(ptr, fallback = null) {
    if (!ptr) return fallback;
    try {
      const raw = this.module.UTF8ToString(ptr);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  },

  resetGameCatalogs() {
    this._extendedCatalogsPromise = null;
    if (!this.initialized || typeof this.module._aion_catalog_reset !== 'function') return;
    this.module._aion_catalog_reset();
  },

  async _indexCatalogFromPakAsync(virtualPath, wasmFnName) {
    if (!this.initialized || !virtualPath) return 0;
    const m = this.module;
    if (typeof m[wasmFnName] !== 'function') return 0;
    if (!(await this.ensureEntryAvailable(virtualPath))) return 0;
    const count = this._withCStr(virtualPath, (p) => m[wasmFnName](p)) >>> 0;
    this.evictCachedEntry(virtualPath);
    return count;
  },

  async indexSkillsCatalogFromPakAsync(virtualPath = 'data/skills/client_skills.xml') {
    return this._indexCatalogFromPakAsync(virtualPath, '_aion_catalog_index_skills');
  },

  getSkillCatalogCount() {
    if (!this.initialized || typeof this.module._aion_catalog_get_skill_count !== 'function') return 0;
    return this.module._aion_catalog_get_skill_count() >>> 0;
  },

  lookupSkillById(skillId) {
    if (!this.initialized || typeof this.module._aion_catalog_lookup_skill_json !== 'function') return null;
    return this._parseWasmJsonPtr(this.module._aion_catalog_lookup_skill_json(skillId >>> 0), null);
  },

  lookupSkillByName(skillName) {
    if (!this.initialized || !skillName || typeof this.module._aion_catalog_lookup_skill_by_name_json !== 'function') return null;
    return this._withCStr(String(skillName), (p) =>
      this._parseWasmJsonPtr(this.module._aion_catalog_lookup_skill_by_name_json(p), null));
  },

  async indexSkillLearnsFromPakAsync(virtualPath = 'data/skills/client_skill_learns.xml') {
    return this._indexCatalogFromPakAsync(virtualPath, '_aion_catalog_index_skill_learns');
  },

  getSkillLearnCatalogCount() {
    if (!this.initialized || typeof this.module._aion_catalog_get_skill_learn_count !== 'function') return 0;
    return this.module._aion_catalog_get_skill_learn_count() >>> 0;
  },

  lookupSkillLearnsByClass(className) {
    if (!this.initialized || !className || typeof this.module._aion_catalog_lookup_skill_learns_json !== 'function') return [];
    return this._withCStr(String(className), (p) =>
      this._parseWasmJsonPtr(this.module._aion_catalog_lookup_skill_learns_json(p), [])) || [];
  },

  async indexQuestsCatalogFromPakAsync(virtualPath = 'data/quest/quest.xml') {
    return this._indexCatalogFromPakAsync(virtualPath, '_aion_catalog_index_quests');
  },

  getQuestCatalogCount() {
    if (!this.initialized || typeof this.module._aion_catalog_get_quest_count !== 'function') return 0;
    return this.module._aion_catalog_get_quest_count() >>> 0;
  },

  lookupQuestById(questId) {
    if (!this.initialized || typeof this.module._aion_catalog_lookup_quest_json !== 'function') return null;
    return this._parseWasmJsonPtr(this.module._aion_catalog_lookup_quest_json(questId >>> 0), null);
  },

  async indexFlyPathsCatalogFromPakAsync(virtualPath = 'data/flightpath/fly_path.xml') {
    return this._indexCatalogFromPakAsync(virtualPath, '_aion_catalog_index_fly_paths');
  },

  getFlyPathCatalogCount() {
    if (!this.initialized || typeof this.module._aion_catalog_get_fly_path_count !== 'function') return 0;
    return this.module._aion_catalog_get_fly_path_count() >>> 0;
  },

  lookupFlyPathById(groupId) {
    if (!this.initialized || typeof this.module._aion_catalog_lookup_fly_path_json !== 'function') return null;
    return this._parseWasmJsonPtr(this.module._aion_catalog_lookup_fly_path_json(groupId >>> 0), null);
  },

  async indexZoneMapsCatalogFromPakAsync(virtualPath = 'data/world/zonemap.xml') {
    return this._indexCatalogFromPakAsync(virtualPath, '_aion_catalog_index_zonemaps');
  },

  getZoneMapCatalogCount() {
    if (!this.initialized || typeof this.module._aion_catalog_get_zonemap_count !== 'function') return 0;
    return this.module._aion_catalog_get_zonemap_count() >>> 0;
  },

  lookupZoneMap(worldIdOrName) {
    if (!this.initialized) return null;
    const m = this.module;
    if (typeof worldIdOrName === 'number' || /^\d+$/.test(String(worldIdOrName ?? ''))) {
      if (typeof m._aion_catalog_lookup_zonemap_json !== 'function') return null;
      return this._parseWasmJsonPtr(m._aion_catalog_lookup_zonemap_json(Number(worldIdOrName) >>> 0), null);
    }
    if (!worldIdOrName || typeof m._aion_catalog_lookup_zonemap_by_name_json !== 'function') return null;
    return this._withCStr(String(worldIdOrName), (p) =>
      this._parseWasmJsonPtr(m._aion_catalog_lookup_zonemap_by_name_json(p), null));
  },

  async indexGoodsListsFromPakAsync(virtualPath = 'npcs/client_npc_goodslist.xml') {
    return this._indexCatalogFromPakAsync(virtualPath, '_aion_catalog_index_goods_lists');
  },

  getGoodsListCatalogCount() {
    if (!this.initialized || typeof this.module._aion_catalog_get_goods_list_count !== 'function') return 0;
    return this.module._aion_catalog_get_goods_list_count() >>> 0;
  },

  lookupGoodsListById(listId) {
    if (!this.initialized || typeof this.module._aion_catalog_lookup_goods_list_json !== 'function') return null;
    return this._parseWasmJsonPtr(this.module._aion_catalog_lookup_goods_list_json(listId >>> 0), null);
  },

  exportCatalogCacheBlob(kindMask = 0x3F) {
    if (!this.initialized || typeof this.module._aion_catalog_build_cache_blob !== 'function') return null;
    const m = this.module;
    m._aion_catalog_build_cache_blob(kindMask >>> 0);
    const size = m._aion_catalog_get_cache_blob_size() >>> 0;
    const ptr = m._aion_catalog_get_cache_blob_ptr() >>> 0;
    if (!ptr || size === 0) return null;
    return m.HEAPU8.slice(ptr, ptr + size);
  },

  loadCatalogCacheBlob(blobBytes) {
    if (!this.initialized || !blobBytes || typeof this.module._aion_catalog_load_cache_blob !== 'function') return 0;
    const bytes = blobBytes instanceof Uint8Array
      ? blobBytes
      : (blobBytes instanceof ArrayBuffer ? new Uint8Array(blobBytes) : null);
    if (!bytes || bytes.byteLength === 0) return 0;
    const m = this.module;
    const ptr = m._malloc(bytes.byteLength);
    try {
      m.HEAPU8.set(bytes, ptr);
      return m._aion_catalog_load_cache_blob(ptr, bytes.byteLength >>> 0) >>> 0;
    } finally {
      m._free(ptr);
    }
  },

  _resolveCatalogPakPath(xmls, pattern, explicitPath = null, fallbacks = []) {
    if (explicitPath) return explicitPath;
    if (Array.isArray(xmls) && xmls.length > 0) {
      const hit = xmls.find((e) => pattern.test(e));
      if (hit) return hit;
    }
    return fallbacks[0] || '';
  },

  /**
   * Ensures extended game catalogs (skills, skill_learns, quests, fly_path, zonemap, goodslists)
   * are loaded in C++ memory, preferring the persistent OPFS/IndexedDB ACLG binary cache.
   */
  async ensureExtendedGameCatalogsAsync(options = {}) {
    if (!this.initialized) return { fromCache: false, counts: {} };
    if (!options.forceReload && this._extendedCatalogsPromise) {
      return this._extendedCatalogsPromise;
    }
    const run = async () => {
      const ensureSkillStrings = async () => {
        if (this._skillStringsLoaded) return;
        await this.locateAndMountMissingPaks?.(['strings/client_strings_skill.xml', 'data/strings/client_strings_skill.xml']);
        const curXmls = typeof this.listEntries === 'function' ? this.listEntries('.xml') : [];
        const skillStrPath = curXmls.find((e) => /(?:^|\/)strings\/client_strings_skill\.xml$/i.test(e));
        if (skillStrPath) {
          await this.loadStringsFromPakAsync(skillStrPath);
          this._skillStringsLoaded = true;
        }
      };

      const cacheKey = options.cacheKey || 'catalog_idx_v3_all';
      if (!options.forceReload && this.assetCache?.getBinaryChunk) {
        try {
          const cached = await this.assetCache.getBinaryChunk(cacheKey);
          if (cached && cached.byteLength > 12) {
            const restored = this.loadCatalogCacheBlob(cached);
            if (restored > 0 && this.getSkillCatalogCount() > 0) {
              this.chainBuildFromCatalog();
              await ensureSkillStrings();
              return {
                fromCache: true,
                restored,
                counts: {
                  skills: this.getSkillCatalogCount(),
                  skillLearns: this.getSkillLearnCatalogCount(),
                  quests: this.getQuestCatalogCount(),
                  flyPaths: this.getFlyPathCatalogCount(),
                  zonemaps: this.getZoneMapCatalogCount(),
                  goodsLists: this.getGoodsListCatalogCount()
                }
              };
            }
          }
        } catch { }
      }

      await this.locateAndMountMissingPaks?.([
        'data/skills/client_skills.xml',
        'skills/client_skills.xml',
        'data/skills/client_skill_learns.xml',
        'skills/client_skill_learns.xml',
        'data/quest/quest.xml',
        'quest/quest.xml',
        'data/flightpath/fly_path.xml',
        'flightpath/fly_path.xml',
        'data/world/zonemap.xml',
        'world/zonemap.xml',
        'npcs/client_npc_goodslist.xml',
        'data/npcs/client_npc_goodslist.xml',
        'strings/client_strings_skill.xml'
      ]);
      await ensureSkillStrings();
      const xmls = typeof this.listEntries === 'function' ? this.listEntries('.xml') : [];
      const skillsPath = this._resolveCatalogPakPath(xmls, /(?:^|\/)skills\/client_skills\.xml$/i, options.skillsPath, ['data/skills/client_skills.xml', 'skills/client_skills.xml']);
      const learnsPath = this._resolveCatalogPakPath(xmls, /(?:^|\/)skills\/client_skill_learns\.xml$/i, options.skillLearnsPath, ['data/skills/client_skill_learns.xml', 'skills/client_skill_learns.xml']);
      const questsPath = this._resolveCatalogPakPath(xmls, /(?:^|\/)quest\/quest\.xml$/i, options.questsPath, ['data/quest/quest.xml', 'quest/quest.xml']);
      const flyPath = this._resolveCatalogPakPath(xmls, /(?:^|\/)flightpath\/fly_path\.xml$/i, options.flyPathsPath, ['data/flightpath/fly_path.xml', 'flightpath/fly_path.xml']);
      const zonePath = this._resolveCatalogPakPath(xmls, /(?:^|\/)world\/zonemap\.xml$/i, options.zonemapsPath, ['data/world/zonemap.xml', 'world/zonemap.xml']);
      const goodsPath = this._resolveCatalogPakPath(xmls, /(?:^|\/)npcs\/client_npc_goodslist\.xml$/i, options.goodsListsPath, ['npcs/client_npc_goodslist.xml', 'data/npcs/client_npc_goodslist.xml']);

      const tryIndexWithFallbacks = async (primary, fallbacks, fnName) => {
        const tried = new Set();
        for (const candidate of [primary, ...fallbacks]) {
          if (!candidate || tried.has(candidate)) continue;
          tried.add(candidate);
          const count = await this._indexCatalogFromPakAsync(candidate, fnName);
          if (count > 0) return count;
        }
        return 0;
      };

      const counts = {
        skills: await tryIndexWithFallbacks(skillsPath, ['skills/client_skills.xml', 'data/skills/client_skills.xml'], '_aion_catalog_index_skills'),
        skillLearns: await tryIndexWithFallbacks(learnsPath, ['skills/client_skill_learns.xml', 'data/skills/client_skill_learns.xml'], '_aion_catalog_index_skill_learns'),
        quests: await tryIndexWithFallbacks(questsPath, ['quest/quest.xml', 'data/quest/quest.xml'], '_aion_catalog_index_quests'),
        flyPaths: await tryIndexWithFallbacks(flyPath, ['flightpath/fly_path.xml', 'data/flightpath/fly_path.xml'], '_aion_catalog_index_fly_paths'),
        zonemaps: await tryIndexWithFallbacks(zonePath, ['world/zonemap.xml', 'data/world/zonemap.xml'], '_aion_catalog_index_zonemaps'),
        goodsLists: await tryIndexWithFallbacks(goodsPath, ['npcs/client_npc_goodslist.xml', 'data/npcs/client_npc_goodslist.xml'], '_aion_catalog_index_goods_lists')
      };

      const total = counts.skills + counts.skillLearns + counts.quests + counts.flyPaths + counts.zonemaps + counts.goodsLists;
      if (counts.skills > 0) {
        this.chainBuildFromCatalog();
      }
      if (total > 0 && counts.skills > 0 && this.assetCache?.setBinaryChunk) {
        try {
          const blob = this.exportCatalogCacheBlob(0x3F);
          if (blob && blob.byteLength > 12) {
            await this.assetCache.setBinaryChunk(cacheKey, blob, { version: 3, counts });
          }
        } catch { }
      }
      return { fromCache: false, restored: total, counts };
    };
    const p = run();
    if (!options.forceReload) this._extendedCatalogsPromise = p;
    try {
      return await p;
    } catch (err) {
      if (this._extendedCatalogsPromise === p) this._extendedCatalogsPromise = null;
      throw err;
    }
  }

};
