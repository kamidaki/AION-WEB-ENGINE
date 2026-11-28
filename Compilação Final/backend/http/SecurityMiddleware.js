// backend/http/SecurityMiddleware.js
// Request security gate: Host Header validation, GeoIP/IP firewall, sliding-window rate limits, CORS & Admin auth.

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
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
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
    res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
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
        'Retry-After': '60'
      });
      res.end(JSON.stringify({ ok: false, error: 'Too Many Requests (Rate limit exceeded)' }));
      return { handled: true };
    }
  }

  // 4. CORS preflight
  if (req.method === 'OPTIONS') {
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
  const hasAdminSecretToken = adminSecretToken ? (
    req.headers['authorization'] === `Bearer ${adminSecretToken}` ||
    req.headers['x-aion-admin-token'] === adminSecretToken
  ) : false;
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
  res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ ok: false, error: message }));
}
