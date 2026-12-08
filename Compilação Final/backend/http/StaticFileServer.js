// backend/http/StaticFileServer.js
// Static frontend asset serving, shell memory priming cache, ETag/304, Gzip, and dev-mode WASM fallback.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { MIME_TYPES, sendJson } from './HttpHelpers.js';

export const MEMORY_CACHE = new Map();

export function primeAssetsIntoMemory(publicDir) {
  const criticalFiles = [
    'index.html',
    'favicon.ico',
    'assets/logo.png',
    'assets/android-chrome-512x512.png'
  ];
  for (const rel of criticalFiles) {
    const fp = path.join(publicDir, rel);
    if (fs.existsSync(fp)) {
      try {
        const buf = fs.readFileSync(fp);
        MEMORY_CACHE.set(rel.replace(/\\/g, '/'), buf);
      } catch {}
    }
  }
  console.log(`[AION WEB RUNTIME] Primed ${MEMORY_CACHE.size} shell assets in memory.`);
}

export function serveStaticAsset(req, res, pathname, { rootDir, publicDir, wasmFallbackDir }) {
  if (req.method === 'GET' && (pathname === '/favicon.ico' || pathname === '/favicon.png')) {
    const favPath = path.join(publicDir, 'favicon.ico');
    if (fs.existsSync(favPath)) {
      const stat = fs.statSync(favPath);
      res.writeHead(200, {
        'Content-Type': 'image/x-icon',
        'Content-Length': stat.size,
        'Cache-Control': 'public, max-age=86400',
        'Access-Control-Allow-Origin': '*'
      });
      fs.createReadStream(favPath).pipe(res);
      return;
    }
  }

  let reqPath = pathname;
  if (reqPath === '/admin' || reqPath === '/admin/') {
    reqPath = '/admin/index.html';
  }

  let filePath = path.join(publicDir, reqPath === '/' ? 'index.html' : reqPath);

  // Directory traversal prevention
  const normalizedPublicRoot = path.resolve(publicDir);
  let resolvedFile = path.resolve(filePath);
  if (resolvedFile !== normalizedPublicRoot && !resolvedFile.startsWith(normalizedPublicRoot + path.sep)) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }

  // Dev/source mode fallback: serve compiled WASM artifacts from Compilação Final/frontend/wasm
  if (!fs.existsSync(resolvedFile) && reqPath.startsWith('/wasm/') && path.basename(rootDir) === 'Código Fonte - Aion Web Port') {
    const wasmRel = reqPath.replace(/^\/wasm\//, '');
    const normalizedWasmFallback = path.resolve(wasmFallbackDir);
    const wasmCandidate = path.resolve(normalizedWasmFallback, wasmRel);
    if (wasmCandidate.startsWith(normalizedWasmFallback + path.sep) && fs.existsSync(wasmCandidate)) {
      resolvedFile = wasmCandidate;
    }
  }

  filePath = resolvedFile;

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 Not Found');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const acceptEncoding = req.headers['accept-encoding'] || '';
    const shouldGzip = /\b(gzip)\b/.test(acceptEncoding) && ['.html', '.css', '.js', '.json', '.xml', '.bin', '.dds'].includes(ext);

    const isAdminAsset = reqPath === '/admin' || reqPath.startsWith('/admin/');
    const headers = {
      'Content-Type': contentType,
      'Cache-Control': ['.html', '.js', '.css', '.wasm', '.wgsl', '.json', '.xml'].includes(ext)
        ? 'no-cache'
        : 'public, max-age=3600',
      'ETag': `"${stats.size.toString(16)}-${stats.mtimeMs.toString(16)}"`,
      'Last-Modified': stats.mtime.toUTCString(),
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin'
    };
    if (ext === '.html') {
      if (isAdminAsset) {
        headers['X-Frame-Options'] = 'DENY';
        headers['Content-Security-Policy'] = "frame-ancestors 'none'";
      } else {
        headers['Content-Security-Policy'] = "frame-ancestors 'self' https://discord.com https://*.discord.com https://*.discordsays.com";
      }
    }

    if (req.headers['if-none-match'] === headers['ETag']) {
      res.writeHead(304, headers);
      res.end();
      return;
    }

    if (shouldGzip) {
      headers['Content-Encoding'] = 'gzip';
      res.writeHead(200, headers);
      const rawStream = fs.createReadStream(filePath);
      const gzip = zlib.createGzip({ level: 6 });
      rawStream.pipe(gzip).pipe(res);
      rawStream.on('error', () => {
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
    } else {
      headers['Content-Length'] = stats.size;
      res.writeHead(200, headers);
      const stream = fs.createReadStream(filePath);
      stream.on('error', (streamErr) => {
        console.warn('[AION WEB RUNTIME] Stream error:', streamErr.message);
        if (!res.headersSent) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('500 Internal Error');
        }
      });
      res.on('error', () => stream.destroy());
      stream.pipe(res);
    }
  });
}
