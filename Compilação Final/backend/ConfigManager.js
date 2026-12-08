// server/ConfigManager.js
// AION WEB PORT — Centralized Configuration Engine & LRU Dynamic Cache
// AION WEB ENGINE — Universal Portability & Configuration Bootstrap

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { appDataManager } from './AppDataManager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.dirname(__dirname);
const REPO_ROOT = (path.basename(ROOT_DIR) === 'Código Fonte - Aion Web Port' || path.basename(ROOT_DIR) === 'Compilação Final')
  ? path.dirname(ROOT_DIR)
  : ROOT_DIR;

class LRUCache {
  constructor(max = 200) {
    this.max = max;
    this.cache = new Map();
  }

  get(key) {
    if (!this.cache.has(key)) return undefined;
    const value = this.cache.get(key);
    this.cache.delete(key);
    this.cache.set(key, value);
    return value;
  }

  set(key, value) {
    if (this.cache.has(key)) {
      this.cache.delete(key);
    } else if (this.cache.size >= this.max) {
      const oldestKey = this.cache.keys().next().value;
      this.cache.delete(oldestKey);
    }
    this.cache.set(key, value);
  }

  clear() {
    this.cache.clear();
  }
}

export class ConfigManager {
  constructor(options = {}) {
    this.rootDir = options.rootDir || ROOT_DIR;
    this.envPath = this._locateEnvFile();
    this.lruCache = new LRUCache(200);
    this.rawConfig = {};
    this.immutableSnapshot = {};
    this.validationErrors = [];
    this.isConfigured = false;
    this.watchers = [];

    this.bootstrap();
    this._setupFileWatcher();
  }

  _locateEnvFile() {
    if (process.env.AION_ENV_PATH) {
      return path.resolve(process.env.AION_ENV_PATH);
    }
    // 1. Runtime root directory (Compilação Final or Código Fonte)
    const rootEnv = path.join(this.rootDir, '.env');
    if (fs.existsSync(rootEnv)) {
      return rootEnv;
    }

    // 2. Repository root .env fallback (when running inside structured repo folders)
    const repoEnv = path.join(REPO_ROOT, '.env');
    if (fs.existsSync(repoEnv)) {
      return repoEnv;
    }

    // 3. AppData persistent state directory
    const appDataEnv = path.join(appDataManager.getPath('state'), '.env');
    if (fs.existsSync(appDataEnv)) {
      return appDataEnv;
    }

    return fs.existsSync(REPO_ROOT) && REPO_ROOT !== this.rootDir ? repoEnv : rootEnv;
  }

  bootstrap() {
    this.lruCache.clear();
    this.rawConfig = {};
    this.validationErrors = [];

    if (fs.existsSync(this.envPath)) {
      try {
        const content = fs.readFileSync(this.envPath, 'utf-8');
        for (const line of content.lines ? content.lines() : content.split(/\r?\n/)) {
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith('#')) continue;
          const eqIdx = trimmed.indexOf('=');
          if (eqIdx !== -1) {
            const k = trimmed.slice(0, eqIdx).trim();
            const v = trimmed.slice(eqIdx + 1).trim();
            this.rawConfig[k] = v;
          }
        }
      } catch (err) {
        console.warn('[ConfigManager] Error reading .env:', err.message);
      }
    }

    // Merge with process.env if already set in runtime
    for (const [k, v] of Object.entries(this.rawConfig)) {
      if (process.env[k] === undefined) {
        process.env[k] = v;
      }
    }

    // Freeze initial immutable snapshot (Requirement 2.3)
    this.immutableSnapshot = Object.freeze({ ...this.rawConfig });

    // Validate required fields (Requirement 2.4 - No Silent Fallbacks)
    this._validateConfiguration();
  }

  reload(forceOverwrite = true) {
    if (forceOverwrite && fs.existsSync(this.envPath)) {
      try {
        const content = fs.readFileSync(this.envPath, 'utf-8');
        for (const line of content.split(/\r?\n/)) {
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith('#')) continue;
          const eqIdx = trimmed.indexOf('=');
          if (eqIdx !== -1) {
            const k = trimmed.slice(0, eqIdx).trim();
            const v = trimmed.slice(eqIdx + 1).trim();
            process.env[k] = v;
          }
        }
      } catch (err) {
        console.warn('[ConfigManager] Error reloading .env:', err.message);
      }
    }
    this.bootstrap();
    return this.rawConfig;
  }

  _validateConfiguration() {
    this.validationErrors = [];
    if (this.duplicateKeys && this.duplicateKeys.length > 0) {
      for (const dup of this.duplicateKeys) {
        this.validationErrors.push({
          key: dup,
          message: `Variavel duplicada detectada no .env: "${dup}".`,
          description: 'Remova ou consolide a configuracao duplicada.'
        });
      }
    }

    const clientPath = this.get('AION_CLIENT_PATH');

    if (!clientPath) {
      this.validationErrors.push({
        key: 'AION_CLIENT_PATH',
        message: 'Diretório da instalação do cliente Aion Classic não configurado.',
        description: 'Necessário para carregar arquivos do jogo, bin64 e pacotes PAK.'
      });
    } else if (!fs.existsSync(clientPath)) {
      this.validationErrors.push({
        key: 'AION_CLIENT_PATH',
        message: `Diretório do cliente Aion não encontrado: "${clientPath}".`,
        description: 'Verifique se o caminho da instalação está correto.'
      });
    }

    this.isConfigured = this.validationErrors.length === 0;
  }

  get(key, defaultValue = undefined) {
    // Check LRU Cache
    const cached = this.lruCache.get(key);
    if (cached !== undefined) {
      return cached;
    }

    // Consult current environment / rawConfig
    const val = process.env[key] !== undefined ? process.env[key] : (this.rawConfig[key] !== undefined ? this.rawConfig[key] : defaultValue);
    this.lruCache.set(key, val);
    return val;
  }

  getNumber(key, defaultValue = 0) {
    const raw = this.get(key);
    if (raw === undefined || raw === null || raw === '') return defaultValue;
    const parsed = Number(raw);
    return isNaN(parsed) ? defaultValue : parsed;
  }

  getBoolean(key, defaultValue = false) {
    const raw = this.get(key);
    if (raw === undefined || raw === null || String(raw).trim() === '') return defaultValue;
    return String(raw).trim().toLowerCase() === 'true';
  }

  isHostVfsAuthoritative() {
    return this.getBoolean('HOST_VFS_AUTHORITATIVE', true);
  }

  /**
   * Resolves relative path against configured installation root.
   */
  resolvePath(relativePath) {
    if (!relativePath) return '';
    if (path.isAbsolute(relativePath)) return relativePath;
    return path.resolve(this.rootDir, relativePath);
  }

  saveConfig(newVars = {}) {
    for (const [k, v] of Object.entries(newVars)) {
      this.rawConfig[k] = String(v);
      process.env[k] = String(v);
    }

    const lines = [
      '# ==============================================================================',
      '# AION WEB PORT / AION WEB ENGINE — Runtime Configuration',
      '# Browser-Native WebAssembly & WebGPU Infrastructure',
      '# ==============================================================================\n'
    ];

    for (const [k, v] of Object.entries(this.rawConfig)) {
      lines.push(`${k}=${v}`);
    }

    fs.writeFileSync(this.envPath, lines.join('\n') + '\n', 'utf-8');
    this.bootstrap();
  }

  _setupFileWatcher() {
    if (!fs.existsSync(this.envPath)) return;
    try {
      const watcher = fs.watch(this.envPath, (eventType) => {
        if (eventType === 'change' || eventType === 'rename') {
          this.bootstrap();
          for (const cb of this.watchers) {
            try { cb(); } catch {}
          }
        }
      });
      if (watcher.unref) watcher.unref();
    } catch {}
  }

  onConfigChange(callback) {
    this.watchers.push(callback);
  }

  getSnapshot() {
    return this.immutableSnapshot;
  }

  getMissingRequiredVariables() {
    return [...this.validationErrors];
  }

  /**
   * Automated Static Audit (Requirement 2.5):
   * Scans codebase for hardcoded absolute paths, forbidden emulator references,
   * hardcoded operational IPs, duplicate config keys, and unconfigurable network endpoints.
   */
  static runAutomatedAudit(searchDir) {
    const findings = [];
    const filesToAudit = [];

    // Check .env for duplicate keys
    const envPath = path.join(searchDir, '.env');
    if (fs.existsSync(envPath)) {
      try {
        const envContent = fs.readFileSync(envPath, 'utf-8');
        const seen = new Set();
        envContent.split(/\r?\n/).forEach((line, idx) => {
          const t = line.trim();
          if (!t || t.startsWith('#')) return;
          const eq = t.indexOf('=');
          if (eq !== -1) {
            const k = t.slice(0, eq).trim();
            if (seen.has(k)) {
              findings.push({
                file: '.env',
                line: idx + 1,
                type: 'DUPLICATE_CONFIG_KEY',
                snippet: line.trim()
              });
            }
            seen.add(k);
          }
        });
      } catch {}
    }

    function walk(dir) {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'target' || entry.name === 'build-wasm' || entry.name === '.staging-build' || entry.name === 'geoip') continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (/\.(js|rs|py|json|md)$/i.test(entry.name)) {
          filesToAudit.push(full);
        }
      }
    }

    walk(searchDir);

    for (const file of filesToAudit) {
      const normalizedFile = file.replace(/\\/g, '/');
      if (normalizedFile.includes('AUDITORIA_') || normalizedFile.includes('CHANGELOG') || normalizedFile.endsWith('ConfigManager.js')) continue;
      const isTestOrDoc = normalizedFile.includes('/tests/') || normalizedFile.includes('/testes/') || normalizedFile.includes('/docs/') || normalizedFile.includes('/documentacao/') || normalizedFile.includes('/relatorios/') || normalizedFile.endsWith('.md');
      try {
        const content = fs.readFileSync(file, 'utf-8');
        const lines = content.split('\n');

        lines.forEach((line, idx) => {
          // Check forbidden emulator path in operational code
          if (/AION CLASSIC 5\.0 - EMULADOR/i.test(line) && !isTestOrDoc) {
            findings.push({
              file: path.relative(searchDir, file),
              line: idx + 1,
              type: 'FORBIDDEN_EMULATOR_REFERENCE',
              snippet: line.trim()
            });
          }
          // Check hardcoded developer D:\GameForge path in operational code
          if (/D:\\+GameForge/i.test(line) && !isTestOrDoc) {
            findings.push({
              file: path.relative(searchDir, file),
              line: idx + 1,
              type: 'HARDCODED_DEVELOPER_PATH',
              snippet: line.trim()
            });
          }
          // Check hardcoded non-local operational IPs in operational JavaScript/Rust
          // Differentiate technical constants (Cloudflare subnets, version strings, comments) from operational host parameters
          if (!isTestOrDoc && /\.(js|rs)$/i.test(file)) {
            const trimmedLine = line.trim();
            const isComment = trimmedLine.startsWith('//') || trimmedLine.startsWith('/*') || trimmedLine.startsWith('*');
            const isVersion = /Version|version/i.test(line);
            const isCloudflareSubnet = /CLOUDFLARE|cloudflare|173\.245|103\.21|108\.162|190\.93|141\.101|188\.114/i.test(line);

            const isSubnetRange = /\/[0-9]{1,2}/.test(line);

            if (!isComment && !isVersion && !isCloudflareSubnet && !isSubnetRange) {
              const ipMatch = line.match(/\b(?!127\.0\.0\.1|0\.0\.0\.0|255\.255\.255\.255)\b([0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3})\b/);
              if (ipMatch) {
                findings.push({
                  file: path.relative(searchDir, file),
                  line: idx + 1,
                  type: 'HARDCODED_OPERATIONAL_IP',
                  snippet: line.trim()
                });
              }
            }
          }
        });
      } catch {}
    }

    return findings;
  }
}

export const configManager = new ConfigManager();
export default configManager;
