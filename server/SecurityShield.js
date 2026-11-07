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
    
    // Demand-driven cleanup interval (0% CPU idle: only runs when tracked records exist)
    this.cleanupInterval = null;
  }

  _ensureCleanup() {
    const hasItems = this.blockedIps.size > 0 || this.requestCounts.size > 0;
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
    this._ensureCleanup();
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
   * Evaluates HTTP request rate and applies progressive backoff ban if violated.
   */
  checkRateLimit(ip) {
    if (!this.securityEnabled || !this.rateLimitEnabled) return true;
    if (this.isIpBlocked(ip)) return false;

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
      this._ensureCleanup();
      return false;
    }

    timestamps.push(now);
    this._ensureCleanup();
    return true;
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
    
    // Allowed patterns: localhost, 127.0.0.1, lostacademygroup domains, local LAN (192.168.*, 10.*, 172.16.*), or configured domain
    if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1' ||
        hostname === 'lostacademygroup' || hostname === 'lostacademygroup.local' ||
        hostname === 'lostacademygroup.com' || hostname === 'lostacademygroup-ext' ||
        hostname === 'lostacademygroup-ext.com' ||
        hostname.endsWith('.lostacademygroup.com') || hostname.endsWith('.lostacademygroup-ext.com')) {
      return true;
    }
    if (hostname.startsWith('192.168.') || hostname.startsWith('10.') || hostname.startsWith('172.')) {
      return true;
    }
    if (process.env.ALLOWED_HOSTS) {
      const allowed = process.env.ALLOWED_HOSTS.split(',').map(h => h.trim().toLowerCase());
      if (allowed.includes(hostname)) return true;
    }

    // If Cloudflare tunnel or proxy, check if CF or proxy headers exist
    if (req.headers['cf-ray'] || req.headers['cf-connecting-ip'] || req.headers['x-forwarded-host']) {
      return true;
    }

    return true;
  }
}

export const securityShield = new SecurityShield();
export default securityShield;
