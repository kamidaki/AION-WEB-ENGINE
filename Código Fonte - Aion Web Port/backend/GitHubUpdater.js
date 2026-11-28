// backend/GitHubUpdater.js
// AION WEB ENGINE — Decoupled GitHub Releases Auto-Updater Orchestrator
// Delegates HTTP transport, ZIP extraction, and cryptographic verification to updater/UpdateTransfer.js.

import fs from 'node:fs';
import path from 'node:path';
import child_process from 'node:child_process';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { appDataManager } from './AppDataManager.js';
import configManager from './ConfigManager.js';
import logger from './Logger.js';
import {
  safeCopyOrReplaceFile,
  isValidStableTag,
  extractSemanticVersion,
  compareVersions,
  computeFileSha256,
  verifyManifestSignature,
  parseReleaseManifest,
  extractZipArchive,
  httpFetch,
  downloadFileWithRetry
} from './updater/UpdateTransfer.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT = path.dirname(__dirname);

let defaultPkgVersion = '1.2.7';
try {
  const pkgPath = path.join(DEFAULT_ROOT, 'package.json');
  if (fs.existsSync(pkgPath)) {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
    if (pkg.version) defaultPkgVersion = pkg.version;
  }
} catch {}

export class GitHubUpdater extends EventEmitter {
  constructor(options = {}) {
    super();
    this.rootDir = options.rootDir || DEFAULT_ROOT;
    this.currentVersion = options.currentVersion || defaultPkgVersion;
    this.updatesDir = appDataManager.getPath('updates');
    this.stagingDir = path.join(this.updatesDir, 'staging');
    this.backupDir = path.join(this.updatesDir, 'backup');

    this.checkTimer = null;
    this.lastEtag = null;
    this.lastReleaseInfo = null;
    this.isUpdating = false;

    this.ensureDirs();
  }

  static isValidStableTag(tag) {
    return isValidStableTag(tag);
  }

  static extractSemanticVersion(tag) {
    return extractSemanticVersion(tag);
  }

  static compareVersions(v1, v2) {
    return compareVersions(v1, v2);
  }

  static computeFileSha256(filePath) {
    return computeFileSha256(filePath);
  }

  static verifySignature(dataBuffer, signatureBase64, publicKeyPem) {
    return verifyManifestSignature(dataBuffer, signatureBase64, publicKeyPem);
  }

  ensureDirs() {
    for (const dir of [this.updatesDir, this.stagingDir, this.backupDir]) {
      try {
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      } catch {}
    }
  }

  getConfig() {
    let token = configManager.get('UPDATE_GITHUB_TOKEN', process.env.GITHUB_TOKEN || '');
    if (!token && process.env.UPDATE_GITHUB_TOKEN) token = process.env.UPDATE_GITHUB_TOKEN;
    if (!token && process.env.GH_TOKEN) token = process.env.GH_TOKEN;
    if (!token) {
      try {
        const cred = child_process.execSync('git credential fill', {
          input: 'protocol=https\nhost=github.com\n',
          stdio: ['pipe', 'pipe', 'ignore'],
          timeout: 1000
        }).toString();
        const m = cred.match(/password=(.*)/);
        if (m && m[1]) token = m[1].trim();
      } catch {}
    }

    return {
      enabled: configManager.getBoolean('AUTO_UPDATE_ENABLED', false),
      owner: configManager.get('UPDATE_GITHUB_OWNER', 'kamidaki'),
      repo: configManager.get('UPDATE_GITHUB_REPOSITORY', 'AION-WEB-ENGINE'),
      token,
      channel: configManager.get('UPDATE_GITHUB_CHANNEL', 'stable'),
      intervalSec: configManager.getNumber('UPDATE_CHECK_INTERVAL', 3600),
      isRequired: configManager.getBoolean('UPDATE_REQUIRED', false),
      rateLimitBps: configManager.getNumber('UPDATE_DOWNLOAD_RATE_LIMIT', 0),
      maxSizeBytes: configManager.getNumber('UPDATE_MAX_DOWNLOAD_SIZE', 524288000),
      timeoutMs: configManager.getNumber('UPDATE_TIMEOUT', 30000),
      retryCount: configManager.getNumber('UPDATE_RETRY_COUNT', 3),
      installOnStartup: configManager.getBoolean('UPDATE_INSTALL_ON_STARTUP', true),
      verifySignature: configManager.getBoolean('UPDATE_VERIFY_SIGNATURE', false),
      backupEnabled: configManager.getBoolean('UPDATE_BACKUP_ENABLED', true),
      publicKey: configManager.get('UPDATE_PUBLIC_KEY', '')
    };
  }

  hasStagedUpdate() {
    try {
      if (!fs.existsSync(this.stagingDir)) return false;
      const files = fs.readdirSync(this.stagingDir).filter(f => f !== '.release_meta.json');
      return files.length > 0;
    } catch {
      return false;
    }
  }

  async checkForUpdates() {
    const cfg = this.getConfig();
    if (!cfg.enabled) return { ok: false, reason: 'AUTO_UPDATE_DISABLED' };
    if (!cfg.owner || !cfg.repo) return { ok: false, reason: 'REPOSITORY_NOT_CONFIGURED' };

    const apiUrl = `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/releases?per_page=30`;

    try {
      const headers = {
        'User-Agent': 'AION-WEB-ENGINE-Updater/1.0.0',
        'Accept': 'application/vnd.github.v3+json'
      };
      if (cfg.token) headers['Authorization'] = `Bearer ${cfg.token}`;
      if (this.lastEtag) headers['If-None-Match'] = this.lastEtag;

      const resp = await this._httpFetch(apiUrl, { headers, timeout: cfg.timeoutMs });

      if (resp.statusCode === 304) return { ok: true, updateAvailable: false, notModified: true };
      if (resp.statusCode !== 200) return { ok: false, statusCode: resp.statusCode, reason: 'API_ERROR' };
      if (resp.headers.etag) this.lastEtag = resp.headers.etag;

      const rawReleases = JSON.parse(resp.body);
      const releasesList = Array.isArray(rawReleases) ? rawReleases : [rawReleases];
      const stableReleases = releasesList.filter(r => r && !r.draft && !r.prerelease && GitHubUpdater.isValidStableTag(r.tag_name));

      if (stableReleases.length === 0) {
        return { ok: true, updateAvailable: false, currentVersion: this.currentVersion, reason: 'NO_STABLE_RELEASES_FOUND' };
      }

      stableReleases.sort((a, b) => GitHubUpdater.compareVersions(a.tag_name, b.tag_name) * -1);
      const latestRelease = stableReleases[0];
      const remoteVersion = GitHubUpdater.extractSemanticVersion(latestRelease.tag_name);
      const hasNewer = GitHubUpdater.compareVersions(remoteVersion, this.currentVersion) > 0;

      this.lastReleaseInfo = {
        tag: latestRelease.tag_name,
        version: remoteVersion,
        publishedAt: latestRelease.published_at,
        htmlUrl: latestRelease.html_url,
        body: latestRelease.body,
        assets: (latestRelease.assets || []).map(a => ({
          name: a.name,
          size: a.size,
          url: a.url || a.browser_download_url,
          browserDownloadUrl: a.browser_download_url,
          sha256: null
        })),
        isMandatory: cfg.isRequired || (latestRelease.body && latestRelease.body.includes('[MANDATORY]'))
      };

      if (hasNewer) this.emit('updateAvailable', this.lastReleaseInfo);

      return {
        ok: true,
        updateAvailable: hasNewer,
        currentVersion: this.currentVersion,
        latestVersion: remoteVersion,
        tag: latestRelease.tag_name,
        release: this.lastReleaseInfo
      };
    } catch (err) {
      logger.logEvent('UPDATE_CHECK_FAILED', { error: err.message });
      return { ok: false, error: err.message };
    }
  }

  async downloadAndStage(releaseInfo) {
    const cfg = this.getConfig();
    if (this.isUpdating) return { ok: false, reason: 'UPDATE_IN_PROGRESS' };

    if (releaseInfo.version && GitHubUpdater.compareVersions(releaseInfo.version, this.currentVersion) < 0) {
      return {
        ok: false,
        reason: 'UNAUTHORIZED_DOWNGRADE_REJECTED',
        error: `Cannot downgrade from current version ${this.currentVersion} to ${releaseInfo.version}`
      };
    }

    this.isUpdating = true;
    this.ensureDirs();

    try {
      for (const f of fs.readdirSync(this.stagingDir)) {
        try { fs.unlinkSync(path.join(this.stagingDir, f)); } catch {}
      }
    } catch {}

    try {
      const assets = releaseInfo.assets || [];
      if (assets.length === 0) throw new Error('No assets found in release');

      const totalSize = assets.reduce((acc, a) => acc + (a.size || 0), 0);
      if (totalSize > cfg.maxSizeBytes) {
        throw new Error(`Total download size (${totalSize} bytes) exceeds configured limit (${cfg.maxSizeBytes} bytes)`);
      }

      const downloadedMap = new Map();
      for (const asset of assets) {
        if (asset.name.includes('..') || path.isAbsolute(asset.name) || /[\/\\]/.test(asset.name)) {
          throw new Error(`Path traversal attempt detected in asset filename: ${asset.name}`);
        }
        const targetFile = path.join(this.stagingDir, asset.name);
        const downloadUrl = (cfg.token && asset.url) ? asset.url : (asset.browserDownloadUrl || asset.url);
        await this._downloadFile(downloadUrl, targetFile, cfg.timeoutMs, cfg.retryCount, cfg.token);
        downloadedMap.set(asset.name, targetFile);
      }

      const { manifestHashes, manifestSig, manifestRaw } = parseReleaseManifest(downloadedMap);

      if (cfg.verifySignature && cfg.publicKey) {
        if (!manifestSig || !manifestRaw) {
          throw new Error('Digital signature verification required, but release manifest lacks valid signature.');
        }
        if (!GitHubUpdater.verifySignature(manifestRaw, manifestSig, cfg.publicKey)) {
          throw new Error('Digital signature verification FAILED. Untrusted or modified release manifest.');
        }
      }

      for (const asset of assets) {
        const filePath = downloadedMap.get(asset.name);
        if (!filePath || !fs.existsSync(filePath)) continue;
        const expectedHash = manifestHashes[asset.name] || asset.sha256;
        if (expectedHash) {
          const actualHash = GitHubUpdater.computeFileSha256(filePath).toLowerCase();
          if (actualHash !== expectedHash.toLowerCase()) {
            throw new Error(`SHA-256 digest mismatch for asset ${asset.name}. Expected: ${expectedHash}, Actual: ${actualHash}`);
          }
        }
      }

      const metaPath = path.join(this.stagingDir, '.release_meta.json');
      fs.writeFileSync(metaPath, JSON.stringify({ version: releaseInfo.version, timestamp: Date.now() }), 'utf-8');

      return { ok: true, stagedDir: this.stagingDir, count: assets.length };
    } catch (err) {
      logger.logEvent('UPDATE_DOWNLOAD_FAILED', { error: err.message });
      try {
        for (const f of fs.readdirSync(this.stagingDir)) {
          try { fs.unlinkSync(path.join(this.stagingDir, f)); } catch {}
        }
      } catch {}
      return { ok: false, error: err.message };
    } finally {
      this.isUpdating = false;
    }
  }

  async applyUpdate(activePlayersCount = 0) {
    const cfg = this.getConfig();
    if (activePlayersCount > 0) {
      return {
        ok: false,
        deferred: true,
        reason: 'ACTIVE_PLAYERS_ONLINE',
        message: 'Cannot update while players are actively playing. Update scheduled when server is idle.'
      };
    }

    try {
      const stagedFiles = fs.readdirSync(this.stagingDir).filter(f => f !== '.release_meta.json');
      if (stagedFiles.length === 0) return { ok: false, reason: 'NO_STAGED_FILES' };

      const metaPath = path.join(this.stagingDir, '.release_meta.json');
      if (fs.existsSync(metaPath)) {
        try {
          const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
          if (meta.version && GitHubUpdater.compareVersions(meta.version, this.currentVersion) < 0) {
            throw new Error(`Staged release ${meta.version} is older than current version ${this.currentVersion}. Downgrade prohibited.`);
          }
        } catch (e) {
          if (e.message.includes('Downgrade')) throw e;
        }
      }

      if (cfg.backupEnabled) {
        for (const file of stagedFiles) {
          const destPath = path.join(this.rootDir, file);
          if (fs.existsSync(destPath)) {
            safeCopyOrReplaceFile(destPath, path.join(this.backupDir, file));
          }
        }
      }

      const zipAsset = stagedFiles.find(f => f.endsWith('.zip'));
      if (zipAsset) {
        this._extractZipArchive(path.join(this.stagingDir, zipAsset), this.rootDir);
      }

      for (const file of stagedFiles) {
        if (file.endsWith('.zip')) {
          try { fs.unlinkSync(path.join(this.stagingDir, file)); } catch {}
          continue;
        }
        const srcPath = path.join(this.stagingDir, file);
        const destPath = path.join(this.rootDir, file);
        safeCopyOrReplaceFile(srcPath, destPath);
        if (file === 'Aion.Web.Engine.exe') {
          try { safeCopyOrReplaceFile(srcPath, path.join(this.rootDir, 'Aion Web Engine.exe')); } catch {}
        }
        fs.unlinkSync(srcPath);
      }

      try { if (fs.existsSync(metaPath)) fs.unlinkSync(metaPath); } catch {}
      logger.logEvent('UPDATE_APPLIED', { files: stagedFiles.length });
      return { ok: true, updatedFiles: stagedFiles.length };
    } catch (err) {
      logger.logEvent('UPDATE_APPLY_FAILED', { error: err.message, action: 'ROLLING_BACK' });
      this.rollback();
      return { ok: false, error: err.message, rolledBack: true };
    }
  }

  rollback() {
    try {
      if (!fs.existsSync(this.backupDir)) return;
      const backupFiles = fs.readdirSync(this.backupDir);
      for (const file of backupFiles) {
        safeCopyOrReplaceFile(path.join(this.backupDir, file), path.join(this.rootDir, file));
      }
      logger.logEvent('ROLLBACK_COMPLETED', { restoredFiles: backupFiles.length });
    } catch (e) {
      logger.logEvent('ROLLBACK_ERROR', { error: e.message });
    }
  }

  _extractZipArchive(zipPath, targetDir) {
    return extractZipArchive(zipPath, targetDir);
  }

  _httpFetch(urlStr, options = {}) {
    return httpFetch(urlStr, options);
  }

  _downloadFile(urlStr, destPath, timeoutMs = 30000, maxRetries = 3, token = undefined) {
    const effectiveToken = (token !== undefined) ? token : this.getConfig().token;
    return downloadFileWithRetry(urlStr, destPath, timeoutMs, maxRetries, effectiveToken);
  }
}

export const gitHubUpdater = new GitHubUpdater();
export default gitHubUpdater;
