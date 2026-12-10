// server/AionWsTcpProxy.js
// Transparent Binary WebSocket (/ws/aion) <-> TCP Packet Relay for AION WEB ENGINE
// Preserves exact browser-local CryEngine architecture: zero cloud-gaming, zero server-side rendering,
// zero plaintext sniffing. Relays 2-byte LE length-framed AION packets to allowlisted Login and Game endpoints only.

import crypto from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import { WebSocketServer } from 'ws';
import { resolveEndpointHost } from '../frontend/js/net/WebCompatibilityAdapter.js';

const DEFAULT_LOGIN_HOST = '127.0.0.1';
const DEFAULT_LOGIN_PORT = 2106;
const DEFAULT_GAME_HOST = '127.0.0.1';
const DEFAULT_GAME_PORT = 7777;
const DEFAULT_CHAT_HOST = '127.0.0.1';
const DEFAULT_CHAT_PORT = 10241;
const DEFAULT_BR_TELEMETRY_PORT = 2132;
const HWID_TELEMETRY_TOKEN = process.env.AION_HWID_TOKEN || 'LostAcademyGroup';
const MAX_PACKET_BYTES = 65535;
const MAX_RX_BUFFER_BYTES = 262144;
const TCP_CONNECT_TIMEOUT_MS = 5000;

function isLoopbackHost(host) {
  const h = String(host || '').trim().toLowerCase();
  return h === '127.0.0.1' || h === 'localhost' || h === '::1';
}

export class AionWsTcpProxy {
  constructor(options = {}) {
    this.wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PACKET_BYTES });
    this.connections = new Set();
    this.allowLoopbackTestPorts = options.allowLoopbackTestPorts !== undefined
      ? Boolean(options.allowLoopbackTestPorts)
      : (process.env.AION_ALLOW_LOOPBACK_TEST_PORTS === '1' || process.env.NODE_ENV === 'test');
    this.allowedHosts = new Set(['127.0.0.1', 'localhost', ...(options.allowedHosts || [])]);
    if (process.env.AION_LOGIN_HOST) this.allowedHosts.add(process.env.AION_LOGIN_HOST.trim());
    if (process.env.AION_GAME_HOST) this.allowedHosts.add(process.env.AION_GAME_HOST.trim());
    if (process.env.AION_CHAT_HOST) this.allowedHosts.add(process.env.AION_CHAT_HOST.trim());

    this.allowedPorts = new Set([
      2106,
      2132,
      7777,
      7778,
      7779,
      7780,
      10241,
      parseInt(process.env.AION_LOGIN_PORT || String(DEFAULT_LOGIN_PORT), 10) || DEFAULT_LOGIN_PORT,
      parseInt(process.env.AION_GAME_PORT || String(DEFAULT_GAME_PORT), 10) || DEFAULT_GAME_PORT,
      parseInt(process.env.AION_CHAT_PORT || String(DEFAULT_CHAT_PORT), 10) || DEFAULT_CHAT_PORT,
      ...(options.allowedPorts || [])
    ]);
    this.enableHwidTelemetry = options.enableHwidTelemetry !== undefined
      ? Boolean(options.enableHwidTelemetry)
      : process.env.AION_ENABLE_HWID_TELEMETRY === '1';
    this._hwidReportThrottle = new Map();

    this.stats = {
      activeConnections: 0,
      totalConnections: 0,
      bytesUp: 0,
      bytesDown: 0,
      packetsUp: 0,
      packetsDown: 0
    };

    this.wss.on('connection', (ws, req) => this._handleConnection(ws, req));
    this.wss.on('error', (err) => {
      console.warn('[AionWsTcpProxy] WebSocketServer error:', err?.message || err);
    });
  }

  allowEndpoint(host, port) {
    if (host) this.allowedHosts.add(String(host).trim());
    const p = parseInt(String(port || ''), 10);
    if (Number.isInteger(p) && p >= 1 && p <= 65535) {
      this.allowedPorts.add(p);
    }
  }

  resolveTarget(requestUrl) {
    const u = new URL(requestUrl || '/ws/aion', 'http://localhost');
    const target = (u.searchParams.get('target') || 'login').toLowerCase();
    const defaultHost = target === 'chat'
      ? (process.env.AION_CHAT_HOST || process.env.AION_SERVER_IP || DEFAULT_CHAT_HOST)
      : (target === 'game' || target === 'br'
        ? (process.env.AION_GAME_HOST || DEFAULT_GAME_HOST)
        : (process.env.AION_LOGIN_HOST || DEFAULT_LOGIN_HOST));
    const defaultPort = target === 'chat'
      ? (parseInt(process.env.AION_CHAT_PORT || String(DEFAULT_CHAT_PORT), 10) || DEFAULT_CHAT_PORT)
      : (target === 'br'
        ? (parseInt(process.env.AION_BR_TELEMETRY_PORT || String(DEFAULT_BR_TELEMETRY_PORT), 10) || DEFAULT_BR_TELEMETRY_PORT)
        : (target === 'game'
          ? (parseInt(process.env.AION_GAME_PORT || String(DEFAULT_GAME_PORT), 10) || DEFAULT_GAME_PORT)
          : (parseInt(process.env.AION_LOGIN_PORT || String(DEFAULT_LOGIN_PORT), 10) || DEFAULT_LOGIN_PORT)));

    const rawHost = (u.searchParams.get('host') || defaultHost).trim();
    const reqHost = resolveEndpointHost(rawHost, { configuredHost: defaultHost });
    const portStr = u.searchParams.get('port');
    const reqPort = portStr ? parseInt(portStr, 10) : defaultPort;

    if (!['login', 'game', 'chat', 'br'].includes(target)) {
      return { ok: false, code: 'INVALID_TARGET', reason: `Invalid target: ${target}` };
    }
    if (!Number.isInteger(reqPort) || reqPort < 1 || reqPort > 65535) {
      return { ok: false, code: 'INVALID_PORT', reason: 'Invalid TCP port' };
    }
    const hostOk = this.allowedHosts.has(reqHost) || (this.allowLoopbackTestPorts && isLoopbackHost(reqHost));
    const portOk = this.allowedPorts.has(reqPort) || (this.allowLoopbackTestPorts && isLoopbackHost(reqHost));
    if (!hostOk || !portOk) {
      return {
        ok: false,
        code: 'TARGET_NOT_ALLOWED',
        reason: `Relay target ${reqHost}:${reqPort} is not on the allowlist`
      };
    }

    return { ok: true, target, host: reqHost, port: reqPort };
  }

  _sendJson(ws, payload) {
    if (ws.readyState === 1) {
      try {
        ws.send(JSON.stringify(payload));
      } catch {}
    }
  }

  reportBrowserSessionTelemetry(host, loginPort, req = null) {
    if (!this.enableHwidTelemetry || !host || !Number.isInteger(loginPort)) return Promise.resolve(false);
    const telemetryPort = loginPort + 1;
    const clientIp = String(req?.headers?.['x-forwarded-for'] || req?.socket?.remoteAddress || 'web-local').split(',')[0].trim();
    const ua = String(req?.headers?.['user-agent'] || 'browser').slice(0, 128);
    const key = `${host}:${telemetryPort}:${clientIp}`;
    const now = Date.now();
    if (this._hwidReportThrottle.size >= 1024) {
      for (const [k, ts] of this._hwidReportThrottle.entries()) {
        if ((now - ts) >= 60000) this._hwidReportThrottle.delete(k);
      }
      while (this._hwidReportThrottle.size >= 1024) {
        const oldestKey = this._hwidReportThrottle.keys().next().value;
        if (oldestKey === undefined) break;
        this._hwidReportThrottle.delete(oldestKey);
      }
    }
    if ((now - (this._hwidReportThrottle.get(key) || 0)) < 5000) return Promise.resolve(false);
    this._hwidReportThrottle.set(key, now);

    const machineId = crypto.createHash('sha256').update(`AIONWEB|${clientIp}|${ua}`).digest('hex');
    const body = JSON.stringify({
      machine_id: machineId,
      mac: 'WEB-BROWSER',
      hdd_serial: 'WEB-SANDBOX',
      machine_guid: machineId.slice(0, 32),
      smbios_uuid: 'BROWSER-PORT',
      cpu_sig: 'WASM-WEBGPU',
      product_id: 'AION-WEB-PORT'
    });
    return new Promise((resolve) => {
      const postReq = http.request({
        host,
        port: telemetryPort,
        path: '/hwid/report',
        method: 'POST',
        timeout: 800,
        headers: {
          'X-Token': HWID_TELEMETRY_TOKEN,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body)
        }
      }, (res) => {
        res.resume();
        resolve(res.statusCode >= 200 && res.statusCode < 300);
      });
      postReq.on('error', () => resolve(false));
      postReq.on('timeout', () => { try { postReq.destroy(); } catch {} resolve(false); });
      postReq.end(body);
    });
  }

  _handleConnection(ws, req) {
    const resolved = this.resolveTarget(req.url);
    if (!resolved.ok) {
      this._sendJson(ws, { type: 'PROXY_ERROR', code: resolved.code, message: resolved.reason });
      ws.close(1008, resolved.code);
      return;
    }
    if (resolved.target === 'login') {
      this.reportBrowserSessionTelemetry(resolved.host, resolved.port, req).catch(() => {});
    }

    this.stats.activeConnections++;
    this.stats.totalConnections++;
    const conn = { ws, tcp: null, closed: false };
    this.connections.add(conn);

    let rxAcc = Buffer.alloc(0);
    let txWindowStart = Date.now();
    let txPacketBurst = 0;

    const cleanup = () => {
      if (conn.closed) return;
      conn.closed = true;
      this.stats.activeConnections = Math.max(0, this.stats.activeConnections - 1);
      this.connections.delete(conn);
      if (conn.tcp && !conn.tcp.destroyed) {
        conn.tcp.destroy();
      }
      if (ws.readyState === 0 || ws.readyState === 1) {
        try { ws.close(1000, 'TCP closed'); } catch {}
      }
    };

    const tcp = net.createConnection({ host: resolved.host, port: resolved.port });
    conn.tcp = tcp;
    tcp.setNoDelay(true);
    tcp.setTimeout(TCP_CONNECT_TIMEOUT_MS);

    tcp.once('connect', () => {
      tcp.setTimeout(0);
      this._sendJson(ws, {
        type: 'PROXY_CONNECTED',
        target: resolved.target,
        host: resolved.host,
        port: resolved.port
      });
    });

    tcp.on('timeout', () => {
      this._sendJson(ws, {
        type: 'PROXY_ERROR',
        code: 'TCP_TIMEOUT',
        target: resolved.target,
        message: `Timeout connecting to ${resolved.host}:${resolved.port}`
      });
      cleanup();
    });

    tcp.on('error', (err) => {
      this._sendJson(ws, {
        type: 'PROXY_ERROR',
        code: err?.code || 'TCP_ERROR',
        target: resolved.target,
        message: err?.message || 'TCP connection error'
      });
      cleanup();
    });

    // Frame AION's 2-byte LE packet stream into clean WebSocket binary messages with backpressure
    const WS_HIGH_WATER = 2 * 1024 * 1024;
    let tcpPausedForWs = false;
    const maybeResumeTcp = () => {
      if (tcpPausedForWs && !conn.closed && ws.bufferedAmount < (WS_HIGH_WATER >> 1)) {
        tcpPausedForWs = false;
        tcp.resume();
      }
    };
    const pendingTxQueue = [];
    let tcpBackpressured = false;
    const flushPendingTx = () => {
      if (conn.closed || !tcp.writable || tcp.connecting) return;
      while (pendingTxQueue.length > 0 && tcp.writable && !tcp.connecting && !conn.closed) {
        const nextBuf = pendingTxQueue.shift();
        this.stats.bytesUp += nextBuf.length;
        this.stats.packetsUp++;
        if (!tcp.write(nextBuf)) {
          tcpBackpressured = true;
          ws._socket?.pause?.();
          return;
        }
      }
      if (pendingTxQueue.length === 0 && !conn.closed && tcp.writable) {
        tcpBackpressured = false;
        ws._socket?.resume?.();
      }
    };
    tcp.on('connect', flushPendingTx);
    tcp.on('drain', flushPendingTx);

    tcp.on('data', (chunk) => {
      if (conn.closed) return;
      rxAcc = rxAcc.length === 0 ? Buffer.from(chunk) : Buffer.concat([rxAcc, chunk]);

      let offset = 0;
      while ((rxAcc.length - offset) >= 2) {
        const pktLen = rxAcc.readUInt16LE(offset);
        if (pktLen < 2 || pktLen > MAX_PACKET_BYTES) {
          this._sendJson(ws, { type: 'PROXY_ERROR', code: 'INVALID_FRAME_LEN', message: `Invalid packet length: ${pktLen}` });
          cleanup();
          return;
        }
        if ((rxAcc.length - offset) < pktLen) {
          break;
        }
        const frame = Buffer.from(rxAcc.subarray(offset, offset + pktLen));
        offset += pktLen;
        this.stats.bytesDown += frame.length;
        this.stats.packetsDown++;
        if (ws.readyState === 1) {
          ws.send(frame, { binary: true }, maybeResumeTcp);
          if (!tcpPausedForWs && ws.bufferedAmount > WS_HIGH_WATER) {
            tcpPausedForWs = true;
            tcp.pause();
          }
        }
      }
      if (offset > 0) {
        rxAcc = offset >= rxAcc.length ? Buffer.alloc(0) : Buffer.from(rxAcc.subarray(offset));
      }
      if (rxAcc.length > MAX_RX_BUFFER_BYTES) {
        this._sendJson(ws, { type: 'PROXY_ERROR', code: 'RX_OVERFLOW', message: 'TCP RX frame exceeded buffer limit' });
        cleanup();
        return;
      }
    });

    tcp.on('close', () => {
      this._sendJson(ws, { type: 'PROXY_CLOSED', target: resolved.target });
      cleanup();
    });

    ws.on('message', (data, isBinary) => {
      if (conn.closed) return;
      if (!isBinary) {
        // Optional lightweight JSON keepalive ping from browser
        try {
          const msg = JSON.parse(data.toString('utf8'));
          if (msg && msg.type === 'PROXY_PING') {
            this._sendJson(ws, { type: 'PROXY_PONG', ts: Date.now() });
          }
        } catch {}
        return;
      }

      const now = Date.now();
      if (now - txWindowStart >= 1000) {
        txWindowStart = now;
        txPacketBurst = 0;
      }
      txPacketBurst++;
      if (txPacketBurst > 240) {
        this._sendJson(ws, { type: 'PROXY_ERROR', code: 'RATE_LIMITED', message: 'Client TX packet rate limit exceeded' });
        cleanup();
        return;
      }

      const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
      if (buf.length < 2 || buf.length > MAX_PACKET_BYTES) {
        return;
      }
      if (tcp.connecting || tcpBackpressured || pendingTxQueue.length > 0) {
        if (pendingTxQueue.length >= 256) {
          this._sendJson(ws, { type: 'PROXY_ERROR', code: 'TX_OVERFLOW', message: 'Client TX queue exceeded limit' });
          cleanup();
          return;
        }
        pendingTxQueue.push(buf);
      } else if (tcp.writable) {
        this.stats.bytesUp += buf.length;
        this.stats.packetsUp++;
        if (!tcp.write(buf)) {
          tcpBackpressured = true;
          ws._socket?.pause?.();
        }
      }
    });

    ws.on('close', cleanup);
    ws.on('error', cleanup);
  }

  closeAll() {
    for (const conn of Array.from(this.connections)) {
      try { conn.tcp?.destroy(); } catch {}
      try { conn.ws?.close(1001, 'Proxy shutting down'); } catch {}
    }
    this.connections.clear();
  }
}
