// server/SceneServer.js
// Model A: Server-Authoritative Multi-Session Simulation & Scene Delta Sync
// Supports 100+ simultaneous independent player sessions with isolated state,
// 3D ground click navigation validation, and isolated session exit redirection.

import { WebSocketServer } from 'ws';

export class SceneServer {
  constructor(httpServer, sessionManager, hostEngine = null, options = {}) {
    this.sessionManager = sessionManager;
    this.hostEngine = hostEngine;
    this.wss = options.noServer
      ? new WebSocketServer({ noServer: true })
      : new WebSocketServer({ server: httpServer, path: '/ws/scene' });
    this.clients = new Map(); // ws -> clientState
    this.sessionClients = new Map(); // sessionId -> clientState
    this.frameSequence = 0;
    this.simulationTime = 0.0;

    this.wss.on('connection', (ws, req) => this.handleConnection(ws, req));
    this.wss.on('error', (err) => {
      console.warn('[SceneServer] WebSocketServer error:', err?.message || err);
    });

    // Dynamic simulation tick loop: runs only when clients are actively connected (0% idle CPU)
    this.tickInterval = null;
  }

  setHostEngine(hostEngine) {
    this.hostEngine = hostEngine;
    if (hostEngine && typeof hostEngine.onSessionIsolatedExit === 'undefined') {
      hostEngine.onSessionIsolatedExit = (sessionId, reason) => {
        this.isolateSessionExit(sessionId, reason);
      };
    }
  }

  sampleTerrainElevation(x, z) {
    return Number((2.23 + 0.15 * Math.cos(x * 0.08) * Math.cos(z * 0.08)).toFixed(3));
  }

  handleConnection(ws, req) {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const sessionId = url.searchParams.get('sessionId');

    if (!sessionId) {
      ws.close(4001, 'ERR_MISSING_SESSION_ID');
      return;
    }

    const accountId = this.sessionManager.sessionToAccount.get(sessionId);
    if (!accountId) {
      ws.close(4002, 'ERR_INVALID_SESSION');
      return;
    }

    const sessionRecord = this.sessionManager.getSessionById(sessionId);
    const savedCharPos = sessionRecord?.characterState?.position || [0.0, 2.23, 0.0];
    const savedRot = sessionRecord?.characterState?.rotation || [0.0, 0.0, 0.0];
    const savedCam = sessionRecord?.cameraState || { azimuth: 45.0, elevation: 20.0, distance: 14.0 };

    const clientState = {
      ws,
      sessionId,
      accountId,
      isAfk: false,
      hasFocus: true,
      activeKeys: new Set(),
      lastInputTime: Date.now(),
      cameraOrbit: {
        azimuth: savedCam.azimuth ?? 45.0,
        elevation: savedCam.elevation ?? 20.0,
        distance: savedCam.distance ?? 14.0
      },
      characterPos: {
        x: savedCharPos[0] ?? 0.0,
        y: savedCharPos[1] ?? 2.23,
        z: savedCharPos[2] ?? 0.0
      },
      characterYaw: savedRot[1] ?? 0.0,
      moveDestination: sessionRecord?.characterState?.moveDestination || null,
      targetType: null,
      targetEntityId: sessionRecord?.characterState?.targetEntityId || null
    };

    this.clients.set(ws, clientState);
    this.sessionClients.set(sessionId, clientState);
    this._ensureTickLoop();

    // Initial handshake packet with isolated session context
    ws.send(JSON.stringify({
      type: 'INIT_SCENE',
      sessionId,
      accountId,
      worldZone: 'world_poeta_login',
      serverTickRate: 30,
      protocol: 'MODEL_A_DELTA',
      characterState: sessionRecord?.characterState || null,
      assets: {
        terrain: '/assets/terrain_mesh.json',
        terrainTexture: '/assets/terrain_diffuse.png',
        character: '/assets/character_mesh.json',
        characterTexture: '/assets/character_diffuse.png'
      }
    }));

    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(data.toString());
        this.handleClientMessage(clientState, msg);
      } catch {
        // Ignore malformed input
      }
    });

    ws.on('close', () => {
      this.clients.delete(ws);
      if (this.sessionClients.get(sessionId) === clientState) {
        this.sessionClients.delete(sessionId);
      }
      this._ensureTickLoop();
    });

    ws.on('error', () => {
      this.clients.delete(ws);
      if (this.sessionClients.get(sessionId) === clientState) {
        this.sessionClients.delete(sessionId);
      }
      this._ensureTickLoop();
    });
  }

  _ensureTickLoop() {
    if (this.clients.size > 0 && !this.tickInterval) {
      this.tickInterval = setInterval(() => this.tick(), 1000 / 30);
      if (this.tickInterval.unref) {
        this.tickInterval.unref();
      }
    } else if (this.clients.size === 0 && this.tickInterval) {
      clearInterval(this.tickInterval);
      this.tickInterval = null;
    }
  }

  dispose() {
    if (this.tickInterval) {
      clearInterval(this.tickInterval);
      this.tickInterval = null;
    }
    this.clients.clear();
    this.sessionClients.clear();
  }

  /**
   * Isolates a single player's in-game exit / quit request (Requirement 8),
   * redirecting only that session to the Login screen while preserving the shared host process and all other sessions.
   */
  isolateSessionExit(sessionId, reason = 'IN_GAME_QUIT_INTERCEPTED') {
    const clientState = this.sessionClients.get(sessionId);
    const isoResult = this.sessionManager.isolateAndRedirectSessionToLogin(sessionId, reason);

    if (clientState && clientState.ws && clientState.ws.readyState === clientState.ws.OPEN) {
      try {
        clientState.ws.send(JSON.stringify({
          type: 'SESSION_REDIRECT_LOGIN',
          sessionId,
          accountId: clientState.accountId,
          reason,
          hostProcessPreserved: true,
          remainingActiveSessions: this.sessionManager.getActiveSessionsCount(),
          timestamp: Date.now()
        }));
      } catch {}
    }

    return isoResult;
  }

  handleClientMessage(clientState, msg) {
    if (!msg || typeof msg !== 'object') return;

    // Strict cross-session isolation guard (Requirement 7)
    if (msg.targetSessionId && msg.targetSessionId !== clientState.sessionId) {
      const check = this.sessionManager.validateSessionAccess(msg.targetSessionId, clientState.sessionId);
      if (!check.ok && clientState.ws && clientState.ws.readyState === clientState.ws.OPEN) {
        try {
          clientState.ws.send(JSON.stringify({
            type: 'SECURITY_VIOLATION',
            code: check.code,
            message: check.message
          }));
        } catch {}
      }
      return;
    }

    const sessionRecord = this.sessionManager?.getSessionById?.(clientState.sessionId);
    if (sessionRecord) {
      sessionRecord.lastHeartbeat = Date.now();
      sessionRecord.networkSyncState.packetsReceived += 1;
    }

    if (msg.type === 'AFK_STATE') {
      clientState.isAfk = Boolean(msg.isAfk);
      if (!clientState.isAfk) {
        clientState.lastInputTime = Date.now();
      }
      const hasMultiWorkers = (this.hostEngine?.workers?.size || 0) > 1;
      const shouldMuteTarget = hasMultiWorkers
        ? clientState.isAfk
        : Array.from(this.clients.values()).every((c) => c.isAfk);
      if (this.hostEngine && typeof this.hostEngine.setAudioMuted === 'function') {
        this.hostEngine.setAudioMuted(shouldMuteTarget, clientState.sessionId);
      }
      if (clientState.ws && clientState.ws.readyState === clientState.ws.OPEN) {
        try {
          clientState.ws.send(JSON.stringify({
            type: 'AFK_STATE_SYNC',
            sessionId: clientState.sessionId,
            isAfk: clientState.isAfk,
            audioMuted: shouldMuteTarget
          }));
        } catch {}
      }
      return;
    }

    if (msg.type === 'INPUT_FOCUS_LOST') {
      clientState.hasFocus = false;
      clientState.activeKeys?.clear?.();
      if (sessionRecord) {
        sessionRecord.inputState.hasFocus = false;
        sessionRecord.inputState.activeKeys = [];
        sessionRecord.inputState.mouseButtons = 0;
      }
      return;
    }

    if (msg.type === 'SESSION_EXIT_GAME' || msg.type === 'IN_GAME_QUIT') {
      this.isolateSessionExit(clientState.sessionId, msg.reason || 'PLAYER_IN_GAME_EXIT');
      return;
    }

    if (msg.type === 'WORLD_GROUND_CLICK') {
      clientState.lastInputTime = Date.now();
      clientState.hasFocus = true;
      if (Array.isArray(msg.position) && msg.position.length >= 3) {
        const gx = Math.max(-240, Math.min(240, Number(msg.position[0]) || 0));
        const gz = Math.max(-240, Math.min(240, Number(msg.position[2]) || 0));
        const gy = this.sampleTerrainElevation(gx, gz);
        clientState.moveDestination = [gx, gy, gz];
        clientState.targetType = msg.targetType || 'ground';
        clientState.targetEntityId = msg.entityId || null;

        const dx = gx - clientState.characterPos.x;
        const dz = gz - clientState.characterPos.z;
        if (dx * dx + dz * dz > 0.001) {
          clientState.characterYaw = Math.atan2(dx, dz);
        }

        if (sessionRecord) {
          sessionRecord.characterState.moveDestination = clientState.moveDestination;
          sessionRecord.characterState.targetEntityId = clientState.targetEntityId;
          sessionRecord.characterState.rotation = [0, clientState.characterYaw, 0];
        }

        if (clientState.ws && clientState.ws.readyState === clientState.ws.OPEN) {
          try {
            clientState.ws.send(JSON.stringify({
              type: 'WORLD_CLICK_ACK',
              sessionId: clientState.sessionId,
              targetType: clientState.targetType,
              entityId: clientState.targetEntityId,
              destination: clientState.moveDestination,
              timestamp: Date.now()
            }));
          } catch {}
        }
      }
      return;
    }

    if (msg.type === 'INPUT_GAME' && msg.event) {
      clientState.lastInputTime = Date.now();
      clientState.hasFocus = true;
      const evtPayload = (clientState.sessionId && !msg.event.sessionId)
        ? { ...msg.event, sessionId: clientState.sessionId }
        : msg.event;
      if (this.hostEngine) {
        this.hostEngine.dispatchInput(evtPayload);
      }
      return;
    }

    if (msg.type === 'VOICE_COMMAND') {
      clientState.lastInputTime = Date.now();
      const command = msg.command;
      const transcript = msg.transcript || '';
      if (this.hostEngine) {
        this.hostEngine.dispatchInput({
          type: 'voice_command',
          command,
          transcript,
          sessionId: clientState.sessionId,
          timestamp: Date.now()
        });
      }
      if (command === 'target') {
        const nextEntity = this.worldEntities.find(e => e.category.includes('npc') || e.category.includes('loot'));
        if (nextEntity) {
          clientState.targetEntityId = nextEntity.id;
        }
      }
      return;
    }

    if (msg.type === 'INPUT_ORBIT') {
      clientState.lastInputTime = Date.now();
      if (typeof msg.deltaAzimuth === 'number') {
        clientState.cameraOrbit.azimuth = (clientState.cameraOrbit.azimuth + msg.deltaAzimuth) % 360.0;
      }
      if (typeof msg.deltaElevation === 'number') {
        clientState.cameraOrbit.elevation = Math.max(-10.0, Math.min(85.0, clientState.cameraOrbit.elevation + msg.deltaElevation));
      }
      if (typeof msg.deltaDistance === 'number') {
        clientState.cameraOrbit.distance = Math.max(3.0, Math.min(80.0, clientState.cameraOrbit.distance + msg.deltaDistance));
      }
      if (sessionRecord) {
        sessionRecord.cameraState.azimuth = clientState.cameraOrbit.azimuth;
        sessionRecord.cameraState.elevation = clientState.cameraOrbit.elevation;
        sessionRecord.cameraState.distance = clientState.cameraOrbit.distance;
      }
    } else if (msg.type === 'INPUT_MOVE') {
      clientState.lastInputTime = Date.now();
      if (typeof msg.dx === 'number') {
        clientState.characterPos.x = Math.max(-240, Math.min(240, clientState.characterPos.x + msg.dx));
      }
      if (typeof msg.dz === 'number') {
        clientState.characterPos.z = Math.max(-240, Math.min(240, clientState.characterPos.z + msg.dz));
      }
      clientState.characterPos.y = this.sampleTerrainElevation(clientState.characterPos.x, clientState.characterPos.z);
      if (typeof msg.yaw === 'number') clientState.characterYaw = msg.yaw;
      clientState.moveDestination = null;

      if (sessionRecord) {
        sessionRecord.characterPos = clientState.characterPos;
        sessionRecord.characterState.position = [clientState.characterPos.x, clientState.characterPos.y, clientState.characterPos.z];
        sessionRecord.characterState.rotation = [0.0, clientState.characterYaw, 0.0];
      }
    } else if (msg.type === 'INPUT_KEY') {
      clientState.lastInputTime = Date.now();
      if (msg.state === 'down' && msg.code) {
        clientState.activeKeys.add(msg.code);
      } else if (msg.state === 'up' && msg.code) {
        clientState.activeKeys.delete(msg.code);
      }
    }
  }

  tick() {
    if (this.clients.size === 0) {
      return;
    }
    const dtSec = 1.0 / 30.0;
    this.frameSequence++;
    this.simulationTime += dtSec;

    // 1. Advance server-authoritative character navigation for each active session
    const moveSpeed = 6.0;
    for (const client of this.clients.values()) {
      if (client.moveDestination) {
        const dx = client.moveDestination[0] - client.characterPos.x;
        const dz = client.moveDestination[2] - client.characterPos.z;
        const dist = Math.hypot(dx, dz);
        if (dist <= 0.15) {
          client.characterPos.x = client.moveDestination[0];
          client.characterPos.z = client.moveDestination[2];
          client.characterPos.y = this.sampleTerrainElevation(client.characterPos.x, client.characterPos.z);
          client.moveDestination = null;
        } else {
          const step = Math.min(dist, moveSpeed * dtSec);
          client.characterPos.x = Number((client.characterPos.x + (dx / dist) * step).toFixed(3));
          client.characterPos.z = Number((client.characterPos.z + (dz / dist) * step).toFixed(3));
          client.characterPos.y = this.sampleTerrainElevation(client.characterPos.x, client.characterPos.z);
          client.characterYaw = Number(Math.atan2(dx, dz).toFixed(3));
        }

        const sessionRecord = this.sessionManager.getSessionById(client.sessionId);
        if (sessionRecord) {
          sessionRecord.characterState.position = [client.characterPos.x, client.characterPos.y, client.characterPos.z];
          sessionRecord.characterState.rotation = [0.0, client.characterYaw, 0.0];
          sessionRecord.characterState.moveDestination = client.moveDestination;
        }
      }
    }

    // 2. Simulate CryEngine dynamic sun orientation (day/night lighting)
    const sunAngle = (this.simulationTime * 0.1) % (Math.PI * 2);
    const sunDir = [
      Math.sin(sunAngle) * 0.7,
      Math.max(0.2, Math.cos(sunAngle) * 0.9),
      0.5
    ];
    const len = Math.hypot(sunDir[0], sunDir[1], sunDir[2]);
    sunDir[0] /= len;
    sunDir[1] /= len;
    sunDir[2] /= len;

    const ambientIntensity = Math.max(0.25, sunDir[1] * 0.6);

    const lightingState = {
      sunDir,
      sunColor: [1.3, 1.25, 1.1],
      ambientColor: [0.55 * ambientIntensity, 0.60 * ambientIntensity, 0.75 * ambientIntensity],
      fogDensity: 0.0006,
      fogColor: [0.55, 0.70, 0.90]
    };

    // Build compact peer list (up to 24 visible peers per packet to keep bandwidth low at 120+ players)
    const allClients = Array.from(this.clients.values());

    for (let i = 0; i < allClients.length; i++) {
      const client = allClients[i];
      const ws = client.ws;
      if (ws.readyState !== ws.OPEN) continue;

      const idleRot = client.moveDestination
        ? client.characterYaw
        : (client.characterYaw + Math.sin(this.simulationTime * 1.5) * 0.05);

      const entities = [
        {
          id: 'player_char_01',
          sessionId: client.sessionId,
          accountId: client.accountId,
          meshId: 'character_mesh',
          textureId: 'character_diffuse',
          position: [client.characterPos.x, client.characterPos.y, client.characterPos.z],
          rotation: [0.0, idleRot, 0.0],
          scale: [1.0, 1.0, 1.0],
          moveDestination: client.moveDestination
        }
      ];

      // Include up to 24 nearby connected players for multi-session world synchronization
      for (let j = 0; j < allClients.length && entities.length < 25; j++) {
        if (i === j) continue;
        const peer = allClients[j];
        entities.push({
          id: `peer_${peer.sessionId.slice(0, 8)}`,
          sessionId: peer.sessionId,
          accountId: peer.accountId,
          meshId: 'character_mesh',
          textureId: 'character_diffuse',
          position: [peer.characterPos.x, peer.characterPos.y, peer.characterPos.z],
          rotation: [0.0, peer.characterYaw, 0.0],
          scale: [1.0, 1.0, 1.0]
        });
      }

      const packet = {
        type: 'SCENE_DELTA',
        seq: this.frameSequence,
        sessionId: client.sessionId,
        timestamp: Date.now(),
        nativeCursorShape: this.hostEngine?.lastNativeCursorShape || 1,
        lighting: lightingState,
        camera: {
          azimuth: client.cameraOrbit.azimuth,
          elevation: client.cameraOrbit.elevation,
          distance: client.cameraOrbit.distance,
          target: [client.characterPos.x, client.characterPos.y + 1.2, client.characterPos.z]
        },
        entities
      };

      try {
        const json = JSON.stringify(packet);
        ws.send(json, (err) => {
          if (err) {
            this.clients.delete(ws);
            this.sessionClients.delete(client.sessionId);
          }
        });
      } catch {
        this.clients.delete(ws);
        this.sessionClients.delete(client.sessionId);
      }
    }
  }

  close() {
    if (this.tickInterval) {
      clearInterval(this.tickInterval);
      this.tickInterval = null;
    }
    for (const ws of this.clients.keys()) {
      try {
        ws.terminate();
      } catch {}
    }
    this.clients.clear();
    this.sessionClients.clear();
    this.wss.close();
  }
}
