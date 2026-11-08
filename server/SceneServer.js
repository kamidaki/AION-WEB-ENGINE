// server/SceneServer.js
// Model A: Server-Authoritative Simulation & Scene Delta Sync
// WebSocket Server transmitting lightweight state deltas (ZERO VIDEO STREAMING)

import { WebSocketServer } from 'ws';

export class SceneServer {
  constructor(httpServer, sessionManager, hostEngine = null) {
    this.sessionManager = sessionManager;
    this.hostEngine = hostEngine;
    this.wss = new WebSocketServer({ server: httpServer, path: '/ws/scene' });
    this.clients = new Map(); // ws -> clientState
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
  }

  handleConnection(ws, req) {
    const url = new URL(req.url, `http://${req.headers.host}`);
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

    const clientState = {
      ws,
      sessionId,
      accountId,
      isAfk: false,
      lastInputTime: Date.now(),
      cameraOrbit: { azimuth: 45.0, elevation: 20.0, distance: 14.0 },
      characterPos: { x: 0.0, y: 2.23, z: 0.0 },
      characterYaw: 0.0
    };

    this.clients.set(ws, clientState);
    this._ensureTickLoop();

    // Initial handshake packet
    ws.send(JSON.stringify({
      type: 'INIT_SCENE',
      worldZone: 'world_poeta_login',
      serverTickRate: 30,
      protocol: 'MODEL_A_DELTA',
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
      } catch (err) {
        // Ignore malformed input
      }
    });

    ws.on('close', () => {
      this.clients.delete(ws);
      this._ensureTickLoop();
    });

    ws.on('error', () => {
      this.clients.delete(ws);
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
  }

  handleClientMessage(clientState, msg) {
    if (msg.type === 'AFK_STATE') {
      clientState.isAfk = Boolean(msg.isAfk);
      if (!clientState.isAfk) {
        clientState.lastInputTime = Date.now();
      }
      const allAfk = Array.from(this.clients.values()).every((c) => c.isAfk);
      if (this.hostEngine && typeof this.hostEngine.setAudioMuted === 'function') {
        this.hostEngine.setAudioMuted(allAfk);
      }
      if (clientState.ws && clientState.ws.readyState === clientState.ws.OPEN) {
        try {
          clientState.ws.send(JSON.stringify({
            type: 'AFK_STATE_SYNC',
            isAfk: clientState.isAfk,
            audioMuted: allAfk
          }));
        } catch {}
      }
      return;
    }

    if (msg.type === 'INPUT_GAME' && msg.event) {
      clientState.lastInputTime = Date.now();
      if (this.hostEngine) {
        this.hostEngine.dispatchInput(msg.event);
      }
      return;
    }

    if (msg.type === 'INPUT_ORBIT') {
      // Player dragging mouse to orbit camera
      if (typeof msg.deltaAzimuth === 'number') {
        clientState.cameraOrbit.azimuth = (clientState.cameraOrbit.azimuth + msg.deltaAzimuth) % 360.0;
      }
      if (typeof msg.deltaElevation === 'number') {
        clientState.cameraOrbit.elevation = Math.max(-10.0, Math.min(85.0, clientState.cameraOrbit.elevation + msg.deltaElevation));
      }
      if (typeof msg.deltaDistance === 'number') {
        clientState.cameraOrbit.distance = Math.max(5.0, Math.min(45.0, clientState.cameraOrbit.distance + msg.deltaDistance));
      }
    } else if (msg.type === 'INPUT_MOVE') {
      // Player moving character
      if (typeof msg.dx === 'number') clientState.characterPos.x += msg.dx;
      if (typeof msg.dz === 'number') clientState.characterPos.z += msg.dz;
      if (typeof msg.yaw === 'number') clientState.characterYaw = msg.yaw;
    }
  }

  tick() {
    if (this.clients.size === 0) {
      return;
    }
    this.frameSequence++;
    this.simulationTime += 0.0333;

    // Simulate CryEngine dynamic sun orientation (day/night lighting)
    const sunAngle = (this.simulationTime * 0.1) % (Math.PI * 2);
    const sunDir = [
      Math.sin(sunAngle) * 0.7,
      Math.max(0.2, Math.cos(sunAngle) * 0.9),
      0.5
    ];
    // Normalize sunDir
    const len = Math.hypot(sunDir[0], sunDir[1], sunDir[2]);
    sunDir[0] /= len;
    sunDir[1] /= len;
    sunDir[2] /= len;

    // Ambient light adapts with sun height
    const ambientIntensity = Math.max(0.25, sunDir[1] * 0.6);

    const deltaPacket = {
      type: 'SCENE_DELTA',
      seq: this.frameSequence,
      timestamp: Date.now(),
      lighting: {
        sunDir,
        sunColor: [1.3, 1.25, 1.1],
        ambientColor: [0.55 * ambientIntensity, 0.60 * ambientIntensity, 0.75 * ambientIntensity],
        fogDensity: 0.0006,
        fogColor: [0.55, 0.70, 0.90]
      },
      entities: []
    };

    // Broadcast state deltas to connected browser clients
    for (const [ws, client] of this.clients.entries()) {
      if (ws.readyState === ws.OPEN) {
        // Subtle character idle rotation
        const idleRot = client.characterYaw + Math.sin(this.simulationTime * 1.5) * 0.05;

        const packet = {
          ...deltaPacket,
          camera: {
            azimuth: client.cameraOrbit.azimuth,
            elevation: client.cameraOrbit.elevation,
            distance: client.cameraOrbit.distance,
            target: [client.characterPos.x, client.characterPos.y + 1.2, client.characterPos.z]
          },
          entities: [
            {
              id: 'player_char_01',
              meshId: 'character_mesh',
              textureId: 'character_diffuse',
              position: [client.characterPos.x, client.characterPos.y, client.characterPos.z],
              rotation: [0.0, idleRot, 0.0],
              scale: [1.0, 1.0, 1.0]
            }
          ]
        };

        try {
          ws.send(JSON.stringify(packet), (err) => {
            if (err) this.clients.delete(ws);
          });
        } catch {
          this.clients.delete(ws);
        }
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
    this.wss.close();
  }
}
