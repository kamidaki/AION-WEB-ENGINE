// frontend/js/ui/xml/XmlUiRegistry.js
// Centralized XML UI Registry: loads manifest + XML modules, validates schema,
// resolves multi-level component inheritance and ${token.*} references, syncs CSS vars, and supports hot-reload.

import {
  parseXmlDocument,
  validateTokenReferences,
  validateComponentInheritance,
  validateLayoutElements
} from './XmlUiSchemaValidator.js';

const CATEGORY_MAP = {
  Palette: 'palette',
  Typography: 'typography',
  Spacing: 'spacing',
  Borders: 'borders',
  Radii: 'radii',
  Opacities: 'opacities',
  ZLayers: 'zLayers',
  Sprites: 'sprites',
  EffectsRef: 'effectsRef'
};

export class XmlUiRegistry {
  constructor(options = {}) {
    this.manifestPath = options.manifestPath || '/ui/xml/ui_manifest.xml';
    this.fetcher = options.fetcher || null;
    this.loaded = false;
    this.schemaVersion = '1.0';
    this.theme = 'aion-classic-5.0';
    this.fallbackPolicy = 'controlled-fallback';

    this.rawXmlSources = new Map();
    this.tokens = new Map(); // lowerCat.name -> raw/resolved string
    this.tokensByCategory = {};
    this.rawComponents = new Map();
    this.resolvedComponents = new Map();
    this.desktopLayout = null;
    this.mobileLayout = null;
    this.dialogs = new Map();
    this.validationErrors = [];
    this.warnings = [];
    this._listeners = new Set();
  }

  onChange(fn) {
    if (typeof fn === 'function') this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _emitChange(reason = 'reload') {
    for (const fn of this._listeners) {
      try { fn({ reason, registry: this }); } catch {}
    }
  }

  async _fetchText(path) {
    if (typeof this.fetcher === 'function') {
      return this.fetcher(path);
    }
    if (typeof fetch !== 'function') {
      throw new Error(`No fetch implementation available for ${path}`);
    }
    const sep = path.includes('?') ? '&' : '?';
    const res = await fetch(`${path}${sep}t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status} loading XML ${path}`);
    return res.text();
  }

  async loadFromManifest(manifestPath = this.manifestPath) {
    this.manifestPath = manifestPath;
    const manifestXml = await this._fetchText(manifestPath);
    const { root, errors } = parseXmlDocument(manifestXml, manifestPath);
    const sources = new Map();
    sources.set('manifest', manifestXml);

    if (!root || root.tag !== 'UiManifest') {
      this.validationErrors = [...errors, { source: manifestPath, line: 1, code: 'INVALID_MANIFEST', message: 'Root tag must be <UiManifest>' }];
      return this._finalizeFallback();
    }

    this.schemaVersion = root.attrs.schemaVersion || '1.0';
    this.theme = root.attrs.theme || 'aion-classic-5.0';
    this.fallbackPolicy = root.attrs.fallbackPolicy || 'controlled-fallback';

    const modulesNode = root.children.find((c) => c.tag === 'Modules');
    const modules = (modulesNode?.children || []).filter((c) => c.tag === 'Module');

    await Promise.all(modules.map(async (mod) => {
      const id = mod.attrs.id;
      const p = mod.attrs.path;
      if (!id || !p) return;
      try {
        const xml = await this._fetchText(p);
        sources.set(id, xml);
      } catch (err) {
        this.warnings.push(`Failed loading XML module "${id}" (${p}): ${err.message}`);
      }
    }));

    return this.loadFromSources(sources);
  }

  loadFromSources(sourcesMapOrObj) {
    this.validationErrors = [];
    this.warnings = [];
    this.tokens.clear();
    this.tokensByCategory = {};
    this.rawComponents.clear();
    this.resolvedComponents.clear();
    this.dialogs.clear();
    this.desktopLayout = null;
    this.mobileLayout = null;

    const entries = sourcesMapOrObj instanceof Map
      ? [...sourcesMapOrObj.entries()]
      : Object.entries(sourcesMapOrObj || {});
    for (const [k, v] of entries) {
      this.rawXmlSources.set(k, String(v ?? ''));
    }

    // 1. Parse & resolve tokens.xml
    const tokensXml = this.rawXmlSources.get('tokens');
    if (tokensXml) {
      const parsed = parseXmlDocument(tokensXml, 'tokens.xml');
      this.validationErrors.push(...parsed.errors);
      if (parsed.root?.tag === 'UiTokens') {
        for (const catNode of parsed.root.children) {
          const catKey = CATEGORY_MAP[catNode.tag] || catNode.tag.toLowerCase();
          if (!this.tokensByCategory[catKey]) this.tokensByCategory[catKey] = {};
          for (const tk of catNode.children) {
            if (tk.tag !== 'Token' || !tk.attrs.name) continue;
            const lookupKey = `${catKey.toLowerCase()}.${tk.attrs.name}`;
            this.tokens.set(lookupKey, tk.attrs.value ?? '');
            this.tokensByCategory[catKey][tk.attrs.name] = tk.attrs.value ?? '';
          }
        }
        // Resolve cross-token references up to 4 passes
        for (let pass = 0; pass < 4; pass++) {
          let changed = false;
          for (const [k, val] of this.tokens.entries()) {
            const next = this.resolveTokenString(val);
            if (next !== val) {
              this.tokens.set(k, next);
              changed = true;
            }
          }
          if (!changed) break;
        }
        // Sync resolved tokens back to category object & validate unresolved refs
        for (const [catKey, obj] of Object.entries(this.tokensByCategory)) {
          for (const name of Object.keys(obj)) {
            const resolved = this.tokens.get(`${catKey.toLowerCase()}.${name}`) ?? '';
            obj[name] = resolved;
            validateTokenReferences(resolved, this.tokens, { source: 'tokens.xml', line: 0, label: `${catKey}.${name}` }, this.validationErrors);
          }
        }
      }
    }

    // 2. Parse & resolve components.xml with multi-level extends inheritance
    const compXml = this.rawXmlSources.get('components');
    if (compXml) {
      const parsed = parseXmlDocument(compXml, 'components.xml');
      this.validationErrors.push(...parsed.errors);
      if (parsed.root?.tag === 'UiComponents') {
        for (const node of parsed.root.children) {
          if (node.tag !== 'Component' || !node.attrs.id) continue;
          const { id, extends: parentId, ...props } = node.attrs;
          this.rawComponents.set(id, { id, extends: parentId || null, props, line: node.line, source: 'components.xml' });
        }
        validateComponentInheritance(this.rawComponents, this.validationErrors);
        for (const id of this.rawComponents.keys()) {
          this.resolvedComponents.set(id, this._resolveComponentChain(id));
        }
      }
    }

    // 3. Parse desktop_hud.xml
    const deskXml = this.rawXmlSources.get('desktop_hud');
    if (deskXml) {
      const parsed = parseXmlDocument(deskXml, 'desktop_hud.xml');
      this.validationErrors.push(...parsed.errors);
      if (parsed.root?.tag === 'UiLayout') {
        const bpNode = parsed.root.children.find((c) => c.tag === 'Breakpoints');
        const elNode = parsed.root.children.find((c) => c.tag === 'Elements');
        const breakpoints = (bpNode?.children || []).filter((c) => c.tag === 'Breakpoint').map((c) => ({ ...c.attrs }));
        const rawEls = (elNode?.children || []).filter((c) => c.tag === 'Element');
        this.validationErrors.push(...validateLayoutElements(rawEls, {
          componentsMap: this.rawComponents,
          tokenLookup: this.tokens,
          sourceName: 'desktop_hud.xml'
        }));
        const elements = rawEls.map((n) => this._hydrateElement(n));
        this.desktopLayout = {
          referenceWidth: Number(parsed.root.attrs.referenceWidth) || 1920,
          referenceHeight: Number(parsed.root.attrs.referenceHeight) || 1080,
          breakpoints,
          elements
        };
      }
    }

    // 4. Parse mobile_hud.xml (Portrait + Landscape exclusive profiles)
    const mobXml = this.rawXmlSources.get('mobile_hud');
    if (mobXml) {
      const parsed = parseXmlDocument(mobXml, 'mobile_hud.xml');
      this.validationErrors.push(...parsed.errors);
      if (parsed.root?.tag === 'UiLayout') {
        const profilesNode = parsed.root.children.find((c) => c.tag === 'Profiles');
        const profiles = [];
        for (const prof of (profilesNode?.children || [])) {
          if (prof.tag !== 'Profile') continue;
          const elNode = prof.children.find((c) => c.tag === 'Elements');
          const rawEls = (elNode?.children || []).filter((c) => c.tag === 'Element');
          this.validationErrors.push(...validateLayoutElements(rawEls, {
            componentsMap: this.rawComponents,
            tokenLookup: this.tokens,
            sourceName: `mobile_hud.xml:${prof.attrs.id || 'profile'}`
          }));
          profiles.push({
            id: prof.attrs.id || 'mobile_default',
            orientation: prof.attrs.orientation || 'landscape',
            attrs: { ...prof.attrs },
            elements: rawEls.map((n) => this._hydrateElement(n))
          });
        }
        this.mobileLayout = {
          referenceWidth: Number(parsed.root.attrs.referenceWidth) || 844,
          referenceHeight: Number(parsed.root.attrs.referenceHeight) || 390,
          profiles
        };
      }
    }

    // 5. Parse desktop_dialogs.xml
    const dlgXml = this.rawXmlSources.get('desktop_dialogs');
    if (dlgXml) {
      const parsed = parseXmlDocument(dlgXml, 'desktop_dialogs.xml');
      this.validationErrors.push(...parsed.errors);
      if (parsed.root?.tag === 'UiDialogs') {
        const dlgsNode = parsed.root.children.find((c) => c.tag === 'Dialogs');
        const rawDlgs = (dlgsNode?.children || []).filter((c) => c.tag === 'Dialog');
        this.validationErrors.push(...validateLayoutElements(rawDlgs, {
          componentsMap: this.rawComponents,
          tokenLookup: this.tokens,
          sourceName: 'desktop_dialogs.xml'
        }));
        for (const n of rawDlgs) {
          const spec = this._hydrateElement(n);
          this.dialogs.set(spec.id, spec);
        }
      }
    }

    this.loaded = true;
    this.syncCssVariables();
    this._emitChange('load');
    return {
      ok: this.validationErrors.length === 0,
      errors: [...this.validationErrors],
      warnings: [...this.warnings]
    };
  }

  _resolveComponentChain(id, visited = new Set()) {
    if (visited.has(id)) return { id, lineage: [], props: {} };
    visited.add(id);
    const comp = this.rawComponents.get(id);
    if (!comp) return { id, lineage: [], props: {} };
    const parent = comp.extends ? this._resolveComponentChain(comp.extends, visited) : { lineage: [], props: {} };
    const merged = { ...parent.props };
    for (const [k, v] of Object.entries(comp.props)) {
      validateTokenReferences(v, this.tokens, { source: comp.source, line: comp.line, label: `${id}.${k}` }, this.validationErrors);
      merged[k] = this.resolveTokenString(v);
    }
    return { id, lineage: [...parent.lineage, id], props: merged };
  }

  _hydrateElement(node) {
    const attrs = {};
    for (const [k, v] of Object.entries(node.attrs || {})) {
      attrs[k] = this.resolveTokenString(v);
    }
    const compSpec = attrs.component ? this.resolvedComponents.get(attrs.component) : null;
    const styleProps = { ...(compSpec?.props || {}), ...attrs };
    return {
      id: attrs.id || '',
      domId: attrs.domId || '',
      component: attrs.component || null,
      lineage: compSpec?.lineage || [],
      attrs,
      styleProps
    };
  }

  resolveTokenString(value) {
    return String(value ?? '').replace(/\$\{([A-Za-z_][\w]*)\.([A-Za-z_][\w]*)\}/g, (match, cat, name) => {
      const k = `${cat.toLowerCase()}.${name}`;
      return this.tokens.has(k) ? this.tokens.get(k) : match;
    });
  }

  getToken(category, name, fallback = '') {
    const k = `${String(category || '').toLowerCase()}.${name}`;
    return this.tokens.has(k) ? this.tokens.get(k) : fallback;
  }

  getComponent(id) {
    return this.resolvedComponents.get(id) || null;
  }

  getDialogSpec(idOrDomId) {
    if (this.dialogs.has(idOrDomId)) return this.dialogs.get(idOrDomId);
    for (const spec of this.dialogs.values()) {
      if (spec.domId === idOrDomId) return spec;
    }
    return null;
  }

  overrideXmlSource(moduleId, xmlText) {
    this.rawXmlSources.set(moduleId, String(xmlText ?? ''));
    return this.loadFromSources(this.rawXmlSources);
  }

  async reload() {
    return this.loadFromManifest(this.manifestPath);
  }

  syncCssVariables(targetDoc = typeof document !== 'undefined' ? document : null) {
    const rootStyle = targetDoc?.documentElement?.style;
    if (!rootStyle) return 0;
    let count = 0;
    for (const [cat, obj] of Object.entries(this.tokensByCategory)) {
      const kebabCat = cat.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase();
      for (const [name, val] of Object.entries(obj)) {
        const kebabName = name.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase();
        rootStyle.setProperty(`--aion-xml-${kebabCat}-${kebabName}`, String(val));
        count++;
      }
    }
    return count;
  }

  _finalizeFallback() {
    this.loaded = false;
    this.warnings.push('Using controlled XML UI fallback policy due to manifest error.');
    return { ok: false, errors: [...this.validationErrors], warnings: [...this.warnings] };
  }
}
