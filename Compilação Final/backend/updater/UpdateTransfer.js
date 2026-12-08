// backend/updater/UpdateTransfer.js
// Low-level GitHub updater transport, SHA-256 & signature verification, safe file replacement, and ZIP extraction.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import child_process from 'node:child_process';
import logger from '../Logger.js';

export function safeCopyOrReplaceFile(srcPath, destPath) {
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

export function isValidStableTag(tag) {
  return /^webport-v\d+\.\d+\.\d+$/.test(tag || '');
}

export function extractSemanticVersion(tag) {
  if (!tag) return '0.0.0';
  const match = tag.match(/webport-v(\d+\.\d+\.\d+)/);
  if (match) return match[1];
  return tag.replace(/^[^\d]*/, '').split('-')[0] || '0.0.0';
}

export function compareVersions(v1, v2) {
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

export function computeFileSha256(filePath) {
  const hash = crypto.createHash('sha256');
  const buf = fs.readFileSync(filePath);
  hash.update(buf);
  return hash.digest('hex');
}

export function verifyManifestSignature(dataBuffer, signatureBase64, publicKeyPem) {
  try {
    const verifier = crypto.createVerify('SHA256');
    verifier.update(dataBuffer);
    return verifier.verify(publicKeyPem, signatureBase64, 'base64');
  } catch {
    return false;
  }
}

export function parseReleaseManifest(downloadedMap) {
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

  return { manifestHashes, manifestSig, manifestRaw };
}

export function extractZipArchive(zipPath, targetDir) {
  try {
    child_process.execFileSync('tar', ['-xf', zipPath, '-C', targetDir], { stdio: 'pipe' });
    logger.logEvent('UPDATE_ARCHIVE_EXTRACTED', { method: 'tar', file: path.basename(zipPath) });
    return true;
  } catch {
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

export function httpFetch(urlStr, options = {}) {
  return new Promise((resolve, reject) => {
    const client = urlStr.startsWith('https') ? https : http;
    const req = client.get(urlStr, options, (res) => {
      let body = '';
      res.on('data', chunk => { body += chunk; });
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

function isAllowedUpdateDownloadUrl(parsedUrl) {
  const host = (parsedUrl.hostname || '').toLowerCase();
  if (host === '127.0.0.1' || host === 'localhost' || host === '::1') {
    return parsedUrl.protocol === 'http:' || parsedUrl.protocol === 'https:';
  }
  if (parsedUrl.protocol !== 'https:') return false;
  return host === 'api.github.com'
    || host === 'github.com'
    || host === 'codeload.github.com'
    || host.endsWith('.githubusercontent.com');
}

export function downloadFileWithRetry(urlStr, destPath, timeoutMs = 30000, maxRetries = 3, effectiveToken = null, redirectDepth = 0) {
  return new Promise((resolve, reject) => {
    if (redirectDepth > 5) {
      return reject(new Error('Too many redirects during update download'));
    }
    let parsed;
    try {
      parsed = new URL(urlStr);
    } catch {
      return reject(new Error('Invalid update download URL'));
    }
    if (!isAllowedUpdateDownloadUrl(parsed)) {
      return reject(new Error(`Blocked untrusted or non-HTTPS update URL: ${parsed.origin}`));
    }

    let attempts = 0;

    const attempt = () => {
      attempts++;
      const client = parsed.protocol === 'https:' ? https : http;
      const headers = {
        'User-Agent': 'AION-WEB-ENGINE-Updater/1.2.9',
        'Accept': 'application/octet-stream'
      };
      if (effectiveToken && parsed.hostname === 'api.github.com') {
        headers['Authorization'] = `Bearer ${effectiveToken}`;
      }

      const file = fs.createWriteStream(destPath);
      const req = client.get(urlStr, { headers, timeout: timeoutMs }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          file.close();
          try { fs.unlinkSync(destPath); } catch {}
          const nextUrl = new URL(res.headers.location, urlStr).toString();
          const nextParsed = new URL(nextUrl);
          if (!isAllowedUpdateDownloadUrl(nextParsed)) {
            return reject(new Error(`Blocked untrusted redirect host: ${nextParsed.origin}`));
          }
          const forwardToken = (nextParsed.hostname === 'api.github.com') ? effectiveToken : null;
          return downloadFileWithRetry(nextUrl, destPath, timeoutMs, maxRetries, forwardToken, redirectDepth + 1).then(resolve).catch(reject);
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
        file.on('finish', () => file.close(resolve));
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
