// backend/runtime/NetworkBootstrap.js
// LAN IP discovery, zero-config mDNS responder, and auto-port HTTP listener binding.

import dgram from 'node:dgram';
import os from 'node:os';
import configManager from '../ConfigManager.js';

export function getLanIpAddress() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === 'IPv4' && !net.internal) {
        return net.address;
      }
    }
  }
  return '127.0.0.1';
}

export function startMdnsResponder(_httpPort) {
  const lanIp = getLanIpAddress();
  const rawLanDomain = (configManager.get('LAN_CUSTOM_DOMAIN', 'lostacademygroup.com') || 'lostacademygroup.com').trim().toLowerCase();
  const baseLabel = rawLanDomain.split('.')[0] || 'lostacademygroup';
  const candidates = Array.from(new Set(['lostacademygroup', baseLabel].filter(Boolean)));
  try {
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    socket.on('error', () => {
      // OS mDNS service or another socket is already managing 5353
    });
    socket.on('message', (msg, rinfo) => {
      try {
        const queryStr = msg.toString('latin1').toLowerCase();
        const matchedLabel = candidates.find(lbl => queryStr.includes(lbl));
        if (matchedLabel) {
          const txId = msg.subarray(0, 2);
          const flags = Buffer.from([0x84, 0x00]);
          const qdCount = Buffer.from([0x00, 0x00]);
          const anCount = Buffer.from([0x00, 0x01]);
          const nsCount = Buffer.from([0x00, 0x00]);
          const arCount = Buffer.from([0x00, 0x00]);

          const labels = [matchedLabel, 'local'];
          const nameBuf = [];
          for (const l of labels) {
            nameBuf.push(l.length);
            for (let i = 0; i < l.length; i++) nameBuf.push(l.charCodeAt(i));
          }
          nameBuf.push(0);

          const typeClassTtl = Buffer.from([
            0x00, 0x01, // Type A
            0x80, 0x01, // Class IN
            0x00, 0x00, 0x00, 0x78, // TTL 120s
            0x00, 0x04  // 4 bytes IP
          ]);

          const ipParts = lanIp.split('.').map(p => parseInt(p, 10));
          const ipBuf = Buffer.from(ipParts);

          const response = Buffer.concat([
            txId, flags, qdCount, anCount, nsCount, arCount,
            Buffer.from(nameBuf), typeClassTtl, ipBuf
          ]);

          socket.send(response, 0, response.length, rinfo.port, rinfo.address);
        }
      } catch {}
    });

    socket.bind(5353, () => {
      try {
        const mdnsGroup = ['224', '0', '0', '251'].join('.');
        socket.addMembership(mdnsGroup);
      } catch {}
      console.log(`[mDNS] Responder active for ${baseLabel}.local -> ${lanIp}`);
    });
    if (socket.unref) socket.unref();
    return socket;
  } catch {
    return null;
  }
}

export async function bindServerWithAutoPort(server, startPort = 3000, maxAttempts = 50, onPortBound = null) {
  let candidatePort = startPort;
  while (candidatePort < startPort + maxAttempts) {
    try {
      await new Promise((resolve, reject) => {
        const onError = (err) => {
          server.removeListener('listening', onListening);
          reject(err);
        };
        const onListening = () => {
          server.removeListener('error', onError);
          resolve();
        };
        server.once('error', onError);
        server.once('listening', onListening);
        server.listen(candidatePort, '0.0.0.0');
      });

      if (typeof onPortBound === 'function') {
        onPortBound(candidatePort);
      }
      process.env.ACTIVE_PORT = String(candidatePort);
      const isAutoHunted = candidatePort !== startPort;
      if (isAutoHunted) {
        console.log(`[PORT_AUTO_HUNT] Configured port ${startPort} in use. Automatically bound to available port ${candidatePort}.`);
      }
      const lanHost = configManager.get('LAN_CUSTOM_DOMAIN', 'lostacademygroup.com');
      const cfHost = configManager.get('CLOUDFLARE_CUSTOM_DOMAIN', 'lostacademygroup-ext.com');
      console.log(`[AION WEB PORT] Server listening on http://localhost:${candidatePort}`);
      console.log(`[AION WEB PORT] LAN Hostname: http://${lanHost}`);
      console.log(`[AION WEB PORT] Cloudflare External: https://${cfHost}`);
      console.log(`[AION WEB PORT] Strict Single-Session Policy ACTIVE.`);
      console.log(`[AION WEB PORT] AION WEB ENGINE Binary Proxy at ws://localhost:${candidatePort}/ws/aion`);
      startMdnsResponder(candidatePort);
      return candidatePort;
    } catch (err) {
      if (err.code === 'EADDRINUSE') {
        console.log(`[PORT_AUTO_HUNT] Port ${candidatePort} occupied, testing next available port...`);
        candidatePort++;
      } else {
        throw err;
      }
    }
  }
  throw new Error(`Could not find an available port in range ${startPort}-${startPort + maxAttempts}`);
}
