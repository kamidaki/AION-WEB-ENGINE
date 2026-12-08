// backend/routes/SetupConfigRoutes.js
// First-run setup assistant, client path validation, AFK policy, and client graphics defaults endpoints.

import fs from 'node:fs';
import { sendJson, parseJsonBody } from '../http/HttpHelpers.js';
import ClientProfileDetector from '../ClientProfileDetector.js';

export async function handleSetupConfigRoutes(req, res, ctx) {
  const { pathname, isLocalAdmin, isAuthorizedAdmin, configManager, appDataManager, securityShield } = ctx;
  const maxBodyBytes = securityShield.maxRequestBodySize || 1048576;
  const noCors = { allowCors: false };

  // First Run Setup Assistant Endpoints
  if (pathname === '/api/setup/status' && req.method === 'GET') {
    const rawClientPath = configManager.get('AION_CLIENT_PATH') || '';
    const exposeHostPaths = Boolean(isAuthorizedAdmin);
    sendJson(res, 200, {
      ok: true,
      isConfigured: configManager.isConfigured,
      missingVariables: exposeHostPaths ? configManager.getMissingRequiredVariables() : [],
      currentClientPath: exposeHostPaths ? rawClientPath : (rawClientPath ? '[HOST_AUTHORITATIVE]' : ''),
      appData: exposeHostPaths ? appDataManager.paths : {}
    }, noCors);
    return true;
  }

  if (pathname === '/api/setup/validate-path' && req.method === 'POST') {
    if (!isAuthorizedAdmin || (configManager.isHostVfsAuthoritative() && !isLocalAdmin)) {
      sendJson(res, 403, {
        ok: false,
        code: 'HOST_VFS_AUTHORITATIVE',
        error: 'Somente o Host autoritativo pode validar ou alterar o diretorio do cliente.'
      }, noCors);
      return true;
    }
    try {
      const body = await parseJsonBody(req, maxBodyBytes);
      const candidatePath = body.clientPath;
      if (!candidatePath || !fs.existsSync(candidatePath)) {
        sendJson(res, 200, { ok: false, valid: false, error: 'Diretorio nao encontrado no sistema.' }, noCors);
        return true;
      }

      const profile = ClientProfileDetector.detect(candidatePath);
      if (!profile) {
        sendJson(res, 200, {
          ok: true,
          valid: false,
          error: 'Nenhum binario Aion suportado (bin64/Aion.bin ou LostAcademy/LostAcademy.bin) localizado na pasta selecionada.'
        }, noCors);
        return true;
      }

      sendJson(res, 200, {
        ok: true,
        valid: true,
        clientPath: candidatePath,
        version: profile.version,
        name: profile.name,
        shortName: profile.shortName,
        binaryRelative: profile.binaryRelative,
        is64Bit: profile.is64Bit,
        hasVersionDll: profile.hasVersionDll,
        hasDxvk: profile.hasDxvk,
        defaultStartCommand: profile.defaultStartCommand
      }, noCors);
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message }, noCors);
    }
    return true;
  }

  if (pathname === '/api/setup/save' && req.method === 'POST') {
    if (!isAuthorizedAdmin || (configManager.isHostVfsAuthoritative() && !isLocalAdmin)) {
      sendJson(res, 403, {
        ok: false,
        code: 'HOST_VFS_AUTHORITATIVE',
        error: 'Configuracao de diretorio bloqueada no cliente remoto (Host VFS Autoritativo).'
      }, noCors);
      return true;
    }
    try {
      const body = await parseJsonBody(req, maxBodyBytes);
      const clientPath = body.clientPath;
      if (!clientPath || !fs.existsSync(clientPath)) {
        sendJson(res, 400, { ok: false, error: 'Caminho do cliente invalido ou inexistente.' });
        return true;
      }
      const profile = ClientProfileDetector.detect(clientPath);
      const defaultCmd = profile
        ? profile.defaultStartCommand
        : `bin64\\Aion.bin -ip:${body.serverIp || '127.0.0.1'} -port:${body.loginPort || '2106'} -lang:BRA -cc:2 -dss -dce -probability -multithread -webPort`;

      configManager.saveConfig({
        AION_CLIENT_PATH: clientPath,
        AION_BIN_START_COMMAND: body.startCommand || defaultCmd,
        AION_SERVER_IP: body.serverIp || '127.0.0.1',
        AION_LOGIN_PORT: body.loginPort || '2106',
        AION_GAME_PORT: body.gamePort || '7778'
      });
      appDataManager.cleanupOnStartup();
      sendJson(res, 200, { ok: true, message: 'Configuracao salva com sucesso.', profile });
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return true;
  }

  // AFK Inactivity & Power-Saving Configuration
  if (pathname === '/api/config/afk' && req.method === 'GET') {
    sendJson(res, 200, {
      ok: true,
      enabled: configManager.get('AFK_IDLE_ENABLED') !== 'false',
      disconnectEnabled: configManager.get('AFK_DISCONNECT_ENABLED') === 'true',
      timeoutSeconds: parseInt(configManager.get('AFK_IDLE_TIMEOUT', '30'), 10),
      overlayOpacity: parseFloat(configManager.get('AFK_IDLE_OVERLAY_OPACITY', '0.80')),
      resumeTransition: configManager.get('AFK_IDLE_RESUME_TRANSITION', 'fade')
    });
    return true;
  }

  // Client Graphics & Reconnect Defaults
  if (pathname === '/api/config/graphics' && req.method === 'GET') {
    const rawPreset = String(configManager.get('GRAPHICS_QUALITY_PRESET', '')).trim().toUpperCase();
    const mappedPreset = rawPreset === 'ULTRA'
      ? 'HIGH'
      : (['LOW', 'MEDIUM', 'HIGH'].includes(rawPreset) ? rawPreset : '');
    const defaultQuality = String(configManager.get('AION_DEFAULT_QUALITY', mappedPreset || 'HIGH')).trim().toUpperCase() || 'HIGH';
    const rawRenderScale = parseFloat(configManager.get('RENDER_SCALE', '1.0'));
    const renderScale = Number.isFinite(rawRenderScale) ? Math.max(0.25, Math.min(2.0, rawRenderScale)) : 1.0;
    sendJson(res, 200, {
      ok: true,
      defaultBackend: configManager.get('AION_DEFAULT_BACKEND', 'AUTO'),
      defaultQuality,
      graphicsPreset: rawPreset ? rawPreset.toLowerCase() : defaultQuality.toLowerCase(),
      renderScale,
      targetFps: parseInt(configManager.get('AION_TARGET_FPS', configManager.get('STREAM_MAX_FPS', '120')), 10) || 120,
      reconnectGraceMs: parseInt(configManager.get('AION_RECONNECT_GRACE_MS', '30000'), 10) || 30000
    });
    return true;
  }

  return false;
}
