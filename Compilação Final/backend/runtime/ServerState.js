// backend/runtime/ServerState.js
// Operational server state machine, admission lock, and .env hot-reload orchestration.

import fs from 'node:fs';
import path from 'node:path';
import { logger } from '../Logger.js';

export const ServerState = {
  STOPPED: 'STOPPED',
  STARTING_WEB_SERVER: 'STARTING_WEB_SERVER',
  VALIDATING_NETWORK: 'VALIDATING_NETWORK',
  STARTING_CLOUDFLARE: 'STARTING_CLOUDFLARE',
  PRELOADING_GAME: 'PRELOADING_GAME',
  READY: 'READY',
  RESTARTING: 'RESTARTING',
  STOPPING: 'STOPPING',
  ERROR: 'ERROR'
};

let currentServerState = ServerState.READY;
let admissionsLocked = false;

export function isAdmissionsLocked() {
  return admissionsLocked;
}

export function setAdmissionsLocked(locked) {
  admissionsLocked = !!locked;
}

export function getServerState() {
  return currentServerState;
}

export function setServerState(newState, reason = '') {
  const oldState = currentServerState;
  currentServerState = newState;
  if (newState === ServerState.READY) {
    admissionsLocked = false;
  }
  logger.logEvent('STATE_TRANSITION', { from: oldState, to: newState, reason });
}

export function resolveEnvPath(rootDir, repoRoot) {
  if (process.env.AION_ENV_PATH) return path.resolve(process.env.AION_ENV_PATH);
  const localEnv = path.join(rootDir, '.env');
  if (fs.existsSync(localEnv)) return localEnv;
  const repoEnv = path.join(repoRoot, '.env');
  if (repoRoot !== rootDir && fs.existsSync(repoEnv)) return repoEnv;
  return localEnv;
}

export function loadEnvFile(envPath) {
  if (typeof process.loadEnvFile === 'function') {
    try {
      if (fs.existsSync(envPath)) {
        process.loadEnvFile(envPath);
      }
    } catch {}
  }
}

export function reloadAllSubsystems({ envPath, configManager, geoIPService, securityShield, sessionManager }) {
  loadEnvFile(envPath);
  configManager.reload();
  geoIPService.reload();
  securityShield.reload();
  sessionManager.reloadConfig();
}

export function setupEnvHotReload({ envPath, configManager, geoIPService, securityShield, sessionManager }) {
  if (!fs.existsSync(envPath)) return null;
  try {
    const envWatcher = fs.watch(envPath, (eventType) => {
      if (eventType === 'change' || eventType === 'rename') {
        try {
          reloadAllSubsystems({ envPath, configManager, geoIPService, securityShield, sessionManager });
          logger.logEvent('CONFIG_RELOADED', { file: '.env', status: 'HOT_RELOAD_SUCCESS' });
        } catch (err) {
          logger.logEvent('ERROR', { component: 'HOT_RELOAD', message: err.message });
        }
      }
    });
    if (envWatcher.unref) {
      envWatcher.unref();
    }
    return envWatcher;
  } catch {
    return null;
  }
}
