// backend/http/HttpHelpers.js
// Shared HTTP response serialization, bounded JSON parsing, MIME table, and HTTP 206 Range file streaming.

import fs from 'node:fs';

export const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.dds': 'application/octet-stream',
  '.pak': 'application/octet-stream',
  '.cgf': 'application/octet-stream',
  '.bin': 'application/octet-stream',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml'
};

export function sendJson(res, statusCode, data, { allowCors = true } = {}) {
  const jsonStr = JSON.stringify(data);
  const buf = Buffer.from(jsonStr, 'utf-8');
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': buf.length,
    'Cache-Control': 'no-store, no-cache, must-revalidate',
    'X-Content-Type-Options': 'nosniff'
  };
  if (allowCors) {
    headers['Access-Control-Allow-Origin'] = '*';
  }
  res.writeHead(statusCode, headers);
  res.end(buf);
}

export function parseJsonBody(req, maxBytes = 1048576) {
  return new Promise((resolve, reject) => {
    let body = '';
    const limit = maxBytes || 1048576;
    req.on('data', chunk => {
      body += chunk;
      if (body.length > limit) {
        req.destroy();
        reject(new Error('Payload Too Large'));
      }
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

export function streamLocalFileWithRange(
  req,
  res,
  match,
  extraHeaderKey = null,
  extraHeaderVal = null,
  { noStore = false, contentType = 'application/octet-stream' } = {}
) {
  try {
    const total = match.sizeBytes;
    const rangeHeader = req.headers.range;
    let mtimeMs = match.mtimeMs;
    if (!Number.isFinite(mtimeMs) && match.absPath) {
      try { mtimeMs = fs.statSync(match.absPath).mtimeMs; } catch { mtimeMs = 0; }
    }
    const etag = `"vfs-${total.toString(16)}-${Math.floor(mtimeMs || 0).toString(16)}"`;
    const cacheControl = noStore
      ? 'no-store, no-cache, must-revalidate'
      : (match.immutable !== false ? 'public, max-age=31536000, immutable' : 'public, max-age=3600');
    const baseHeaders = {
      'Content-Type': contentType,
      'Accept-Ranges': 'bytes',
      'ETag': etag,
      'Cache-Control': cacheControl
    };
    if (extraHeaderKey && extraHeaderVal) baseHeaders[extraHeaderKey] = extraHeaderVal;

    if (!rangeHeader && !noStore && req.headers['if-none-match'] === etag) {
      res.writeHead(304, baseHeaders);
      res.end();
      return;
    }

    if (rangeHeader && /^bytes=\d*-\d*$/i.test(rangeHeader.trim())) {
      const parts = rangeHeader.trim().replace(/^bytes=/i, '').split('-');
      let start = parts[0] === '' ? 0 : parseInt(parts[0], 10);
      let end = parts[1] === '' ? (total - 1) : parseInt(parts[1], 10);
      if (parts[0] === '' && parts[1] !== '') {
        const suffixLen = parseInt(parts[1], 10);
        start = Math.max(0, total - suffixLen);
        end = total - 1;
      }
      end = Math.min(end, total - 1);
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || start >= total) {
        res.writeHead(416, { 'Content-Range': `bytes */${total}` });
        res.end();
        return;
      }
      res.writeHead(206, {
        ...baseHeaders,
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Content-Length': (end - start) + 1
      });
      if (req.method === 'HEAD') { res.end(); return; }
      fs.createReadStream(match.absPath, { start, end }).pipe(res);
      return;
    }

    res.writeHead(200, { ...baseHeaders, 'Content-Length': total });
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(match.absPath).pipe(res);
  } catch (err) {
    sendJson(res, 500, { ok: false, error: err.message });
  }
}
