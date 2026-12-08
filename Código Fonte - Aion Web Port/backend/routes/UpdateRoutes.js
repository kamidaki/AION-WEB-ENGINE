// backend/routes/UpdateRoutes.js
// GitHub Releases auto-updater status, check, download/staging, and safe apply endpoints.

import { sendJson } from '../http/HttpHelpers.js';
import { rejectUnauthorizedAdmin } from '../http/SecurityMiddleware.js';

export async function handleUpdateRoutes(req, res, ctx) {
  const { pathname, isAuthorizedAdmin, gitHubUpdater, sessionManager } = ctx;

  if (pathname === '/api/update/status' && req.method === 'GET') {
    if (!isAuthorizedAdmin) {
      rejectUnauthorizedAdmin(res);
      return true;
    }
    const cfg = gitHubUpdater.getConfig();
    const { token, publicKey, ...safeCfg } = cfg;
    sendJson(res, 200, {
      ok: true,
      config: {
        ...safeCfg,
        hasToken: Boolean(token),
        hasPublicKey: Boolean(publicKey)
      },
      currentVersion: gitHubUpdater.currentVersion,
      lastRelease: gitHubUpdater.lastReleaseInfo,
      isUpdating: gitHubUpdater.isUpdating,
      activeSessions: sessionManager.getActiveSessionsCount()
    }, { allowCors: false });
    return true;
  }

  if (pathname === '/api/update/check' && req.method === 'POST') {
    if (!isAuthorizedAdmin) {
      rejectUnauthorizedAdmin(res);
      return true;
    }
    try {
      const result = await gitHubUpdater.checkForUpdates();
      sendJson(res, 200, result);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return true;
  }

  if (pathname === '/api/update/download' && req.method === 'POST') {
    if (!isAuthorizedAdmin) {
      rejectUnauthorizedAdmin(res);
      return true;
    }
    try {
      let releaseInfo = gitHubUpdater.lastReleaseInfo;
      if (!releaseInfo) {
        const checkRes = await gitHubUpdater.checkForUpdates();
        if (!checkRes.ok) {
          sendJson(res, 502, checkRes);
          return true;
        }
        releaseInfo = checkRes.release || gitHubUpdater.lastReleaseInfo;
      }
      if (!releaseInfo) {
        sendJson(res, 404, { ok: false, reason: 'NO_RELEASE_AVAILABLE', message: 'Nenhuma versao disponivel para download.' });
        return true;
      }
      const stageRes = await gitHubUpdater.downloadAndStage(releaseInfo);
      sendJson(res, stageRes.ok ? 200 : 409, stageRes);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return true;
  }

  if (pathname === '/api/update/apply' && req.method === 'POST') {
    if (!isAuthorizedAdmin) {
      rejectUnauthorizedAdmin(res);
      return true;
    }
    try {
      const activePlayers = sessionManager.getActiveSessionsCount();
      if (activePlayers > 0) {
        sendJson(res, 409, {
          ok: false,
          reason: 'ACTIVE_PLAYERS_CONNECTED',
          activePlayers,
          message: `Existem ${activePlayers} jogadores conectados. Aguardando desconexao segura antes de atualizar.`
        });
        return true;
      }
      if (!gitHubUpdater.hasStagedUpdate()) {
        if (!gitHubUpdater.getConfig().enabled) {
          sendJson(res, 409, { ok: false, reason: 'AUTO_UPDATE_DISABLED' });
          return true;
        }
        if (!gitHubUpdater.lastReleaseInfo) {
          const checkRes = await gitHubUpdater.checkForUpdates();
          if (checkRes && checkRes.ok === false) {
            sendJson(res, 409, checkRes);
            return true;
          }
        }
        if (gitHubUpdater.lastReleaseInfo &&
            gitHubUpdater.constructor.compareVersions(gitHubUpdater.lastReleaseInfo.version, gitHubUpdater.currentVersion) > 0) {
          const dlRes = await gitHubUpdater.downloadAndStage(gitHubUpdater.lastReleaseInfo);
          if (!dlRes.ok) {
            sendJson(res, 409, dlRes);
            return true;
          }
        }
      }
      const result = await gitHubUpdater.applyUpdate(activePlayers);
      sendJson(res, result.ok ? 200 : 409, result);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return true;
  }

  return false;
}
