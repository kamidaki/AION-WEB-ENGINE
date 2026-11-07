// server/GitHubUpdater.js
// Aion Classic 5.0 — Decoupled GitHub Releases Auto-Updater Engine
// Lost Academy Group — Secure Staging, SHA-256 Manifest Verification & Rollback

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import child_process from 'node:child_process';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { appDataManager } from './AppDataManager.js';
import configManager from './ConfigManager.js';
import logger from './Logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT = path.dirname(__dirname);

let defaultPkgVersion = '1.0.0';
try {
  const pkgPath = path.join(DEFAULT_ROOT, 'package.json');
  if (fs.existsSync(pkgPath)) {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
    if (pkg.version) defaultPkgVersion = pkg.version;
  }
} catch {}

function safeCopyOrReplaceFile(srcPath, destPath) {
  try {
    fs.copyFileSync(srcPath, destPath);
  } catch (err) {
    if (err.code === 'EBUSY' || err.code === 'EPERM') {
      const oldPath = destPath + '.old';
      try { if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath); } catch {}
      try {
        fs.renameSync(destPath, oldPath);
        fs.copyFileSync(srcPath, destPath);
      } catch (innerErr) {
        throw new Error(`Failed to replace locked file ${destPath}: ${innerErr.message}`);
      }
    } else {
      throw err;
    }
  }
}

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
      maxSizeBytes: configManager.getNumber('UPDATE_MAX_DOWNLOAD_SIZE', 524288000), // 500 MB
      timeoutMs: configManager.getNumber('UPDATE_TIMEOUT', 30000),
      retryCount: configManager.getNumber('UPDATE_RETRY_COUNT', 3),
      installOnStartup: configManager.getBoolean('UPDATE_INSTALL_ON_STARTUP', true),
      verifySignature: configManager.getBoolean('UPDATE_VERIFY_SIGNATURE', false),
      backupEnabled: configManager.getBoolean('UPDATE_BACKUP_ENABLED', true),
      publicKey: configManager.get('UPDATE_PUBLIC_KEY', ''),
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

  /**
   * Validates if a tag strictly conforms to the official stable release format:
   * webport-vMAJOR.MINOR.PATCH (e.g. webport-v1.0.0, webport-v1.0.1)
   */
  static isValidStableTag(tag) {
    return /^webport-v\d+\.\d+\.\d+$/.test(tag || '');
  }

  /**
   * Extracts clean semantic version string from a tag (e.g. "webport-v1.0.0" -> "1.0.0").
   */
  static extractSemanticVersion(tag) {
    if (!tag) return '0.0.0';
    const match = tag.match(/webport-v(\d+\.\d+\.\d+)/);
    if (match) return match[1];
    return tag.replace(/^[^\d]*/, '').split('-')[0] || '0.0.0';
  }

  /**
   * Compares two semantic version strings (e.g. "5.0.1" vs "5.0.0" or "webport-v1.0.1" vs "1.0.0").
   * Returns: 1 if v1 > v2, -1 if v1 < v2, 0 if equal.
   */
  static compareVersions(v1, v2) {
    const clean1 = (v1 || '').replace(/^[^\d]*/, '').split('-')[0];
    const clean2 = (v2 || '').replace(/^[^\d]*/, '').split('-')[0];
    const parts1 = clean1.split('.').map(p => parseInt(p, 10) || 0);
    const parts2 = clean2.split('.').map(p => parseInt(p, 10) || 0);

    for (let i = 0; i < Math.max(parts1.length, parts2.length); i++) {
      const p1 = parts1[i] || 0;
      const p2 = parts2[i] || 0;
      if (p1 > p2) return 1;
      if (p1 < p2) return -1;
    }
    return 0;
  }

  /**
   * Computes SHA-256 digest of a local file.
   */
  static computeFileSha256(filePath) {
    const hash = crypto.createHash('sha256');
    const buf = fs.readFileSync(filePath);
    hash.update(buf);
    return hash.digest('hex');
  }

  /**
   * Verifies digital signature of a manifest using a public key.
   */
  static verifySignature(dataBuffer, signatureBase64, publicKeyPem) {
    try {
      const verifier = crypto.createVerify('SHA256');
      verifier.update(dataBuffer);
      return verifier.verify(publicKeyPem, signatureBase64, 'base64');
    } catch (e) {
      return false;
    }
  }

  /**
   * Checks GitHub Releases API asynchronously for a new release.
   * Filters exclusively for stable releases matching webport-vMAJOR.MINOR.PATCH.
   * Development, beta, test and candidate releases (dev-*, test-*, beta-*, rc-*)
   * as well as prereleases and drafts are strictly ignored.
   */
  async checkForUpdates() {
    const cfg = this.getConfig();
    if (!cfg.enabled) {
      return { ok: false, reason: 'AUTO_UPDATE_DISABLED' };
    }

    if (!cfg.owner || !cfg.repo) {
      return { ok: false, reason: 'REPOSITORY_NOT_CONFIGURED' };
    }

    const apiUrl = `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/releases?per_page=30`;

    try {
      const headers = {
        'User-Agent': 'AION-WEB-ENGINE-Updater/1.0.0',
        'Accept': 'application/vnd.github.v3+json'
      };
      if (cfg.token) {
        headers['Authorization'] = `Bearer ${cfg.token}`;
      }
      if (this.lastEtag) {
        headers['If-None-Match'] = this.lastEtag;
      }

      const resp = await this._httpFetch(apiUrl, { headers, timeout: cfg.timeoutMs });

      if (resp.statusCode === 304) {
        return { ok: true, updateAvailable: false, notModified: true };
      }

      if (resp.statusCode !== 200) {
        return { ok: false, statusCode: resp.statusCode, reason: 'API_ERROR' };
      }

      if (resp.headers.etag) {
        this.lastEtag = resp.headers.etag;
      }

      const rawReleases = JSON.parse(resp.body);
      const releasesList = Array.isArray(rawReleases) ? rawReleases : [rawReleases];

      // Filter exclusively for official stable releases (Requirement 12.2 & 12.3)
      const stableReleases = releasesList.filter(r => {
        if (!r || r.draft || r.prerelease) return false;
        return GitHubUpdater.isValidStableTag(r.tag_name);
      });

      if (stableReleases.length === 0) {
        return {
          ok: true,
          updateAvailable: false,
          currentVersion: this.currentVersion,
          reason: 'NO_STABLE_RELEASES_FOUND'
        };
      }

      // Sort descending by semantic version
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

      if (hasNewer) {
        this.emit('updateAvailable', this.lastReleaseInfo);
      }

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

  /**
   * Downloads and stages release assets safely with SHA-256 validation and downgrade protection.
   */
  async downloadAndStage(releaseInfo) {
    const cfg = this.getConfig();
    if (this.isUpdating) {
      return { ok: false, reason: 'UPDATE_IN_PROGRESS' };
    }

    // Downgrade protection (Requirement 4.5)
    if (releaseInfo.version && GitHubUpdater.compareVersions(releaseInfo.version, this.currentVersion) < 0) {
      return {
        ok: false,
        reason: 'UNAUTHORIZED_DOWNGRADE_REJECTED',
        error: `Cannot downgrade from current version ${this.currentVersion} to ${releaseInfo.version}`
      };
    }

    this.isUpdating = true;
    this.ensureDirs();

    // Clean previous staging directory
    try {
      const existing = fs.readdirSync(this.stagingDir);
      for (const f of existing) {
        try { fs.unlinkSync(path.join(this.stagingDir, f)); } catch {}
      }
    } catch {}

    try {
      const assets = releaseInfo.assets || [];
      if (assets.length === 0) {
        throw new Error('No assets found in release');
      }

      // Check max download size limit
      const totalSize = assets.reduce((acc, a) => acc + (a.size || 0), 0);
      if (totalSize > cfg.maxSizeBytes) {
        throw new Error(`Total download size (${totalSize} bytes) exceeds configured limit (${cfg.maxSizeBytes} bytes)`);
      }

      // 1. Download all assets to staging
      const downloadedMap = new Map();
      for (const asset of assets) {
        // Path traversal validation (Zip Slip / Filename check)
        if (asset.name.includes('..') || path.isAbsolute(asset.name) || /[\/\\]/.test(asset.name)) {
          throw new Error(`Path traversal attempt detected in asset filename: ${asset.name}`);
        }

        const targetFile = path.join(this.stagingDir, asset.name);
        const downloadUrl = (cfg.token && asset.url) ? asset.url : (asset.browserDownloadUrl || asset.url);
        await this._downloadFile(downloadUrl, targetFile, cfg.timeoutMs, cfg.retryCount, cfg.token);
        downloadedMap.set(asset.name, targetFile);
      }

      // 2. Look for manifest file (release_manifest.json or manifest.json or SHA256SUMS)
      let manifestHashes = {};
      let manifestSig = null;
      let manifestRaw = null;

      if (downloadedMap.has('release_manifest.json')) {
        manifestRaw = fs.readFileSync(downloadedMap.get('release_manifest.json'));
        const m = JSON.parse(manifestRaw.toString('utf-8'));
        manifestHashes = m.files || {};
        manifestSig = m.signature || null;
      } else if (downloadedMap.has('manifest.json')) {
        manifestRaw = fs.readFileSync(downloadedMap.get('manifest.json'));
        const m = JSON.parse(manifestRaw.toString('utf-8'));
        manifestHashes = m.files || {};
        manifestSig = m.signature || null;
      } else if (downloadedMap.has('SHA256SUMS')) {
        const sums = fs.readFileSync(downloadedMap.get('SHA256SUMS'), 'utf-8');
        for (const line of sums.split('\n')) {
          const parts = line.trim().split(/\s+/);
          if (parts.length >= 2) {
            manifestHashes[parts[1].replace(/^\*/, '')] = parts[0].toLowerCase();
          }
        }
      }

      // 3. Optional digital signature verification
      if (cfg.verifySignature && cfg.publicKey) {
        if (!manifestSig || !manifestRaw) {
          throw new Error('Digital signature verification required, but release manifest lacks valid signature.');
        }
        const isValidSig = GitHubUpdater.verifySignature(manifestRaw, manifestSig, cfg.publicKey);
        if (!isValidSig) {
          throw new Error('Digital signature verification FAILED. Untrusted or modified release manifest.');
        }
      }

      // 4. SHA-256 verification against manifest or metadata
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

      // Save staged release metadata descriptor
      const metaPath = path.join(this.stagingDir, '.release_meta.json');
      fs.writeFileSync(metaPath, JSON.stringify({
        version: releaseInfo.version,
        timestamp: Date.now()
      }), 'utf-8');

      return { ok: true, stagedDir: this.stagingDir, count: assets.length };
    } catch (err) {
      logger.logEvent('UPDATE_DOWNLOAD_FAILED', { error: err.message });
      // Clean up damaged staging directory
      try {
        const files = fs.readdirSync(this.stagingDir);
        for (const f of files) {
          try { fs.unlinkSync(path.join(this.stagingDir, f)); } catch {}
        }
      } catch {}
      return { ok: false, error: err.message };
    } finally {
      this.isUpdating = false;
    }
  }

  /**
   * Applies staged updates with backup and rollback.
   */
  async applyUpdate(activePlayersCount = 0) {
    const cfg = this.getConfig();

    // Situation A: Online players exist -> reject application until sessions close
    if (activePlayersCount > 0) {
      return {
        ok: false,
        deferred: true,
        reason: 'ACTIVE_PLAYERS_ONLINE',
        message: 'Cannot update while players are actively playing. Update scheduled when server is idle.'
      };
    }

    // Situation B & C: Apply atomically with rollback
    try {
      const stagedFiles = fs.readdirSync(this.stagingDir).filter(f => f !== '.release_meta.json');
      if (stagedFiles.length === 0) {
        return { ok: false, reason: 'NO_STAGED_FILES' };
      }

      // Downgrade protection verification on staged metadata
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

      // 1. Create backup if enabled
      if (cfg.backupEnabled) {
        for (const file of stagedFiles) {
          const destPath = path.join(this.rootDir, file);
          if (fs.existsSync(destPath)) {
            const backupFile = path.join(this.backupDir, file);
            safeCopyOrReplaceFile(destPath, backupFile);
          }
        }
      }

      // 2. Extract release archive if present, updating all web engine components
      const zipAsset = stagedFiles.find(f => f.endsWith('.zip'));
      if (zipAsset) {
        const zipPath = path.join(this.stagingDir, zipAsset);
        this._extractZipArchive(zipPath, this.rootDir);
      }

      // 3. Atomic copy remaining staged files to destination for loose files
      for (const file of stagedFiles) {
        if (file.endsWith('.zip')) {
          try { fs.unlinkSync(path.join(this.stagingDir, file)); } catch {}
          continue;
        }

        const srcPath = path.join(this.stagingDir, file);
        const destPath = path.join(this.rootDir, file);
        safeCopyOrReplaceFile(srcPath, destPath);

        // Alias & Canonical Path Synchronization:
        // Aion.Web.Port.exe <-> Aion Web Port.exe
        if (file === 'Aion.Web.Port.exe') {
          const spaceDest = path.join(this.rootDir, 'Aion Web Port.exe');
          try { safeCopyOrReplaceFile(srcPath, spaceDest); } catch {}
        }
        // aion_bridge.exe -> also update server/native/aion_bridge.exe if server/native exists
        if (file === 'aion_bridge.exe') {
          const nativeDest = path.join(this.rootDir, 'server', 'native', 'aion_bridge.exe');
          if (fs.existsSync(path.dirname(nativeDest))) {
            try { safeCopyOrReplaceFile(srcPath, nativeDest); } catch {}
          }
        }

        fs.unlinkSync(srcPath);
      }

      try {
        if (fs.existsSync(metaPath)) fs.unlinkSync(metaPath);
      } catch {}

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
        const backupPath = path.join(this.backupDir, file);
        const destPath = path.join(this.rootDir, file);
        safeCopyOrReplaceFile(backupPath, destPath);
      }
      logger.logEvent('ROLLBACK_COMPLETED', { restoredFiles: backupFiles.length });
    } catch (e) {
      logger.logEvent('ROLLBACK_ERROR', { error: e.message });
    }
  }

  _extractZipArchive(zipPath, targetDir) {
    try {
      child_process.execFileSync('tar', ['-xf', zipPath, '-C', targetDir], { stdio: 'pipe' });
      logger.logEvent('UPDATE_ARCHIVE_EXTRACTED', { method: 'tar', file: path.basename(zipPath) });
      return true;
    } catch (tarErr) {
      try {
        const psCmd = `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${targetDir.replace(/'/g, "''")}' -Force`;
        child_process.execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', psCmd], { stdio: 'pipe' });
        logger.logEvent('UPDATE_ARCHIVE_EXTRACTED', { method: 'powershell', file: path.basename(zipPath) });
        return true;
      } catch (psErr) {
        logger.logEvent('UPDATE_ARCHIVE_EXTRACT_FAILED', { error: psErr.message });
        throw new Error(`Failed to extract update archive ${zipPath}: ${psErr.message}`);
      }
    }
  }

  _httpFetch(urlStr, options = {}) {
    return new Promise((resolve, reject) => {
      const client = urlStr.startsWith('https') ? https : http;
      const req = client.get(urlStr, options, (res) => {
        let body = '';
        res.on('data', chunk => body += chunk);
        res.on('end', () => {
          resolve({
            statusCode: res.statusCode,
            headers: res.headers,
            body
          });
        });
      });
      req.on('error', reject);
      if (options.timeout) {
        req.setTimeout(options.timeout, () => {
          req.destroy();
          reject(new Error('Request timed out'));
        });
      }
    });
  }

  _downloadFile(urlStr, destPath, timeoutMs = 30000, maxRetries = 3, token = undefined) {
    const effectiveToken = (token !== undefined) ? token : this.getConfig().token;
    return new Promise((resolve, reject) => {
      let attempts = 0;

      const attempt = () => {
        attempts++;
        const parsed = new URL(urlStr);
        const client = parsed.protocol === 'https:' ? https : http;
        const headers = {
          'User-Agent': 'AION-WEB-ENGINE-Updater/1.1.0',
          'Accept': 'application/octet-stream'
        };
        // CRITICAL: Only send GitHub Bearer Authorization to api.github.com!
        // S3 / CDN redirects reject requests with 400 if Bearer token is forwarded.
        if (effectiveToken && parsed.hostname === 'api.github.com') {
          headers['Authorization'] = `Bearer ${effectiveToken}`;
        }

        const file = fs.createWriteStream(destPath);
        const req = client.get(urlStr, { headers, timeout: timeoutMs }, (res) => {
          if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
            file.close();
            try { fs.unlinkSync(destPath); } catch {}
            // Follow redirect: strip token if redirecting off api.github.com (e.g. AWS S3)
            const nextUrl = res.headers.location;
            const nextParsed = new URL(nextUrl, urlStr);
            const forwardToken = (nextParsed.hostname === 'api.github.com') ? effectiveToken : null;
            return this._downloadFile(nextUrl, destPath, timeoutMs, maxRetries, forwardToken).then(resolve).catch(reject);
          }
          if (res.statusCode !== 200) {
            file.close();
            try { fs.unlinkSync(destPath); } catch {}
            if (attempts <= maxRetries) {
              return setTimeout(attempt, 1000 * attempts);
            }
            return reject(new Error(`Download failed with status ${res.statusCode}`));
          }
          res.pipe(file);
          file.on('finish', () => {
            file.close(resolve);
          });
        });

        req.on('error', (err) => {
          file.close();
          try { fs.unlinkSync(destPath); } catch {}
          if (attempts <= maxRetries) {
            setTimeout(attempt, 1000 * attempts);
          } else {
            reject(err);
          }
        });
      };

      attempt();
    });
  }
}

export const gitHubUpdater = new GitHubUpdater();
export default gitHubUpdater;
