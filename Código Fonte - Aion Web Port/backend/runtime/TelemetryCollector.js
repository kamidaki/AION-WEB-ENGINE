// backend/runtime/TelemetryCollector.js
// Real-time Node.js process CPU and live HTTP/WebSocket socket RX/TX throughput telemetry.

let lastCpuUsage = process.cpuUsage();
let lastCpuTime = process.hrtime();

export function getProcessCpuPercent() {
  const currentUsage = process.cpuUsage(lastCpuUsage);
  const currentTime = process.hrtime(lastCpuTime);
  lastCpuUsage = process.cpuUsage();
  lastCpuTime = process.hrtime();

  const elapsedMicros = currentTime[0] * 1e6 + currentTime[1] / 1e3;
  if (elapsedMicros <= 0) return 0.0;
  const cpuPercent = ((currentUsage.user + currentUsage.system) / elapsedMicros) * 100;
  return Math.min(100.0, Math.max(0.0, parseFloat(cpuPercent.toFixed(2))));
}

let netRxBytesTotal = 0;
let netTxBytesTotal = 0;
let netLastSampleTime = Date.now();
let netLastSampleRxTotal = 0;
let netLastSampleTxTotal = 0;
let netRxKbps = 0;
let netTxKbps = 0;
const activeNetSockets = new Set();

function collectLiveSocketBytes() {
  for (const sock of activeNetSockets) {
    const curRx = Number(sock.bytesRead || 0);
    const curTx = Number(sock.bytesWritten || 0);
    const prevRx = sock._aionPrevRx || 0;
    const prevTx = sock._aionPrevTx || 0;
    if (curRx > prevRx) netRxBytesTotal += (curRx - prevRx);
    if (curTx > prevTx) netTxBytesTotal += (curTx - prevTx);
    sock._aionPrevRx = curRx;
    sock._aionPrevTx = curTx;
  }
}

export function getNetworkTelemetry() {
  collectLiveSocketBytes();
  const now = Date.now();
  const elapsedSec = (now - netLastSampleTime) / 1000;
  if (elapsedSec >= 0.5) {
    const dRx = Math.max(0, netRxBytesTotal - netLastSampleRxTotal);
    const dTx = Math.max(0, netTxBytesTotal - netLastSampleTxTotal);
    netRxKbps = Number(((dRx / 1024) / elapsedSec).toFixed(2));
    netTxKbps = Number(((dTx / 1024) / elapsedSec).toFixed(2));
    netLastSampleTime = now;
    netLastSampleRxTotal = netRxBytesTotal;
    netLastSampleTxTotal = netTxBytesTotal;
  } else {
    const dRx = Math.max(0, netRxBytesTotal - netLastSampleRxTotal);
    const dTx = Math.max(0, netTxBytesTotal - netLastSampleTxTotal);
    const minWindow = Math.max(elapsedSec, 0.25);
    if (netRxKbps === 0 && dRx > 0) netRxKbps = Number(((dRx / 1024) / minWindow).toFixed(2));
    if (netTxKbps === 0 && dTx > 0) netTxKbps = Number(((dTx / 1024) / minWindow).toFixed(2));
  }
  const netTotalKbps = Number((netRxKbps + netTxKbps).toFixed(2));
  return {
    networkRxKbps: netRxKbps,
    networkTxKbps: netTxKbps,
    networkTotalKbps: netTotalKbps,
    networkRxBytesTotal: netRxBytesTotal,
    networkTxBytesTotal: netTxBytesTotal
  };
}

export function attachSocketTelemetry(server, securityShield) {
  server.on('connection', (socket) => {
    activeNetSockets.add(socket);
    socket._aionPrevRx = Number(socket.bytesRead || 0);
    socket._aionPrevTx = Number(socket.bytesWritten || 0);

    let remoteIp = socket.remoteAddress || '127.0.0.1';
    if (remoteIp.startsWith('::ffff:')) remoteIp = remoteIp.substring(7);
    if (remoteIp === '::1') remoteIp = '127.0.0.1';

    let trackedShield = false;
    if (!securityShield.isLoopbackOrLan(remoteIp)) {
      if (!securityShield.trackConnectionOpen(remoteIp)) {
        activeNetSockets.delete(socket);
        socket.destroy();
        return;
      }
      trackedShield = true;
    }

    socket.on('close', () => {
      const curRx = Number(socket.bytesRead || 0);
      const curTx = Number(socket.bytesWritten || 0);
      if (curRx > socket._aionPrevRx) netRxBytesTotal += (curRx - socket._aionPrevRx);
      if (curTx > socket._aionPrevTx) netTxBytesTotal += (curTx - socket._aionPrevTx);
      socket._aionPrevRx = curRx;
      socket._aionPrevTx = curTx;
      activeNetSockets.delete(socket);
      if (trackedShield) {
        securityShield.trackConnectionClose(remoteIp);
      }
    });
  });
}

const netTelemetryTimer = setInterval(() => {
  if (activeNetSockets.size > 0) {
    getNetworkTelemetry();
  }
}, 1000);
if (netTelemetryTimer.unref) netTelemetryTimer.unref();
