// backend/http/SecurityMiddleware.js
// Request security gate: Host Header validation, GeoIP/IP firewall, sliding-window rate limits, CORS & Admin auth.

import crypto from 'node:crypto';

const INSECURE_PLACEHOLDER_SECRETS = new Set([
  'generate_secure_random_secret_hex_here',
  'generate_secure_jwt_secret_token_here',
  'generate_secure_token_here',
  'aion_lost_academy_admin_secret_9988',
  'aion_classic_jwt_secret_token_99882233',
  'changeme',
  'change_me',
  'default',
  'secret',
  'admin'
]);

function isSensitivePrivilegedPath(pathname) {
  return pathname.startsWith('/api/admin/')
    || pathname.startsWith('/api/setup/')
    || pathname.startsWith('/api/update/');
}

function isUsableAdminSecret(secret) {
  const trimmed = String(secret || '').trim();
  if (trimmed.length < 16) return false;
  if (INSECURE_PLACEHOLDER_SECRETS.has(trimmed.toLowerCase())) return false;
  return true;
}

function safeTimingEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf-8');
  const bufB = Buffer.from(b, 'utf-8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isSameOriginOrLocalOrigin(req) {
  const origin = req.headers['origin'];
  if (!origin) return true;
  try {
    const originUrl = new URL(origin);
    const reqHost = String(req.headers['host'] || '').toLowerCase();
    if (reqHost && originUrl.host.toLowerCase() === reqHost) return true;
    const h = originUrl.hostname.toLowerCase();
    return h === '127.0.0.1' || h === 'localhost' || h === '::1';
  } catch {
    return false;
  }
}

export function applyRequestSecurity(req, res, parsedUrl, {
  geoIPService,
  securityShield,
  sessionManager,
  configManager,
  logger
}) {
  const pathname = parsedUrl.pathname;
  const effectiveIp = geoIPService.getEffectiveIp(req);

  // 1. Host Header / DNS Rebinding Validation (Requirement 5.5)
  if (!securityShield.validateHostHeader(req)) {
    res.writeHead(400, {
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Content-Type-Options': 'nosniff'
    });
    res.end('Bad Request: Invalid Host header');
    return { handled: true };
  }

  // 2. GeoIP & IP Access Control Evaluation (Requirement 4)
  const geoResult = geoIPService.evaluate(req);
  if (!geoResult.allowed) {
    logger.logEvent('SECURITY_BLOCKED', {
      ip: effectiveIp,
      country: geoResult.country,
      reason: geoResult.reason,
      path: pathname
    });
    res.writeHead(403, {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff'
    });
    res.end(JSON.stringify({
      ok: false,
      error: 'Access Denied: Geographic or IP firewall policy violation.',
      reason: geoResult.reason
    }));
    return { handled: true };
  }

  // 3. Sliding Window Rate Limiting (Requirement 5.1 & Dedicated Streaming Pipeline)
  if (pathname.startsWith('/api/')) {
    const hasActiveSession = !!(
      req.headers['x-aion-client-token'] ||
      req.headers['x-aion-session-id'] ||
      parsedUrl.searchParams.get('sessionId') ||
      sessionManager.activeSessions.size > 0
    );
    const rateCheck = securityShield.evaluateRateLimit(effectiveIp, pathname, { hasActiveSession });
    if (!rateCheck.allowed) {
      if (rateCheck.newlyBlocked) {
        logger.logEvent('SECURITY_BLOCKED', {
          ip: effectiveIp,
          reason: rateCheck.reason || 'RATE_LIMIT_EXCEEDED',
          path: pathname
        });
      }
      res.writeHead(429, {
        'Content-Type': 'application/json; charset=utf-8',
        'Retry-After': '60',
        'X-Content-Type-Options': 'nosniff'
      });
      res.end(JSON.stringify({ ok: false, error: 'Too Many Requests (Rate limit exceeded)' }));
      return { handled: true };
    }
  }

  const isPrivilegedRoute = isSensitivePrivilegedPath(pathname);

  // 4. Cross-Origin Guard & CORS Preflight
  // Privileged admin/setup/update endpoints NEVER allow arbitrary cross-origin websites to invoke them (prevents localhost CSRF takeover)
  if (isPrivilegedRoute && !isSameOriginOrLocalOrigin(req)) {
    rejectUnauthorizedAdmin(res, 'Forbidden: Cross-origin access to privileged endpoints is prohibited.');
    return { handled: true };
  }

  if (req.method === 'OPTIONS') {
    if (isPrivilegedRoute) {
      res.writeHead(204, {
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Aion-Admin-Token',
        'Vary': 'Origin'
      });
      res.end();
      return { handled: true };
    }
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Aion-Client-Token, X-Aion-Device-Id'
    });
    res.end();
    return { handled: true };
  }

  const isLocalAdmin = geoResult.isLan || effectiveIp === '127.0.0.1' || effectiveIp === '::1';
  const adminSecretToken = process.env.AION_ADMIN_SECRET
    || configManager.get('AION_ADMIN_SECRET', '')
    || configManager.get('ADMIN_TOKEN', '')
    || '';
  let hasAdminSecretToken = false;
  if (isUsableAdminSecret(adminSecretToken)) {
    const authHeader = String(req.headers['authorization'] || '');
    const bearerCandidate = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
    const tokenHeader = String(req.headers['x-aion-admin-token'] || '');
    hasAdminSecretToken =
      (bearerCandidate.length > 0 && safeTimingEqual(bearerCandidate, adminSecretToken)) ||
      (tokenHeader.length > 0 && safeTimingEqual(tokenHeader, adminSecretToken));
  }
  const isAuthorizedAdmin = isLocalAdmin || hasAdminSecretToken;

  return {
    handled: false,
    effectiveIp,
    geoResult,
    isLocalAdmin,
    isAuthorizedAdmin
  };
}

export function rejectUnauthorizedAdmin(res, message = 'Acesso restrito à administração autorizada.') {
  res.writeHead(403, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(JSON.stringify({ ok: false, error: message }));
}
