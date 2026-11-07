// server/Logger.js
// Aion Classic 5.0 — Structured Operational Logging & Real-Time Event Bus
// Lost Academy Group — High-Precision Operational Telemetry

import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.dirname(__dirname);
const LOGS_DIR = path.join(ROOT_DIR, 'logs');

import { appDataManager } from './AppDataManager.js';

export class OperationalLogger extends EventEmitter {
  constructor(options = {}) {
    super();
    this.maxMemoryLogs = options.maxMemoryLogs || 500;
    this.logs = [];
    this.logFilePath = options.logFilePath || appDataManager.getLogFilePath('aion_web_port.log');

    // Ensure logs directory exists
    try {
      const logsDir = path.dirname(this.logFilePath);
      if (!fs.existsSync(logsDir)) {
        fs.mkdirSync(logsDir, { recursive: true });
      }
    } catch {}

    this.fileStream = null;
    this.lastAlertTimes = new Map();
    this._initFileStream();
  }

  _initFileStream() {
    try {
      this.fileStream = fs.createWriteStream(this.logFilePath, { flags: 'a', encoding: 'utf-8' });
      this.fileStream.on('error', (err) => {
        console.warn('[Logger] File stream notice:', err.message);
      });
    } catch (e) {
      console.warn('[Logger] Could not initialize log file:', e.message);
    }
  }

  _formatTime() {
    const now = new Date();
    const h = String(now.getHours()).padStart(2, '0');
    const m = String(now.getMinutes()).padStart(2, '0');
    const s = String(now.getSeconds()).padStart(2, '0');
    const ms = String(now.getMilliseconds()).padStart(3, '0');
    return `${h}:${m}:${s}.${ms}`;
  }

  logEvent(type, metadata = {}, message = '') {
    if (type === 'SECURITY_BLOCKED') {
      const key = `${metadata.ip || ''}:${metadata.reason || ''}`;
      const now = Date.now();
      const last = this.lastAlertTimes.get(key) || 0;
      if (now - last < 10000) {
        // Suppress flooding identical block events within 10 seconds
        return;
      }
      this.lastAlertTimes.set(key, now);
    }

    const timestamp = this._formatTime();
    
    // Sanitize any sensitive tokens or passwords
    const safeMeta = { ...metadata };
    delete safeMeta.password;
    delete safeMeta.token;
    delete safeMeta.secret;

    let metaStr = Object.entries(safeMeta)
      .filter(([_, v]) => v !== undefined && v !== null && v !== '')
      .map(([k, v]) => `${k.toUpperCase()}=${typeof v === 'object' ? JSON.stringify(v) : v}`)
      .join(' ');

    const line = `[${timestamp}] [${type}] ${metaStr}${message ? ` ${message}` : ''}`.trim();

    // Store in circular memory buffer
    this.logs.push({
      timestamp,
      type,
      metadata: safeMeta,
      message,
      raw: line
    });

    if (this.logs.length > this.maxMemoryLogs) {
      this.logs.shift();
    }

    // Write to persistent log file
    if (this.fileStream) {
      try {
        this.fileStream.write(line + '\n');
      } catch {}
    }

    // Output to stdout
    console.log(line);

    // Emit event for real-time subscribers (SSE / WebSocket / Dashboard)
    this.emit('log', line);
  }

  getRecentLogs(limit = 100) {
    return this.logs.slice(-limit).map(l => l.raw);
  }
}

export const logger = new OperationalLogger();
export default logger;
