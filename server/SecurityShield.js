// server/SecurityShield.js
// Aion Classic 5.0 — Multi-Layer Defense, Rate Limiter & Anti-Flood Shield
// Lost Academy Group — Enterprise Security Architecture

export class SecurityShield {
  constructor(options = {}) {
    this.reload();
    
    // IP tracking maps
    this.requestCounts = new Map(); // ip -> array of timestamps
    this.blockedIps = new Map();    // ip -> unblockTimestamp
    this.wsMessageCounts = new Map(); // socketId -> { count, resetTime }
    this.activeConnections = new Map(); // ip -> active sockets count
    this.lastBlockAlert = new Map(); // ip -> last alert timestamp (flood prevention)
    this.streamingBuckets = new Map(); // ip -> { windowStart, count } for streaming pipeline

    // Demand-driven cleanup interval (0% CPU idle: only runs when tracked records exist)
    this.cleanupInterval = null;
  }

  _ensureCleanup() {
    const hasItems = this.blockedIps.size > 0 || this.requestCounts.size > 0 || this.lastBlockAlert.size > 0 || this.streamingBuckets.size > 0;
    if (hasItems && !this.cleanupInterval) {
      this.cleanupInterval = setInterval(() => this._cleanup(), 60000);
      if (this.cleanupInterval.unref) {
        this.cleanupInterval.unref();
      }
    } else if (!hasItems && this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
  }

  dispose() {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
    this.lastBlockAlert.clear();
    this.streamingBuckets.clear();
  }

  reload() {
    this.securityEnabled = (process.env.SECURITY_ENABLED ?? 'true').toLowerCase() === 'true';
    this.rateLimitEnabled = (process.env.RATE_LIMIT_ENABLED ?? 'true').toLowerCase() === 'true';
    this.bruteForceEnabled = (process.env.BRUTE_FORCE_ENABLED ?? 'true').toLowerCase() === 'true';
    this.floodProtectionEnabled = (process.env.FLOOD_PROTECTION_ENABLED ?? 'true').toLowerCase() === 'true';

    this.maxRequestsPerMinute = parseInt(process.env.MAX_REQUESTS_PER_MINUTE || '240', 10);
    this.blockDurationMs = parseInt(process.env.BLOCK_DURATION || '300', 10) * 1000;
    this.wsRateLimit = parseInt(process.env.WEBSOCKET_RATE_LIMIT || '60', 10); // max msgs/sec
    this.maxConnectionsPerIp = parseInt(process.env.MAX_CONNECTIONS_PER_IP || '20', 10);
    this.maxRequestBodySize = parseInt(process.env.MAX_REQUEST_BODY_SIZE || '1048576', 10); // 1 MB
    this.requestTimeoutMs = parseInt(process.env.REQUEST_TIMEOUT || '15000', 10);
    this.connectionTimeoutMs = parseInt(process.env.CONNECTION_TIMEOUT || '30000', 10);
    this.adminAccessLanOnly = (process.env.ADMIN_ACCESS_LAN_ONLY ?? 'true').toLowerCase() === 'true';
  }

  _cleanup() {
    const now = Date.now();
    for (const [ip, unblockTime] of this.blockedIps.entries()) {
      if (now >= unblockTime) {
        this.blockedIps.delete(ip);
      }
    }
    for (const [ip, timestamps] of this.requestCounts.entries()) {
      const filtered = timestamps.filter(t => t > now - 60000);
      if (filtered.length === 0) {
        this.requestCounts.delete(ip);
      } else {
        this.requestCounts.set(ip, filtered);
      }
    }
    for (const [ip, lastAlert] of this.lastBlockAlert.entries()) {
      if (now - lastAlert > 120000) {
        this.lastBlockAlert.delete(ip);
      }
    }
    for (const [ip, bucket] of this.streamingBuckets.entries()) {
      if (now - bucket.windowStart > 5000) {
        this.streamingBuckets.delete(ip);
      }
    }
    this._ensureCleanup();
  }

  _ipv4ToLong(ipStr) {
    if (!ipStr || typeof ipStr !== 'string') return null;
    const clean = ipStr.trim().startsWith('::ffff:') ? ipStr.trim().slice(7) : ipStr.trim();
    const parts = clean.split('.');
    if (parts.length !== 4) return null;
    let num = 0;
    for (let i = 0; i < 4; i++) {
      const octet = parseInt(parts[i], 10);
      if (isNaN(octet) || octet < 0 || octet > 255) return null;
      num = (num << 8) | octet;
    }
    return num >>> 0;
  }

  isLoopbackOrLan(ip) {
    if (!ip || typeof ip !== 'string') return false;
    let cleanIp = ip.trim();
    if (cleanIp.startsWith('::ffff:')) {
      cleanIp = cleanIp.slice(7);
    }
    if (cleanIp === '127.0.0.1' || cleanIp === '::1' || cleanIp === 'localhost') {
      return true;
    }
    const num = this._ipv4ToLong(cleanIp);
    if (num !== null) {
      if (num >= 0x7f000000 && num <= 0x7fffffff) return true; // 127.0.0.0/8
      if (num >= 0x0a000000 && num <= 0x0affffff) return true; // 10.0.0.0/8
      if (num >= 0xac100000 && num <= 0xac1fffff) return true; // 172.16.0.0/12
      if (num >= 0xc0a80000 && num <= 0xc0a8ffff) return true; // 192.168.0.0/16
      if (num >= 0xa9fe0000 && num <= 0xa9feffff) return true; // 169.254.0.0/16
    }
    return false;
  }

  isTrustedProxy(ipStr) {
    if (!ipStr) return false;
    let cleanIp = ipStr.trim();
    if (cleanIp.startsWith('::ffff:')) cleanIp = cleanIp.slice(7);
    if (cleanIp === '127.0.0.1' || cleanIp === '::1' || cleanIp === 'localhost') {
      return true;
    }

    // Official Cloudflare IPv4 ranges
    const cfRanges = [
      [0xada53000, 0xada53fff], // 173.245.48.0/20
      [0x6715f400, 0x6715f7ff], // 103.21.244.0/22
      [0x6716c800, 0x6716cbff], // 103.22.200.0/22
      [0x671f0400, 0x671f07ff], // 103.31.4.0/22
      [0x8d654000, 0x8d657fff], // 141.101.64.0/18
      [0x6ca2c000, 0x6ca2ffff], // 108.162.192.0/18
      [0xbe5df000, 0xbe5dffff], // 190.93.240.0/20
      [0xbc726000, 0xbc726fff], // 188.114.96.0/20
      [0xc5eaf000, 0xc5eaffff], // 197.234.240.0/22
      [0xc6298000, 0xc629ffff], // 198.41.128.0/17
      [0xa29e0000, 0xa29fffff], // 162.158.0.0/15
      [0x68100000, 0x6817ffff], // 104.16.0.0/13
      [0x68180000, 0x681bffff], // 104.24.0.0/14
      [0xac400000, 0xac47ffff], // 172.64.0.0/13
      [0x83004800, 0x83004bff]  // 131.0.72.0/22
    ];

    const num = this._ipv4ToLong(cleanIp);
    if (num !== null) {
      for (const [start, end] of cfRanges) {
        if (num >= start && num <= end) return true;
      }
    }
    return false;
  }

  isStreamingOrExemptRoute(pathname) {
    if (!pathname || typeof pathname !== 'string') return false;
    return (
      pathname === '/api/game/frame' ||
      pathname === '/api/game/input' ||
      pathname === '/api/admin/metrics' ||
      pathname === '/api/health' ||
      pathname.startsWith('/ws/')
    );
  }

  /**
   * Checks if an IP is currently blocked by temporary ban.
   */
  isIpBlocked(ip) {
    const unblockTime = this.blockedIps.get(ip);
    if (!unblockTime) return false;
    if (Date.now() < unblockTime) {
      return true;
    }
    this.blockedIps.delete(ip);
    return false;
  }

  /**
   * Evaluates HTTP request rate with dedicated streaming policies and alert deduplication.
   * Returns: { allowed: boolean, newlyBlocked: boolean, reason?: string }
   */
  evaluateRateLimit(ip, pathname = '', options = {}) {
    if (!this.securityEnabled || !this.rateLimitEnabled) {
      return { allowed: true, newlyBlocked: false };
    }

    const isLoopback = this.isLoopbackOrLan(ip);
    const isExempt = this.isStreamingOrExemptRoute(pathname);

    // Mandate: Loopback / LAN requests, real-time streaming, and internal metrics NEVER get blocked
    if (isLoopback) {
      if (isExempt || pathname.startsWith('/api/admin/')) {
        return { allowed: true, newlyBlocked: false };
      }
    }

    // Dedicated high-rate bucket for real-time streaming routes (/api/game/frame, /api/game/input)
    if (pathname === '/api/game/frame' || pathname === '/api/game/input') {
      return this._checkStreamingRateLimit(ip, options);
    }

    // Check if IP is currently under an active block
    if (this.isIpBlocked(ip)) {
      const now = Date.now();
      const lastLogged = this.lastBlockAlert.get(ip) || 0;
      const shouldLog = (now - lastLogged) >= 60000;
      if (shouldLog) {
        this.lastBlockAlert.set(ip, now);
      }
      return { allowed: false, newlyBlocked: shouldLog, reason: 'RATE_LIMIT_EXCEEDED' };
    }

    const now = Date.now();
    let timestamps = this.requestCounts.get(ip);
    if (!timestamps) {
      timestamps = [];
      this.requestCounts.set(ip, timestamps);
    }

    // Sliding window of 60 seconds
    while (timestamps.length > 0 && timestamps[0] <= now - 60000) {
      timestamps.shift();
    }

    if (timestamps.length >= this.maxRequestsPerMinute) {
      // Exceeded limit: apply temporary progressive block
      this.blockedIps.set(ip, now + this.blockDurationMs);
      this.lastBlockAlert.set(ip, now);
      this._ensureCleanup();
      return { allowed: false, newlyBlocked: true, reason: 'RATE_LIMIT_EXCEEDED' };
    }

    timestamps.push(now);
    this._ensureCleanup();
    return { allowed: true, newlyBlocked: false };
  }

  _checkStreamingRateLimit(ip, options = {}) {
    // Loopback or trusted LAN streaming runs without restriction
    if (this.isLoopbackOrLan(ip)) {
      return { allowed: true, newlyBlocked: false };
    }

    const now = Date.now();
    let tracker = this.streamingBuckets.get(ip);
    if (!tracker || now - tracker.windowStart >= 1000) {
      tracker = { windowStart: now, count: 0 };
      this.streamingBuckets.set(ip, tracker);
    }

    tracker.count++;

    // Authenticated active session allows up to 120 FPS frame/input streaming
    const maxFps = options.hasActiveSession ? 120 : 30;
    if (tracker.count > maxFps) {
      const lastLogged = this.lastBlockAlert.get(ip) || 0;
      const shouldLog = (now - lastLogged) >= 60000;
      if (shouldLog) {
        this.lastBlockAlert.set(ip, now);
      }
      return { allowed: false, newlyBlocked: shouldLog, reason: 'STREAMING_RATE_LIMIT_EXCEEDED' };
    }

    return { allowed: true, newlyBlocked: false };
  }

  /**
   * Evaluates HTTP request rate and applies progressive backoff ban if violated.
   * Returns boolean for direct backward compatibility.
   */
  checkRateLimit(ip, pathname = '', options = {}) {
    return this.evaluateRateLimit(ip, pathname, options).allowed;
  }

  /**
   * Tracks TCP connections per IP to mitigate socket exhaustion.
   */
  trackConnectionOpen(ip) {
    if (!this.securityEnabled || !this.floodProtectionEnabled) return true;
    const current = this.activeConnections.get(ip) || 0;
    if (current >= this.maxConnectionsPerIp) {
      return false;
    }
    this.activeConnections.set(ip, current + 1);
    return true;
  }

  trackConnectionClose(ip) {
    const current = this.activeConnections.get(ip) || 0;
    if (current <= 1) {
      this.activeConnections.delete(ip);
    } else {
      this.activeConnections.set(ip, current - 1);
    }
  }

  /**
   * Validates WebSocket incoming message rate (msgs per second per socket).
   */
  checkWebSocketRate(socketId) {
    if (!this.securityEnabled || !this.floodProtectionEnabled) return true;
    const now = Date.now();
    let tracker = this.wsMessageCounts.get(socketId);
    if (!tracker || now >= tracker.resetTime) {
      tracker = { count: 1, resetTime: now + 1000 };
      this.wsMessageCounts.set(socketId, tracker);
      return true;
    }

    tracker.count++;
    if (tracker.count > this.wsRateLimit) {
      return false;
    }
    return true;
  }

  removeWebSocket(socketId) {
    this.wsMessageCounts.delete(socketId);
  }

  /**
   * Validates DNS rebinding, Host header, and unauthorized origin.
   */
  validateHostHeader(req) {
    if (!this.securityEnabled) return true;
    const host = req.headers['host'];
    if (!host) return false;

    // Remove port if present
    const hostname = host.split(':')[0].toLowerCase();
    
    const lanCustom = (process.env.LAN_CUSTOM_DOMAIN || '').trim().toLowerCase();
    const cfCustom = (process.env.CLOUDFLARE_CUSTOM_DOMAIN || '').trim().toLowerCase();

    // Allowed patterns: localhost, 127.0.0.1, configured custom domains, local LAN, or trycloudflare quick tunnels
    if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1' ||
        hostname === 'lostacademygroup' || hostname === 'lostacademygroup.local' ||
        hostname === 'lostacademygroup.com' || hostname === 'lostacademygroup-ext' ||
        hostname === 'lostacademygroup-ext.com' ||
        hostname.endsWith('.lostacademygroup.com') || hostname.endsWith('.lostacademygroup-ext.com') ||
        (lanCustom && (hostname === lanCustom || hostname.endsWith(`.${lanCustom}`) || hostname === `${lanCustom}.local`)) ||
        (cfCustom && (hostname === cfCustom || hostname.endsWith(`.${cfCustom}`))) ||
        hostname.endsWith('.trycloudflare.com')) {
      return true;
    }
    if (hostname.startsWith('192.168.') || hostname.startsWith('10.') || hostname.startsWith('172.')) {
      return true;
    }
    if (process.env.ALLOWED_HOSTS) {
      const allowed = process.env.ALLOWED_HOSTS.split(',').map(h => h.trim().toLowerCase()).filter(Boolean);
      if (allowed.includes(hostname)) return true;
    }

    // Only accept Cloudflare or proxy headers if the request comes from a verified trusted proxy
    const remoteIp = req.socket?.remoteAddress || '127.0.0.1';
    if (this.isTrustedProxy(remoteIp)) {
      if (req.headers['cf-ray'] || req.headers['cf-connecting-ip'] || req.headers['x-forwarded-host']) {
        return true;
      }
    }

    return false;
  }
}

export const securityShield = new SecurityShield();
export default securityShield;
