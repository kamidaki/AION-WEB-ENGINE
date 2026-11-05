// cloudflare/worker.js
// Cloudflare Edge Worker Shield for Aion Classic Web Runtime
// Lost Academy Group — Hardened Edge Gateway & Anti-Abuse Firewall
// Authorizes only requests originating from Aion Web, protects against Layer 7 DDoS, and enforces rate limits.

const CONFIG = {
  CLIENT_INTEGRITY_TOKEN: 'aion_lost_academy_secure_v5',
  MAX_REQUESTS_PER_MINUTE: 120,
  API_BURST_LIMIT_PER_10S: 25,
  ALLOWED_ORIGINS: [
    'https://aion.aionlostacademy.com',
    'https://www.aionlostacademy.com',
    'http://localhost:3000',
    'http://127.0.0.1:3000'
  ]
};

// In-memory rate limiting cache for Edge execution contexts
const ipRateLimit = new Map();

function isRateLimited(ip, isApi) {
  const now = Date.now();
  let record = ipRateLimit.get(ip);
  if (!record) {
    record = { windowStart: now, count: 0, apiRecent: [] };
    ipRateLimit.set(ip, record);
  }

  // Reset 1-minute window
  if (now - record.windowStart > 60000) {
    record.windowStart = now;
    record.count = 0;
  }

  record.count++;
  if (record.count > CONFIG.MAX_REQUESTS_PER_MINUTE) {
    return true;
  }

  // Strict API burst check
  if (isApi) {
    record.apiRecent = record.apiRecent.filter(t => now - t < 10000);
    if (record.apiRecent.length >= CONFIG.API_BURST_LIMIT_PER_10S) {
      return true;
    }
    record.apiRecent.push(now);
  }

  return false;
}

// Block obvious scanner bots and exploit tools
function isMaliciousUserAgent(ua) {
  if (!ua) return false;
  return /sqlmap|nikto|acunetix|dirbuster|nmap|zgrab|python-requests|curl\/|go-http-client|masscan/i.test(ua);
}

// Verify URL & Query for common exploit vectors (Path traversal, SQLi, XSS)
function hasExploitPayload(url) {
  const decoded = decodeURIComponent(url);
  return (
    decoded.includes('../') ||
    decoded.includes('..\\') ||
    /<script/i.test(decoded) ||
    /union\s+select/i.test(decoded) ||
    /exec\s*\(/i.test(decoded)
  );
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const clientIp = request.headers.get('CF-Connecting-IP') || '127.0.0.1';
    const userAgent = request.headers.get('User-Agent') || '';
    const isApi = url.pathname.startsWith('/api/');
    const isWs = url.pathname.startsWith('/ws/');

    // 1. Block Automated Vulnerability Scanners
    if (isMaliciousUserAgent(userAgent)) {
      return new Response('Access Forbidden: Scanner detected.', { status: 403 });
    }

    // 2. Exploit Payload Inspection
    if (hasExploitPayload(url.pathname + url.search)) {
      return new Response('Access Forbidden: Invalid input signature.', { status: 400 });
    }

    // 3. Sliding-window Rate Limiting
    if (isRateLimited(clientIp, isApi)) {
      return new Response(JSON.stringify({
        error: 'Too Many Requests',
        message: 'Rate limit exceeded. Please wait a moment.'
      }), {
        status: 429,
        headers: {
          'Content-Type': 'application/json',
          'Retry-After': '10'
        }
      });
    }

    // 4. WebSocket Upgrade Handling
    if (isWs && request.headers.get('Upgrade') === 'websocket') {
      // Forward WebSocket connection directly to origin tunnel
      return fetch(request);
    }

    // 5. Origin & Client Verification for API Endpoints
    // Ensures only connections originating from Aion Web client runtime are authorized
    if (isApi) {
      if (url.pathname.startsWith('/api/admin/')) {
        return new Response(JSON.stringify({
          error: 'Forbidden',
          message: 'Administrative endpoints are not accessible via Cloudflare Edge.'
        }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' }
        });
      }

      const origin = request.headers.get('Origin') || '';
      const referer = request.headers.get('Referer') || '';
      const clientToken = request.headers.get('X-Aion-Client-Token');

      const hasValidToken = clientToken === CONFIG.CLIENT_INTEGRITY_TOKEN;
      const hasValidOrigin = CONFIG.ALLOWED_ORIGINS.some(o => origin.startsWith(o) || referer.startsWith(o));

      if (!hasValidToken && !hasValidOrigin) {
        return new Response(JSON.stringify({
          error: 'Unauthorized Connection',
          message: 'Connections must originate from authentic Aion Web Client.'
        }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' }
        });
      }
    }

    // 6. Forward Request to Origin Server with Security Stamp
    const modifiedRequest = new Request(request, {
      headers: new Headers(request.headers)
    });
    modifiedRequest.headers.set('X-Forwarded-By', 'LostAcademy-Cloudflare-Worker');
    modifiedRequest.headers.set('X-Origin-Verification', 'LostAcademyGroup');

    const response = await fetch(modifiedRequest);

    // 7. Inject Hardened Security Headers on Response
    const secureResponse = new Response(response.body, response);
    secureResponse.headers.set('X-Content-Type-Options', 'nosniff');
    secureResponse.headers.set('X-Frame-Options', 'SAMEORIGIN');
    secureResponse.headers.set('X-XSS-Protection', '1; mode=block');
    secureResponse.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    secureResponse.headers.set('Permissions-Policy', 'accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()');

    return secureResponse;
  }
};
