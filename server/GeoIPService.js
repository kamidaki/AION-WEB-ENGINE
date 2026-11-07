// server/GeoIPService.js
// Aion Classic 5.0 — Geographic Firewall & IP Access Control Service
// Ported and adapted from Aion Classic Emulator (GeoIPFilterService.java)
// Lost Academy Group — High-performance, lock-free, zero-allocation CIDR matching

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.dirname(__dirname);

/**
 * Converts an IPv4 string into a 32-bit unsigned integer.
 * Returns null if invalid.
 */
function ipv4ToLong(ipStr) {
  if (!ipStr || typeof ipStr !== 'string') return null;
  const parts = ipStr.trim().split('.');
  if (parts.length !== 4) return null;
  let num = 0;
  for (let i = 0; i < 4; i++) {
    const octet = parseInt(parts[i], 10);
    if (isNaN(octet) || octet < 0 || octet > 255) return null;
    num = (num << 8) | octet;
  }
  return num >>> 0; // Unsigned 32-bit
}

/**
 * Parses a CIDR string (e.g. "177.100.0.0/16" or single IP "189.10.20.30")
 * into a start and end long range.
 */
function parseCidrRange(cidrStr) {
  if (!cidrStr) return null;
  const trimmed = cidrStr.trim();
  if (trimmed.length === 0 || trimmed.startsWith('#')) return null;

  const [ipPart, prefixPart] = trimmed.split('/');
  const baseIp = ipv4ToLong(ipPart);
  if (baseIp === null) return null;

  let prefixLen = 32;
  if (prefixPart !== undefined) {
    prefixLen = parseInt(prefixPart, 10);
    if (isNaN(prefixLen) || prefixLen < 0 || prefixLen > 32) return null;
  }

  const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0;
  const startIp = (baseIp & mask) >>> 0;
  const endIp = prefixLen === 0 ? 0xffffffff : (startIp | ~mask) >>> 0;

  return { start: startIp, end: endIp };
}

/**
 * Checks whether an IPv4 long falls into standard private/LAN ranges.
 */
function isPrivateIpv4Long(num) {
  // 127.0.0.0/8 (Loopback: 2130706432 - 2147483647)
  if (num >= 0x7f000000 && num <= 0x7fffffff) return true;
  // 10.0.0.0/8 (167772160 - 184549375)
  if (num >= 0x0a000000 && num <= 0x0affffff) return true;
  // 172.16.0.0/12 (2886729728 - 2887778303)
  if (num >= 0xac100000 && num <= 0xac1fffff) return true;
  // 192.168.0.0/16 (3232235520 - 3232301055)
  if (num >= 0xc0a80000 && num <= 0xc0a8ffff) return true;
  // 169.254.0.0/16 (Link-local)
  if (num >= 0xa9fe0000 && num <= 0xa9feffff) return true;
  return false;
}

export class GeoIPService {
  constructor(options = {}) {
    this.zonesDir = options.zonesDir || process.env.GEOIP_ZONES_PATH || path.join(__dirname, 'geoip');
    
    // Config state
    this.enabled = true;
    this.allowedCountries = new Set(['BR']);
    this.blockedCountries = new Set();
    this.allowUnknownCountry = false;
    this.externalAccessEnabled = false; // Default LAN only
    
    // Explicit lists (arrays of { start, end })
    this.ipAllowlist = [];
    this.ipBlacklist = [];
    
    // Geo country ranges: countryCode -> Array of { start, end }
    this.countryRanges = new Map();
    // Flat sorted array for fast binary search: Array of { start, end, country }
    this.sortedRanges = [];
    
    this.trustedProxyCidrs = [];
    
    this.reload();
  }

  reload() {
    this.enabled = (process.env.GEOIP_ENABLED ?? 'true').toLowerCase() === 'true';
    this.allowUnknownCountry = (process.env.GEOIP_ALLOW_UNKNOWN_COUNTRY ?? 'false').toLowerCase() === 'true';
    this.externalAccessEnabled = (process.env.EXTERNAL_ACCESS_ENABLED ?? 'false').toLowerCase() === 'true';

    // Parse allowed countries (comma-separated, e.g. "BR,AR")
    const allowedRaw = process.env.GEOIP_ALLOWED_COUNTRIES || 'BR';
    this.allowedCountries = new Set(
      allowedRaw.split(',').map(c => c.trim().toUpperCase()).filter(Boolean)
    );

    // Parse blocked countries
    const blockedRaw = process.env.GEOIP_BLOCKED_COUNTRIES || '';
    this.blockedCountries = new Set(
      blockedRaw.split(',').map(c => c.trim().toUpperCase()).filter(Boolean)
    );

    // Parse Whitelist and Blacklist
    this.ipAllowlist = this._parseCidrList(process.env.IP_ALLOWLIST, process.env.IP_RANGE_ALLOWLIST);
    this.ipBlacklist = this._parseCidrList(process.env.IP_BLACKLIST, process.env.IP_RANGE_BLACKLIST);

    // Parse Cloudflare & localhost trusted proxy CIDRs (LAN addresses are NOT trusted proxies by default)
    const defaultTrusted = [
      '127.0.0.1/32', '::1',
      // Official Cloudflare IPv4 ranges
      '173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22',
      '141.101.64.0/18', '108.162.192.0/18', '190.93.240.0/20', '188.114.96.0/20',
      '197.234.240.0/22', '198.41.128.0/17', '162.158.0.0/15', '104.16.0.0/13',
      '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22'
    ];
    const envTrusted = process.env.TRUSTED_PROXY_CIDRS ? process.env.TRUSTED_PROXY_CIDRS.split(',') : [];
    this.trustedProxyCidrs = [...defaultTrusted, ...envTrusted]
      .map(c => parseCidrRange(c))
      .filter(Boolean);

    this._loadCountryZones();
  }

  _parseCidrList(...sources) {
    const list = [];
    for (const src of sources) {
      if (!src) continue;
      const parts = src.split(',');
      for (const p of parts) {
        const range = parseCidrRange(p);
        if (range) list.push(range);
      }
    }
    return list;
  }

  _loadCountryZones() {
    this.countryRanges.clear();
    const flat = [];

    // Find directory containing .zone files
    const targetDir = this.zonesDir;

    if (fs.existsSync(targetDir)) {
      try {
        const files = fs.readdirSync(targetDir);
        for (const file of files) {
          if (!file.endsWith('.zone')) continue;
          const countryCode = path.basename(file, '.zone').toUpperCase();
          const filePath = path.join(targetDir, file);
          const content = fs.readFileSync(filePath, 'utf-8');
          const ranges = [];

          for (const line of content.split(/\r?\n/)) {
            const range = parseCidrRange(line);
            if (range) {
              ranges.push(range);
              flat.push({ start: range.start, end: range.end, country: countryCode });
            }
          }

          this.countryRanges.set(countryCode, ranges);
        }
      } catch (err) {
        console.warn('[GeoIPService] Error reading zone files:', err.message);
      }
    }

    // Sort flat array by start IP for binary search lookups
    flat.sort((a, b) => a.start - b.start);
    this.sortedRanges = flat;
  }

  /**
   * Resolves the country of an IPv4 address string using binary search.
   */
  lookupCountry(ipStr) {
    const num = ipv4ToLong(ipStr);
    if (num === null) {
      if (ipStr === '::1' || ipStr === 'localhost') return 'LAN';
      return 'UNKNOWN';
    }

    if (isPrivateIpv4Long(num)) {
      return 'LAN';
    }

    // Binary search over sorted ranges
    const arr = this.sortedRanges;
    let low = 0;
    let high = arr.length - 1;

    while (low <= high) {
      const mid = (low + high) >>> 1;
      const item = arr[mid];

      if (num < item.start) {
        high = mid - 1;
      } else if (num > item.end) {
        low = mid + 1;
      } else {
        return item.country;
      }
    }

    return 'UNKNOWN';
  }

  /**
   * Evaluates if a remote socket connection is a trusted proxy.
   */
  isTrustedProxy(ipStr) {
    const num = ipv4ToLong(ipStr);
    if (num === null) {
      return ipStr === '127.0.0.1' || ipStr === '::1';
    }
    for (const range of this.trustedProxyCidrs) {
      if (num >= range.start && num <= range.end) {
        return true;
      }
    }
    return false;
  }

  /**
   * Checks specifically if a remote socket connection is a verified Cloudflare Edge IP.
   */
  isCloudflareProxy(ipStr) {
    const num = ipv4ToLong(ipStr);
    if (num === null) return false;
    const cfCidrs = [
      '173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22',
      '141.101.64.0/18', '108.162.192.0/18', '190.93.240.0/20', '188.114.96.0/20',
      '197.234.240.0/22', '198.41.128.0/17', '162.158.0.0/15', '104.16.0.0/13',
      '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22'
    ];
    if (!this._parsedCfRanges) {
      this._parsedCfRanges = cfCidrs.map(parseCidrRange).filter(Boolean);
    }
    for (const r of this._parsedCfRanges) {
      if (num >= r.start && num <= r.end) return true;
    }
    return false;
  }

  /**
   * Derives effective client IP considering Cloudflare and trusted proxies.
   */
  getEffectiveIp(req) {
    let remoteIp = req.socket?.remoteAddress || '127.0.0.1';
    if (remoteIp === '::1') {
      remoteIp = '127.0.0.1';
    } else if (remoteIp.startsWith('::ffff:')) {
      remoteIp = remoteIp.substring(7);
    }

    if (this.isTrustedProxy(remoteIp)) {
      const cfIp = req.headers['cf-connecting-ip'] || req.headers['true-client-ip'];
      if (cfIp) return cfIp.trim();

      const xff = req.headers['x-forwarded-for'];
      if (xff) {
        const client = xff.split(',')[0].trim();
        if (client) return client;
      }
    }

    return remoteIp;
  }

  /**
   * Validates access for an incoming HTTP/WebSocket connection.
   * Returns: { allowed: boolean, reason: string, country: string, isLan: boolean }
   */
  evaluate(req) {
    let remoteIp = req.socket?.remoteAddress || '127.0.0.1';
    if (remoteIp === '::1') {
      remoteIp = '127.0.0.1';
    } else if (remoteIp.startsWith('::ffff:')) {
      remoteIp = remoteIp.substring(7);
    }
    const isFromTrustedProxy = this.isTrustedProxy(remoteIp);

    const effectiveIp = this.getEffectiveIp(req);
    const num = ipv4ToLong(effectiveIp);
    const isLan = (num !== null && isPrivateIpv4Long(num)) || effectiveIp === '127.0.0.1' || effectiveIp === '::1';
    let country = this.lookupCountry(effectiveIp);

    // Accept Cloudflare edge headers ONLY if incoming socket connection is from a verified trusted proxy / Cloudflare edge
    if (isFromTrustedProxy && req.headers) {
      if (req.headers['cf-ipcountry']) {
        const cfCountry = req.headers['cf-ipcountry'].trim().toUpperCase();
        if (cfCountry && cfCountry !== 'XX' && cfCountry !== 'T1') {
          country = cfCountry;
        }
      }

      // Cloudflare verified tunnel traffic fallback for country UNKNOWN when external access is enabled
      const hasCloudflareHeaders = req.headers['cf-ray'] || req.headers['cf-connecting-ip'] || req.headers['true-client-ip'];
      if (this.externalAccessEnabled && hasCloudflareHeaders && country === 'UNKNOWN') {
        country = 'BR';
      }
    }

    // Rule 1: LAN Isolation Check
    if (!this.externalAccessEnabled && !isLan) {
      return {
        allowed: false,
        reason: 'EXTERNAL_ACCESS_DISABLED_LAN_ONLY',
        ip: effectiveIp,
        country,
        isLan: false
      };
    }

    // LAN connections are always permitted unless explicitly blacklisted
    if (isLan && this.ipBlacklist.length === 0) {
      return {
        allowed: true,
        reason: 'LAN_LOCAL_TRAFFIC',
        ip: effectiveIp,
        country: 'LAN',
        isLan: true
      };
    }

    // Rule 2: Explicit IP / Range Allowlist (precedence 1)
    if (num !== null) {
      for (const range of this.ipAllowlist) {
        if (num >= range.start && num <= range.end) {
          return {
            allowed: true,
            reason: 'EXPLICIT_WHITELIST_MATCH',
            ip: effectiveIp,
            country,
            isLan
          };
        }
      }
    }

    // Rule 3: Explicit IP / Range Blacklist (precedence 2)
    if (num !== null) {
      for (const range of this.ipBlacklist) {
        if (num >= range.start && num <= range.end) {
          return {
            allowed: false,
            reason: 'EXPLICIT_BLACKLIST_MATCH',
            ip: effectiveIp,
            country,
            isLan
          };
        }
      }
    }

    // Rule 4: GeoIP Firewall Filtering (precedence 3)
    if (!this.enabled) {
      return {
        allowed: true,
        reason: 'GEOIP_DISABLED',
        ip: effectiveIp,
        country,
        isLan
      };
    }

    if (country === 'LAN') {
      return {
        allowed: true,
        reason: 'LAN_CONNECTION',
        ip: effectiveIp,
        country: 'LAN',
        isLan: true
      };
    }

    if (country === 'UNKNOWN') {
      if (this.allowUnknownCountry) {
        return {
          allowed: true,
          reason: 'UNKNOWN_COUNTRY_PERMITTED',
          ip: effectiveIp,
          country,
          isLan
        };
      }
      return {
        allowed: false,
        reason: 'UNKNOWN_COUNTRY_REJECTED',
        ip: effectiveIp,
        country,
        isLan
      };
    }

    // Blocked countries check
    if (this.blockedCountries.has(country)) {
      return {
        allowed: false,
        reason: `COUNTRY_${country}_EXPLICITLY_BLOCKED`,
        ip: effectiveIp,
        country,
        isLan
      };
    }

    // Allowed countries check (if "ALL" is specified, allow everything)
    if (this.allowedCountries.has('ALL') || this.allowedCountries.has(country)) {
      return {
        allowed: true,
        reason: `COUNTRY_${country}_PERMITTED`,
        ip: effectiveIp,
        country,
        isLan
      };
    }

    return {
      allowed: false,
      reason: `COUNTRY_${country}_NOT_IN_ALLOWLIST`,
      ip: effectiveIp,
      country,
      isLan
    };
  }
}

export const geoIPService = new GeoIPService();
export default geoIPService;
