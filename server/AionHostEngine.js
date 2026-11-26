// server/AionHostEngine.js
// Aion Classic 5.0 — Host Game Process & Native Engine Bridge
// Controls authentic Aion.bin lifecycle, Windows Job Object coupling, headless execution, and frame streaming.

import { exec, execSync, spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import logger from './Logger.js';
import configManager from './ConfigManager.js';
import ClientProfileDetector from './ClientProfileDetector.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.dirname(__dirname);

export class AionHostEngine {
  constructor(options = {}) {
    this.clientPath = options.clientPath || configManager.get('AION_CLIENT_PATH') || '';
    this.startCommand = options.startCommand || configManager.get('AION_BIN_START_COMMAND') ||
      'set PATHEXT=%PATHEXT%;.BIN && start "" bin64\\Aion.bin -ip:127.0.0.1 -port:2106 -lang:BRA -cc:2 -dss -dce -probability -multithread -webPort';
    this.serverIp = options.serverIp || configManager.get('AION_SERVER_IP', '127.0.0.1');
    this.loginPort = parseInt(options.loginPort || configManager.get('AION_LOGIN_PORT', '2106'), 10);
    this.gamePort = parseInt(options.gamePort || configManager.get('AION_GAME_PORT', '7778'), 10);

    this.nativeScriptsDir = path.join(__dirname, 'native');
    this.launchScript = path.join(this.nativeScriptsDir, 'launch_game.py');
    this.captureScript = path.join(this.nativeScriptsDir, 'window_capture.py');
    this.inputScript = path.join(this.nativeScriptsDir, 'window_input.py');

    // Prefer compiled C++ Native Execution Core Bridge for process execution, input dispatch, and frame capture
    const bridgeCandidate = path.join(this.nativeScriptsDir, 'aion_bridge.exe');
    const bridgeRoot = path.join(ROOT_DIR, 'aion_bridge.exe');
    const bridgeTarget = path.join(ROOT_DIR, 'launcher', 'target', 'release', 'aion_bridge.exe');
    this.nativeBridgeBinary = fs.existsSync(bridgeCandidate) ? bridgeCandidate : (fs.existsSync(bridgeRoot) ? bridgeRoot : (fs.existsSync(bridgeTarget) ? bridgeTarget : null));
    this.rustBridgeBinary = this.nativeBridgeBinary;

    this.fallbackFramePath = path.join(ROOT_DIR, 'public', 'assets', 'loading', 'loading_login.png');

    // Process tracking
    this.gameLaunched = false;
    this.lastProcessCheck = 0;
    this.cachedProcess = { running: false };
    this.gamePid = null;

    // Legacy single-stream frame capture cache & coalescing (for standalone/unit tests)
    this.captureWorker = null;
    this.inputWorker = null;
    this.isCapturing = false;
    this.pendingWaiters = [];
    this.lastCachedFrame = null;
    this.lastCachedFrameTime = 0;
    this.fallbackFrameBuffer = null;
    this.sessionFrameBuffers = new Map();
    this.frameSeq = 0;
    this.frameSeqWaiters = [];

    // Multi-session cloud gaming worker orchestration (1 isolated Aion.bin PID per player session)
    this.DEFAULT_WORKER_KEY = '__default__';
    this.workers = new Map();
    this.pidToWorkerKey = new Map();
    this.pendingLaunches = new Map();

    // Shared Process Protection & Session Exit Isolation (Requirement 8)
    this.lastActiveSessionId = null;
    this.onSessionIsolatedExit = options.onSessionIsolatedExit || null;
    this.protectionMetrics = {
      sharedProcessProtected: true,
      versionDllHooksActive: ['WM_CLOSE', 'WM_QUIT', 'WM_DESTROY', 'SC_CLOSE', 'PostQuitMessage', 'DestroyWindow', 'ExitProcess', 'TerminateProcess'],
      interceptedExitCount: 0,
      lastInterceptedSessionId: null,
      lastInterceptedReason: null,
      lastInterceptedAt: null,
      adminShutdownAllowed: true
    };

    this._loadFallbackFrame();
  }

  reloadConfig() {
    this.clientPath = configManager.get('AION_CLIENT_PATH') || this.clientPath || '';
    this.startCommand = configManager.get('AION_BIN_START_COMMAND') || this.startCommand;
    this.serverIp = configManager.get('AION_SERVER_IP', String(this.serverIp || '127.0.0.1'));
    this.loginPort = parseInt(configManager.get('AION_LOGIN_PORT', String(this.loginPort || 2106)), 10) || 2106;
    this.gamePort = parseInt(configManager.get('AION_GAME_PORT', String(this.gamePort || 7778)), 10) || 7778;

    const rawFps = configManager.get('STREAM_MAX_FPS', configManager.get('AION_TARGET_FPS', configManager.get('TARGET_FPS', '120')));
    const newFps = Math.max(1, Math.min(240, parseInt(rawFps, 10) || 120));
    const newQuality = Math.max(10, Math.min(100, parseInt(configManager.get('FRAME_CAPTURE_QUALITY', '85'), 10) || 85));
    const streamChanged = (this.activeCaptureFps && this.activeCaptureFps !== newFps) ||
      (this.activeCaptureQuality && this.activeCaptureQuality !== newQuality);
    this.activeCaptureFps = newFps;
    this.activeCaptureQuality = newQuality;

    if (streamChanged) {
      for (const w of this.workers.values()) {
        if (w.captureWorker) {
          try {
            if (w.captureWorker.stdout) w.captureWorker.stdout.destroy();
            w.captureWorker.kill();
          } catch {}
          w.captureWorker = null;
          this._ensureCaptureWorker(w);
        }
      }
      if (this.captureWorker) {
        try {
          if (this.captureWorker.stdout) this.captureWorker.stdout.destroy();
          this.captureWorker.kill();
        } catch {}
        this.captureWorker = null;
      }
    }
  }

  getClientPath() {
    let p = this.clientPath || configManager.get('AION_CLIENT_PATH') || '';
    if (p && fs.existsSync(p)) {
      const prof = ClientProfileDetector.detect(p);
      if (prof) return p;
    }
    const fallback = ClientProfileDetector.findFirstValidClientPath();
    if (fallback) return fallback;
    return p;
  }

  getServerIp() {
    return this.serverIp || configManager.get('AION_SERVER_IP', '127.0.0.1');
  }

  getLoginPort() {
    return parseInt(this.loginPort || configManager.get('AION_LOGIN_PORT', '2106'), 10);
  }

  getGamePort() {
    return parseInt(this.gamePort || configManager.get('AION_GAME_PORT', '7778'), 10);
  }

  getStartCommand() {
    return this.startCommand || configManager.get('AION_BIN_START_COMMAND') ||
      'bin64\\Aion.bin -ip:127.0.0.1 -port:2106 -lang:BRA -cc:2 -dss -dce -probability -multithread -webPort';
  }

  _loadFallbackFrame() {
    try {
      if (fs.existsSync(this.fallbackFramePath)) {
        this.fallbackFrameBuffer = fs.readFileSync(this.fallbackFramePath);
      }
    } catch (e) {
      console.warn('[AionHostEngine] Could not load fallback frame:', e.message);
    }
  }

  _isPidAlive(pid) {
    if (!pid) return false;
    try {
      process.kill(pid, 0);
      return true;
    } catch (e) {
      return e.code === 'EPERM';
    }
  }

  _listAionPids() {
    const found = [];
    for (const img of ['aion.bin', 'lostacademy.bin']) {
      try {
        const out = execSync(`tasklist /fi "imagename eq ${img}" /nh /fo csv`, {
          encoding: 'utf-8',
          stdio: ['pipe', 'pipe', 'ignore'],
          timeout: 2500,
          windowsHide: true
        }).trim();
        for (const rawLine of out.split(/\r?\n/)) {
          const line = rawLine.trim();
          if (!line || !line.toLowerCase().includes(img)) continue;
          const cols = line.split(',').map(c => c.replace(/^"|"$/g, '').trim());
          const pidNum = parseInt(cols[1], 10);
          if (Number.isFinite(pidNum) && pidNum > 0) {
            found.push({ pid: pidNum, image: cols[0] || img, memory: cols[4] || 'Ativo' });
          }
        }
      } catch {}
    }
    return found;
  }

  /**
   * Checks whether Aion.bin is actively running on the host OS.
   */
  checkProcess(force = false) {
    const now = Date.now();
    if (!force && (now - this.lastProcessCheck < 1000)) {
      return this.cachedProcess;
    }

    // Check managed workers first (zero-cost signal 0)
    const aliveWorkerPids = [];
    const deadWorkerKeys = [];
    for (const [k, w] of this.workers.entries()) {
      if (w.pid && this._isPidAlive(w.pid)) {
        aliveWorkerPids.push(w.pid);
      } else {
        deadWorkerKeys.push(k);
      }
    }
    for (const deadKey of deadWorkerKeys) {
      this._cleanupWorker(deadKey, false);
    }

    if (aliveWorkerPids.length > 0) {
      const primaryPid = aliveWorkerPids[0];
      this.gamePid = primaryPid;
      this.gameLaunched = true;
      this.lastProcessCheck = now;
      this.cachedProcess = {
        running: true,
        pid: primaryPid,
        pids: aliveWorkerPids,
        workerCount: aliveWorkerPids.length,
        image: (this.cachedProcess && this.cachedProcess.image) || 'aion.bin',
        memory: (this.cachedProcess && this.cachedProcess.memory) || 'Ativo'
      };
      return this.cachedProcess;
    }

    // Fast check: if legacy gamePid is known, test with zero-cost signal 0 check
    if (this.gamePid && this._isPidAlive(this.gamePid)) {
      this.lastProcessCheck = now;
      this.gameLaunched = true;
      this.cachedProcess = {
        running: true,
        pid: this.gamePid,
        pids: [this.gamePid],
        image: (this.cachedProcess && this.cachedProcess.image) || 'aion.bin',
        memory: (this.cachedProcess && this.cachedProcess.memory) || 'Ativo'
      };
      return this.cachedProcess;
    }

    this.gamePid = null;
    this.gameLaunched = false;

    try {
      const procs = this._listAionPids();
      if (procs.length > 0) {
        this.gamePid = procs[0].pid;
        this.gameLaunched = true;
        this.cachedProcess = {
          running: true,
          pid: procs[0].pid,
          pids: procs.map(p => p.pid),
          image: procs[0].image,
          memory: procs[0].memory
        };
      } else {
        this.cachedProcess = { running: false, pids: [] };
      }
    } catch {
      this.cachedProcess = { running: false, pids: [] };
    }

    this.lastProcessCheck = now;
    return this.cachedProcess;
  }

  async checkEmulator() {
    return {
      autonomous: true,
      managedByGame: true,
      host: this.getServerIp(),
      loginPort: this.getLoginPort(),
      gamePort: this.getGamePort()
    };
  }

  _createWorkerRecord(workerKey, sessionId = null, accountId = null) {
    return {
      key: workerKey,
      sessionId: sessionId || null,
      accountId: accountId || null,
      pid: null,
      status: 'starting',
      headless: true,
      captureWorker: null,
      inputWorker: null,
      isCapturing: false,
      pendingWaiters: [],
      lastCachedFrame: null,
      lastCachedFrameTime: 0,
      lastDaemonFrameTime: 0,
      frameSeq: 0,
      frameSeqWaiters: [],
      _pendingMouseMove: null,
      _mouseMoveFlushScheduled: false,
      createdAt: Date.now()
    };
  }

  _buildEffectiveStartCommand(profile) {
    let raw = (configManager.get('AION_BIN_START_COMMAND') || this.startCommand || '').trim();
    // Strip legacy batch prefix if present so native CreateProcess receives executable + args cleanly
    raw = raw.replace(/^set\s+PATHEXT=[^&]*&&\s*/i, '');
    raw = raw.replace(/^start\s+""\s+/i, '');
    if (!raw && profile && profile.defaultStartCommand) {
      raw = profile.defaultStartCommand;
    }
    if (!raw) {
      raw = 'bin64\\Aion.bin -ip:127.0.0.1 -port:2106 -lang:BRA -cc:2 -dss -dce -probability -multithread -webPort';
    }
    const serverIp = this.getServerIp();
    const loginPort = this.getLoginPort();
    if (serverIp) {
      if (/-ip:[^\s]+/i.test(raw)) {
        raw = raw.replace(/-ip:[^\s]+/i, `-ip:${serverIp}`);
      } else {
        raw += ` -ip:${serverIp}`;
      }
    }
    if (loginPort) {
      if (/-port:\d+/i.test(raw)) {
        raw = raw.replace(/-port:\d+/i, `-port:${loginPort}`);
      } else {
        raw += ` -port:${loginPort}`;
      }
    }
    return raw;
  }

  _adoptOrphanWorker(workerKey, pid, sessionId = null, accountId = null) {
    const w = this._createWorkerRecord(workerKey, sessionId, accountId);
    w.pid = pid;
    w.status = 'running';
    this.workers.set(workerKey, w);
    this.pidToWorkerKey.set(pid, workerKey);
    this.gamePid = pid;
    this.gameLaunched = true;
    this._ensureCaptureWorker(w);
    return w;
  }

  /**
   * Launches an isolated Aion.bin worker process for the requested sessionId (or default worker).
   */
  async launchGame(headless = true, sessionId = null, options = {}) {
    this.reloadConfig();
    const activeClientPath = this.getClientPath();
    if (!activeClientPath || !fs.existsSync(activeClientPath)) {
      return {
        success: false,
        error: 'AION_CLIENT_PATH_MISSING',
        message: 'Aion client path is not configured or directory does not exist. Please configure it in Setup Assistant.'
      };
    }

    const profile = ClientProfileDetector.detect(activeClientPath);
    const effectiveRoot = profile ? profile.rootPath : activeClientPath;
    const targetKey = sessionId || this.DEFAULT_WORKER_KEY;

    // 1. Reuse existing alive worker already assigned to this exact sessionId
    if (this.workers.has(targetKey)) {
      const existing = this.workers.get(targetKey);
      if (existing.pid && this._isPidAlive(existing.pid)) {
        if (options.accountId && !existing.accountId) existing.accountId = options.accountId;
        this._ensureCaptureWorker(existing);
        return {
          success: true,
          alreadyRunning: true,
          sessionId,
          pid: existing.pid,
          process: { running: true, pid: existing.pid, image: 'aion.bin', memory: 'Ativo' }
        };
      }
      this._cleanupWorker(targetKey, false);
    }

    // 2. If a real player session launches while an unowned pre-warmed default worker sits idle,
    // atomically transfer that default worker exclusively to this session instead of wasting 1.5GB RAM.
    if (sessionId && this.workers.has(this.DEFAULT_WORKER_KEY)) {
      const defWorker = this.workers.get(this.DEFAULT_WORKER_KEY);
      if (defWorker && defWorker.pid && this._isPidAlive(defWorker.pid)) {
        this.workers.delete(this.DEFAULT_WORKER_KEY);
        defWorker.key = sessionId;
        defWorker.sessionId = sessionId;
        defWorker.accountId = options.accountId || defWorker.accountId;
        this.workers.set(sessionId, defWorker);
        this.pidToWorkerKey.set(defWorker.pid, sessionId);
        this._ensureCaptureWorker(defWorker);
        logger.logEvent('WORKER_CLAIMED_BY_SESSION', { sessionId, pid: defWorker.pid });
        return {
          success: true,
          alreadyRunning: true,
          claimedDefaultWorker: true,
          sessionId,
          pid: defWorker.pid,
          process: { running: true, pid: defWorker.pid, image: 'aion.bin', memory: 'Ativo' }
        };
      }
      this._cleanupWorker(this.DEFAULT_WORKER_KEY, false);
    }

    // 3. When called without sessionId (Launcher Engine Start / legacy test) and workers already exist
    if (!sessionId && this.workers.size > 0) {
      const proc = this.checkProcess(true);
      if (proc.running) {
        return { success: true, alreadyRunning: true, process: proc };
      }
    }

    // 4. Coalesce concurrent launch requests for the same targetKey
    if (this.pendingLaunches.has(targetKey)) {
      return await this.pendingLaunches.get(targetKey);
    }

    // 5. Adopt an external unowned OS Aion.bin ONLY when launching default standby outside parallel tests
    if (!sessionId && this.workers.size === 0 && process.env.npm_lifecycle_event !== 'test' && process.env.NODE_ENV !== 'test') {
      const unownedProcs = this._listAionPids().filter(p => !this.pidToWorkerKey.has(p.pid));
      if (unownedProcs.length > 0) {
        const adopted = this._adoptOrphanWorker(targetKey, unownedProcs[0].pid, sessionId, options.accountId || null);
        return {
          success: true,
          alreadyRunning: true,
          sessionId,
          pid: adopted.pid,
          process: { running: true, pid: adopted.pid, image: unownedProcs[0].image, memory: unownedProcs[0].memory }
        };
      }
    }

    const launchPromise = new Promise((resolve) => {
      let launcherCmd = 'python';
      let launcherArgs = [this.launchScript, effectiveRoot];
      if (this.rustBridgeBinary && fs.existsSync(this.rustBridgeBinary)) {
        launcherCmd = this.rustBridgeBinary;
        launcherArgs = ['launch', effectiveRoot];
      }
      if (!headless) {
        launcherArgs.push('--desktop');
      }

      const effectiveStartCmd = this._buildEffectiveStartCommand(profile);
      const procChild = spawn(launcherCmd, launcherArgs, {
        cwd: effectiveRoot,
        windowsHide: true,
        env: {
          ...process.env,
          PYTHONIOENCODING: 'utf-8',
          AION_CLIENT_PATH: effectiveRoot,
          AION_BIN_START_COMMAND: effectiveStartCmd,
          DXVK_LOG_PATH: 'none'
        }
      });

      let stdoutData = '';
      let stderrData = '';

      procChild.stdout.on('data', (d) => { stdoutData += d.toString(); });
      procChild.stderr.on('data', (d) => { stderrData += d.toString(); });

      const onFinished = async (code) => {
        let spawnedPid = null;
        const match = stdoutData.match(/SUCCESS:(\d+)/);
        if (match) {
          spawnedPid = parseInt(match[1], 10);
        }

        const isFailed = code !== 0 || stdoutData.includes('FAILED:') || (!spawnedPid && !stdoutData.includes('SUCCESS:'));

        let pidAlive = spawnedPid && this._isPidAlive(spawnedPid);
        for (let attempt = 0; attempt < 3 && spawnedPid && !pidAlive; attempt++) {
          await new Promise(r => setTimeout(r, 300));
          pidAlive = this._isPidAlive(spawnedPid);
        }

        // Only if primary bridge failed completely and NO other Aion worker spawned yet, fallback
        if ((isFailed || !pidAlive) && this.workers.size === 0 && this._listAionPids().length === 0) {
          console.warn('[AionHostEngine] Primary launcher reported issue, attempting fallback execution:', stderrData || stdoutData);
          try {
            let cmdToRun = effectiveStartCmd;
            if (!cmdToRun.toLowerCase().startsWith('start ') && !cmdToRun.toLowerCase().startsWith('cmd')) {
              cmdToRun = `start "" ${cmdToRun}`;
            }
            const child = exec(`cmd /c "cd /d ${effectiveRoot} && ${cmdToRun}"`, {
              cwd: effectiveRoot,
              stdio: 'ignore'
            });
            child?.unref?.();
          } catch (spawnErr) {
            console.error('[AionHostEngine] Fallback spawn failed:', spawnErr.message);
          }

          for (let attempt = 0; attempt < 4; attempt++) {
            await new Promise(r => setTimeout(r, 400));
            const unowned = this._listAionPids().filter(p => !this.pidToWorkerKey.has(p.pid));
            if (unowned.length > 0) {
              spawnedPid = unowned[0].pid;
              pidAlive = true;
              break;
            }
          }
        }

        if (spawnedPid && pidAlive && !isFailed) {
          const worker = this._createWorkerRecord(targetKey, sessionId, options.accountId || null);
          worker.pid = spawnedPid;
          worker.status = 'running';
          worker.headless = headless;
          this.workers.set(targetKey, worker);
          this.pidToWorkerKey.set(spawnedPid, targetKey);
          if (!this.gamePid || !this._isPidAlive(this.gamePid)) {
            this.gamePid = spawnedPid;
          }
          this.gameLaunched = true;

          worker.suppressWorker = this._spawnSplashSuppressor(spawnedPid, headless);
          this._ensureCaptureWorker(worker);
          this._ensureInputWorker(worker);

          const procObj = {
            running: true,
            pid: spawnedPid,
            pids: Array.from(this.pidToWorkerKey.keys()),
            image: (profile && profile.binaryRelative) || 'aion.bin',
            memory: 'Ativo'
          };
          this.cachedProcess = procObj;
          this.lastProcessCheck = Date.now();
          logger.logEvent('GAME_STARTED', {
            clientPath: effectiveRoot,
            mode: headless ? 'HEADLESS_WEB_PORT' : 'DESKTOP_CLIENT',
            pid: spawnedPid,
            sessionId: sessionId || 'default'
          });
          resolve({
            success: true,
            launched: true,
            sessionId,
            pid: spawnedPid,
            clientPath: activeClientPath,
            process: procObj
          });
        } else {
          logger.logEvent('GAME_LAUNCH_FAILED', {
            clientPath: effectiveRoot,
            error: 'AION_PROCESS_NOT_RUNNING',
            sessionId: sessionId || 'default',
            binary: profile ? profile.binaryRelative : 'bin64\\Aion.bin'
          });
          resolve({
            success: false,
            launched: false,
            sessionId,
            error: 'AION_PROCESS_NOT_RUNNING',
            message: `Executavel do Aion (${profile ? profile.binaryRelative : 'bin64\\Aion.bin'}) nao permaneceu em execucao no sistema operacional. Verifique o caminho em Configuracoes.`,
            clientPath: activeClientPath,
            process: { running: false, pids: Array.from(this.pidToWorkerKey.keys()) }
          });
        }
      };

      procChild.on('close', onFinished);
      procChild.on('error', (err) => {
        stderrData += err.message;
        onFinished(1);
      });
    });

    this.pendingLaunches.set(targetKey, launchPromise);
    try {
      return await launchPromise;
    } finally {
      this.pendingLaunches.delete(targetKey);
    }
  }

  _spawnSplashSuppressor(pid, alreadyStartedByBridge = false) {
    // C++ aion_bridge launch already spawns a PID-scoped suppress helper when headless=true.
    // Returning null avoids doubling background aion_bridge.exe processes per launch.
    if (alreadyStartedByBridge && this.rustBridgeBinary) return null;
    if (!pid || !this.rustBridgeBinary || !fs.existsSync(this.rustBridgeBinary)) return null;
    try {
      const child = spawn(this.rustBridgeBinary, ['suppress', String(pid), '45'], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true
      });
      if (child.unref) child.unref();
      return child;
    } catch (e) {
      console.warn('[AionHostEngine] Notice starting splash suppressor:', e.message);
      return null;
    }
  }

  _ensureCaptureWorker(worker = null) {
    const target = worker || this;
    const targetPid = worker ? worker.pid : (this.gamePid || 0);
    if (worker && (!worker.pid || !this._isPidAlive(worker.pid))) {
      return null;
    }
    if (target.captureWorker && !target.captureWorker.killed && target.captureWorker.exitCode === null) {
      return target.captureWorker;
    }

    try {
      const configuredFps = parseInt(
        configManager.get('STREAM_MAX_FPS', configManager.get('AION_TARGET_FPS', configManager.get('TARGET_FPS', '120'))),
        10
      ) || 120;
      const fps = this.activeCaptureFps < configuredFps
        ? Math.max(1, Math.min(240, this.activeCaptureFps))
        : Math.max(1, Math.min(240, configuredFps));
      const quality = Math.max(10, Math.min(100, parseInt(configManager.get('FRAME_CAPTURE_QUALITY', '85'), 10) || 85));
      let captureCmd = 'python';
      let captureArgs = [this.captureScript, '--daemon', `--fps=${fps}`];
      if (this.rustBridgeBinary && fs.existsSync(this.rustBridgeBinary)) {
        captureCmd = this.rustBridgeBinary;
        captureArgs = fps === 60 ? ['capture', '--daemon', '--fps=60'] : ['capture', '--daemon', `--fps=${fps}`];
        if (quality !== 85) {
          captureArgs.push(`--quality=${quality}`);
        }
      }
      if (targetPid) {
        captureArgs.push(`--pid=${targetPid}`);
      }

      const capProc = spawn(captureCmd, captureArgs, {
        stdio: ['ignore', 'pipe', 'ignore'],
        windowsHide: true
      });
      if (capProc.unref) capProc.unref();
      if (capProc.stdout && capProc.stdout.unref) capProc.stdout.unref();

      target.captureWorker = capProc;

      let buffer = Buffer.alloc(0);
      capProc.stdout.on('data', (chunk) => {
        buffer = Buffer.concat([buffer, chunk]);
        while (buffer.length >= 4) {
          const frameLen = buffer.readUInt32BE(0);
          if (buffer.length < 4 + frameLen) {
            break;
          }
          const frameData = buffer.subarray(4, 4 + frameLen);
          if (frameData.length > 100 && frameData[0] === 0xff && frameData[1] === 0xd8) {
            this._publishFrame(Buffer.from(frameData), worker ? worker.key : null);
          }
          buffer = buffer.subarray(4 + frameLen);
        }
      });

      capProc.on('error', (err) => {
        console.warn('[AionHostEngine] Capture worker notice:', err.message);
        if (target.captureWorker === capProc) target.captureWorker = null;
      });

      capProc.on('exit', () => {
        if (target.captureWorker === capProc) target.captureWorker = null;
      });

      return capProc;
    } catch (e) {
      console.warn('[AionHostEngine] Failed to spawn capture worker:', e.message);
      return null;
    }
  }

  _resolveStreamTarget(sessionId = null) {
    if (sessionId) {
      if (this.workers.has(sessionId)) {
        return { mode: 'worker', target: this.workers.get(sessionId) };
      }
      if (this.workers.size > 0 || this.pendingLaunches.size > 0) {
        return { mode: 'isolated_unlaunched', target: null };
      }
      return { mode: 'legacy', target: this };
    }

    if (this.workers.has(this.DEFAULT_WORKER_KEY)) {
      return { mode: 'worker', target: this.workers.get(this.DEFAULT_WORKER_KEY) };
    }
    if (this.workers.size >= 1) {
      return { mode: 'worker', target: this.workers.values().next().value };
    }
    return { mode: 'legacy', target: this };
  }

  getFrameSeq(sessionId = null) {
    const resolved = this._resolveStreamTarget(sessionId);
    if (resolved.mode === 'worker') return resolved.target.frameSeq || 0;
    if (resolved.mode === 'isolated_unlaunched') return 0;
    return this.frameSeq || 0;
  }

  /**
   * Stores a freshly presented frame from the capture daemon and wakes long-poll waiters.
   * Strictly scoped to targetSessionKey when running per-session worker orchestration.
   */
  _publishFrame(frame, targetSessionKey = null) {
    if (!frame) return;
    const now = Date.now();

    if (targetSessionKey) {
      const w = this.workers.get(targetSessionKey);
      if (!w) return;
      w.lastCachedFrame = frame;
      w.lastCachedFrameTime = now;
      w.lastDaemonFrameTime = now;
      w.frameSeq = (w.frameSeq || 0) + 1;
      if (w.sessionId) {
        this.sessionFrameBuffers.set(w.sessionId, frame);
      }

      if (w.pendingWaiters && w.pendingWaiters.length > 0) {
        const pending = w.pendingWaiters;
        w.pendingWaiters = [];
        for (const waiter of pending) {
          try { waiter(frame); } catch {}
        }
      }

      const wWaiters = w.frameSeqWaiters || [];
      w.frameSeqWaiters = [];
      for (const entry of wWaiters) {
        clearTimeout(entry.timer);
        if (entry.sessionId) {
          this.sessionFrameBuffers.set(entry.sessionId, frame);
        }
        entry.resolve(frame);
      }

      // Only mirror into default preview slot if there is exactly 1 worker running
      if (this.workers.size === 1) {
        this.lastCachedFrame = frame;
        this.lastCachedFrameTime = now;
        this.lastDaemonFrameTime = now;
        this.frameSeq = w.frameSeq;
      }
      return;
    }

    // Legacy / synthetic single-stream path (when no dedicated workers exist)
    this.lastCachedFrame = frame;
    this.lastCachedFrameTime = now;
    this.lastDaemonFrameTime = now;
    this.frameSeq = (this.frameSeq || 0) + 1;

    if (this.lastActiveSessionId && !this.workers.has(this.lastActiveSessionId)) {
      this.sessionFrameBuffers.set(this.lastActiveSessionId, frame);
    }

    if (this.pendingWaiters && this.pendingWaiters.length > 0) {
      const pending = this.pendingWaiters;
      this.pendingWaiters = [];
      for (const waiter of pending) {
        try {
          waiter(frame);
        } catch (_) {}
      }
    }

    const waiters = this.frameSeqWaiters || [];
    this.frameSeqWaiters = [];
    for (const w of waiters) {
      clearTimeout(w.timer);
      if (w.sessionId) {
        this.sessionFrameBuffers.set(w.sessionId, frame);
      }
      w.resolve(frame);
    }
  }

  _isCaptureDaemonLive(worker = null) {
    const t = worker || this;
    return !!(t.captureWorker && t.captureWorker.exitCode === null &&
      t.lastDaemonFrameTime && (Date.now() - t.lastDaemonFrameTime) < 1500);
  }

  /**
   * Long-poll: resolves with the next frame newer than `sinceSeq` strictly for `sessionId`'s worker.
   * Never leaks or mirrors frames across isolated player sessions.
   */
  waitForFrame(sinceSeq, timeoutMs = 250, sessionId = null) {
    const resolved = this._resolveStreamTarget(sessionId);

    if (resolved.mode === 'isolated_unlaunched') {
      return new Promise((resolve) => {
        setTimeout(() => resolve(null), Math.min(timeoutMs, 150));
      });
    }

    if (resolved.mode === 'worker') {
      const w = resolved.target;
      this._ensureCaptureWorker(w);
      const seq = w.frameSeq || 0;
      const currentFrame = w.lastCachedFrame;

      if (currentFrame && seq > 0 && sinceSeq !== seq) {
        if (sessionId) {
          this.sessionFrameBuffers.set(sessionId, currentFrame);
        }
        return Promise.resolve(currentFrame);
      }

      return new Promise((resolve) => {
        if (!w.frameSeqWaiters) w.frameSeqWaiters = [];
        const entry = { resolve, timer: null, sessionId };
        entry.timer = setTimeout(() => {
          w.frameSeqWaiters = w.frameSeqWaiters.filter(x => x !== entry);
          resolve(null);
        }, timeoutMs);
        w.frameSeqWaiters.push(entry);

        if (!this._isCaptureDaemonLive(w)) {
          this.captureFrame(sessionId);
        }
      });
    }

    // Legacy fallback mode (zero workers allocated - preserves standalone unit tests)
    if (sessionId) {
      this.lastActiveSessionId = sessionId;
    }
    this._ensureCaptureWorker(null);
    const seq = this.frameSeq || 0;
    const currentFrame = this.lastCachedFrame;

    if (currentFrame && seq > 0 && sinceSeq !== seq) {
      if (sessionId) {
        this.sessionFrameBuffers.set(sessionId, currentFrame);
      }
      return Promise.resolve(currentFrame);
    }

    return new Promise((resolve) => {
      if (!this.frameSeqWaiters) this.frameSeqWaiters = [];
      const entry = { resolve, timer: null, sessionId };
      entry.timer = setTimeout(() => {
        this.frameSeqWaiters = this.frameSeqWaiters.filter(w => w !== entry);
        resolve(null);
      }, timeoutMs);
      this.frameSeqWaiters.push(entry);

      if (!this._isCaptureDaemonLive(null)) {
        this.captureFrame(sessionId);
      }
    });
  }

  /**
   * Captures the live frame strictly from the session's own Aion.bin worker or shared memory.
   */
  captureFrame(sessionId = null) {
    const resolved = this._resolveStreamTarget(sessionId);

    if (resolved.mode === 'isolated_unlaunched') {
      // Session has not spawned its own worker yet while sibling sessions own theirs:
      // return loading fallback rather than another player's live screen.
      return Promise.resolve(this.fallbackFrameBuffer || null);
    }

    if (resolved.mode === 'worker') {
      const w = resolved.target;
      this._ensureCaptureWorker(w);

      if (w.lastCachedFrame && this._isCaptureDaemonLive(w)) {
        if (sessionId) this.sessionFrameBuffers.set(sessionId, w.lastCachedFrame);
        return Promise.resolve(w.lastCachedFrame);
      }

      const now = Date.now();
      if (w.lastCachedFrame && (now - w.lastCachedFrameTime) < 16) {
        if (sessionId) this.sessionFrameBuffers.set(sessionId, w.lastCachedFrame);
        return Promise.resolve(w.lastCachedFrame);
      }

      return new Promise((resolve) => {
        w.pendingWaiters.push((frame) => {
          if (sessionId && frame) this.sessionFrameBuffers.set(sessionId, frame);
          resolve(frame);
        });
        if (w.isCapturing) return;
        if (!w.pid || !this._isPidAlive(w.pid)) {
          const waiters = w.pendingWaiters;
          w.pendingWaiters = [];
          for (const waiter of waiters) waiter(this.fallbackFrameBuffer || null);
          return;
        }

        w.isCapturing = true;
        const captureStartTime = Date.now();
        const pidFlag = `--pid=${w.pid}`;
        const captureCmd = (this.rustBridgeBinary && fs.existsSync(this.rustBridgeBinary))
          ? `"${this.rustBridgeBinary}" capture ${pidFlag}`
          : `python "${this.captureScript}" ${pidFlag}`;

        exec(captureCmd, {
          encoding: 'buffer',
          maxBuffer: 12 * 1024 * 1024,
          timeout: 2500
        }, (err, stdout) => {
          w.isCapturing = false;
          let validFrame = null;
          if (!err && stdout && stdout.length > 100 && stdout[0] === 0xff && stdout[1] === 0xd8) {
            validFrame = stdout;
          } else if (this.fallbackFrameBuffer) {
            validFrame = this.fallbackFrameBuffer;
          }

          if (validFrame && (!w.lastCachedFrameTime || w.lastCachedFrameTime <= captureStartTime)) {
            this._publishFrame(validFrame, w.key);
          } else {
            const frameToReturn = w.lastCachedFrame || validFrame;
            const waiters = w.pendingWaiters;
            w.pendingWaiters = [];
            for (const waiter of waiters) waiter(frameToReturn);
          }
        });
      });
    }

    // Legacy fallback path
    if (sessionId) {
      this.lastActiveSessionId = sessionId;
    }
    this._ensureCaptureWorker(null);

    if (this.lastCachedFrame && this._isCaptureDaemonLive(null)) {
      if (sessionId) {
        this.sessionFrameBuffers.set(sessionId, this.lastCachedFrame);
      }
      return Promise.resolve(this.lastCachedFrame);
    }

    const now = Date.now();
    if (this.lastCachedFrame && (now - this.lastCachedFrameTime) < 16) {
      if (sessionId) {
        this.sessionFrameBuffers.set(sessionId, this.lastCachedFrame);
      }
      return Promise.resolve(this.lastCachedFrame);
    }

    return new Promise((resolve) => {
      this.pendingWaiters.push((frame) => {
        if (sessionId && frame) {
          this.sessionFrameBuffers.set(sessionId, frame);
        }
        resolve(frame);
      });
      if (this.isCapturing) return;

      this.isCapturing = true;
      const captureStartTime = Date.now();

      const captureCmd = (this.rustBridgeBinary && fs.existsSync(this.rustBridgeBinary))
        ? `"${this.rustBridgeBinary}" capture`
        : `python "${this.captureScript}"`;

      exec(captureCmd, {
        encoding: 'buffer',
        maxBuffer: 12 * 1024 * 1024,
        timeout: 2500
      }, (err, stdout) => {
        this.isCapturing = false;
        let validFrame = null;

        if (!err && stdout && stdout.length > 100 && stdout[0] === 0xff && stdout[1] === 0xd8) {
          validFrame = stdout;
        } else if (this.fallbackFrameBuffer) {
          validFrame = this.fallbackFrameBuffer;
        }

        if (validFrame && (!this.lastCachedFrameTime || this.lastCachedFrameTime <= captureStartTime)) {
          this._publishFrame(validFrame);
        } else {
          const frameToReturn = this.lastCachedFrame || validFrame;
          const waiters = this.pendingWaiters;
          this.pendingWaiters = [];
          for (const waiter of waiters) {
            waiter(frameToReturn);
          }
        }
      });
    });
  }

  _ensureInputWorker(worker = null) {
    const target = worker || this;
    const targetPid = worker ? worker.pid : (this.gamePid || 0);
    if (worker && (!worker.pid || !this._isPidAlive(worker.pid))) {
      return null;
    }
    if (target.inputWorker && !target.inputWorker.killed && target.inputWorker.exitCode === null) {
      return target.inputWorker;
    }

    try {
      let inputCmd = 'python';
      let inputArgs = [this.inputScript, '--daemon'];
      if (this.rustBridgeBinary && fs.existsSync(this.rustBridgeBinary)) {
        inputCmd = this.rustBridgeBinary;
        inputArgs = ['input', '--daemon'];
      }
      if (targetPid) {
        inputArgs.push(`--pid=${targetPid}`);
      }

      const inpProc = spawn(inputCmd, inputArgs, {
        stdio: ['pipe', 'ignore', 'ignore'],
        windowsHide: true
      });
      if (inpProc.unref) inpProc.unref();

      target.inputWorker = inpProc;

      inpProc.on('error', (err) => {
        console.warn('[AionHostEngine] Input worker error:', err.message);
        if (target.inputWorker === inpProc) target.inputWorker = null;
      });

      inpProc.on('exit', () => {
        if (target.inputWorker === inpProc) target.inputWorker = null;
      });

      return inpProc;
    } catch (e) {
      console.warn('[AionHostEngine] Failed to spawn input daemon:', e.message);
      return null;
    }
  }

  /**
   * Intercepts a player's in-game quit/close request (Requirement 8),
   * preventing termination of other sessions' Aion.bin workers and isolating exit to the requesting session.
   */
  handleInterceptedPlayerExit(sessionId, reason = 'IN_GAME_QUIT_INTERCEPTED') {
    const targetSessionId = sessionId || this.lastActiveSessionId;
    const worker = targetSessionId ? this.workers.get(targetSessionId) : null;
    const targetPid = worker?.pid || this.gamePid;

    this.protectionMetrics.interceptedExitCount += 1;
    this.protectionMetrics.lastInterceptedSessionId = targetSessionId || 'unknown';
    this.protectionMetrics.lastInterceptedReason = reason;
    this.protectionMetrics.lastInterceptedAt = Date.now();

    logger.logEvent('SHARED_PROCESS_EXIT_INTERCEPTED', {
      sessionId: targetSessionId,
      reason,
      interceptedExitCount: this.protectionMetrics.interceptedExitCount,
      hostPidPreserved: targetPid
    });

    // Send Escape only to the requesting session's worker if present
    if (!targetSessionId || worker || this.workers.size === 0) {
      this.dispatchInput({
        type: 'keydown',
        key: 'Escape',
        code: 'Escape',
        keyCode: 27,
        sessionId: targetSessionId,
        timestamp: Date.now()
      });
      this.dispatchInput({
        type: 'keyup',
        key: 'Escape',
        code: 'Escape',
        keyCode: 27,
        sessionId: targetSessionId,
        timestamp: Date.now()
      });
    }

    let isolationResult = null;
    if (targetSessionId && typeof this.onSessionIsolatedExit === 'function') {
      isolationResult = this.onSessionIsolatedExit(targetSessionId, reason);
    }

    return {
      ok: true,
      processTerminated: false,
      hostPidPreserved: targetPid,
      isolatedSessionId: targetSessionId,
      action: 'REDIRECT_TO_LOGIN',
      interceptedExitCount: this.protectionMetrics.interceptedExitCount,
      isolationResult
    };
  }

  /**
   * Queries Version.dll's Local\AionWebPortInputState shared memory via aion_bridge status.
   */
  async querySharedMemoryProtectionStatus(ackExit = true, sessionId = null) {
    if (!this.rustBridgeBinary || !fs.existsSync(this.rustBridgeBinary)) {
      return {
        ok: true,
        sharedMemoryActive: false,
        ...this.protectionMetrics
      };
    }

    const w = sessionId ? this.workers.get(sessionId) : (this.workers.get(this.DEFAULT_WORKER_KEY) || this.workers.values().next().value);
    const pidArg = w?.pid ? `--pid=${w.pid}` : '';

    return new Promise((resolve) => {
      const args = ['status'];
      if (ackExit) args.push('--ack-exit');
      if (pidArg) args.push(pidArg);
      exec(`"${this.rustBridgeBinary}" ${args.join(' ')}`, { timeout: 3000, windowsHide: true }, (err, stdout) => {
        if (!err && stdout) {
          try {
            const parsed = JSON.parse(stdout.trim());
            if (typeof parsed.cursorShapeId === 'number') {
              this.lastNativeCursorShape = parsed.cursorShapeId;
            }
            if (typeof parsed.interceptedExitCount === 'number' && parsed.interceptedExitCount > this.protectionMetrics.interceptedExitCount) {
              this.protectionMetrics.interceptedExitCount = parsed.interceptedExitCount;
            }
            if ((parsed.returnToLoginRequested === true || parsed.returnToLoginRequested === 1) && (sessionId || parsed.activeSessionId)) {
              this.handleInterceptedPlayerExit(sessionId || parsed.activeSessionId, 'VERSION_DLL_EXIT_INTERCEPTED');
            }
            resolve({
              ok: true,
              ...this.protectionMetrics,
              ...parsed
            });
            return;
          } catch {}
        }
        resolve({
          ok: true,
          ...this.protectionMetrics
        });
      });
    });
  }

  /**
   * Triggers an immediate host frame capture, invalidating any cached frame buffer.
   */
  triggerImmediateHostFrame(sessionId = null) {
    const w = sessionId ? this.workers.get(sessionId) : null;
    if (w) {
      w.lastCachedFrameTime = 0;
    } else {
      this.lastCachedFrameTime = 0;
    }
    return this.captureFrame(sessionId);
  }

  _sendToInputWorker(eventPacket, worker = null) {
    try {
      const inpProc = this._ensureInputWorker(worker);
      if (inpProc && inpProc.stdin && inpProc.stdin.writable) {
        inpProc.stdin.write(JSON.stringify(eventPacket) + '\n');
        return true;
      }

      const payload = JSON.stringify(eventPacket);
      let fallbackCmd = 'python';
      let fallbackArgs = [this.inputScript, payload];
      if (this.rustBridgeBinary && fs.existsSync(this.rustBridgeBinary)) {
        fallbackCmd = this.rustBridgeBinary;
        fallbackArgs = ['input', payload];
      }
      if (worker && worker.pid) {
        fallbackArgs.push(`--pid=${worker.pid}`);
      }
      const proc = spawn(fallbackCmd, fallbackArgs, {
        stdio: 'ignore',
        windowsHide: true
      });
      proc.unref();
      return true;
    } catch (e) {
      console.warn('[AionHostEngine] Input dispatch error:', e.message);
      return false;
    }
  }

  dispatchInput(eventPacket) {
    if (!eventPacket || typeof eventPacket !== 'object') return false;

    const sid = eventPacket.sessionId || null;

    if (
      eventPacket.type === 'exit_game' ||
      eventPacket.type === 'quit_game' ||
      (eventPacket.type === 'keydown' && eventPacket.altKey && (eventPacket.code === 'F4' || eventPacket.key === 'F4'))
    ) {
      this.handleInterceptedPlayerExit(sid || this.lastActiveSessionId, 'PLAYER_EXIT_COMMAND_BLOCKED');
      return true;
    }

    const resolved = this._resolveStreamTarget(sid);
    if (resolved.mode === 'isolated_unlaunched') {
      // Refuse cross-leaking inputs into another player's game instance
      return false;
    }

    const target = resolved.target;
    const isWorker = resolved.mode === 'worker';
    target.lastCachedFrameTime = 0;

    if (!isWorker && sid) {
      this.lastActiveSessionId = sid;
    }

    if (eventPacket.type === 'audio_mute') {
      if (!isWorker || this.workers.size <= 1) {
        this.audioMuted = Boolean(eventPacket.muted);
      }
    }

    if (eventPacket.type === 'voice_command') {
      logger.logEvent('VOICE_COMMAND_DISPATCHED', {
        command: eventPacket.command,
        transcript: eventPacket.transcript || '',
        sessionId: sid || this.lastActiveSessionId
      });
    }

    const packetToSend = (isWorker && target.pid)
      ? { ...eventPacket, pid: target.pid }
      : eventPacket;

    // Per-worker mousemove coalescing so players never cancel sibling players' mousemoves
    if (packetToSend.type === 'mousemove') {
      target._pendingMouseMove = packetToSend;
      if (!target._mouseMoveFlushScheduled) {
        target._mouseMoveFlushScheduled = true;
        setImmediate(() => {
          target._mouseMoveFlushScheduled = false;
          const toSend = target._pendingMouseMove;
          target._pendingMouseMove = null;
          if (toSend) this._sendToInputWorker(toSend, isWorker ? target : null);
        });
      }
      return true;
    }

    if (target._pendingMouseMove) {
      this._sendToInputWorker(target._pendingMouseMove, isWorker ? target : null);
      target._pendingMouseMove = null;
    }
    return this._sendToInputWorker(packetToSend, isWorker ? target : null);
  }

  setAudioMuted(muted) {
    const sessionId = arguments.length > 1 ? arguments[1] : null;
    const targetMute = Boolean(muted);
    if (!sessionId || this.workers.size <= 1) {
      this.audioMuted = targetMute;
    }
    const packet = { type: 'audio_mute', muted: targetMute };
    if (sessionId) packet.sessionId = sessionId;
    return this.dispatchInput(packet);
  }

  async performLogin(username, password, sessionId = null) {
    if (!username || !password) {
      throw new Error('Username and password credentials are required for login.');
    }
    return new Promise((resolve) => {
      const packet = { type: 'login', username, password };
      if (sessionId) packet.sessionId = sessionId;
      this.dispatchInput(packet);
      setTimeout(() => {
        resolve({ ok: true, username, sessionId, status: 'CREDENTIALS_DISPATCHED' });
      }, 500);
    });
  }

  _cleanupWorker(workerKey, killOsProcess = true) {
    const w = this.workers.get(workerKey);
    if (!w) return false;

    if (w.suppressWorker) {
      try { w.suppressWorker.kill(); } catch {}
      w.suppressWorker = null;
    }
    if (w.inputWorker) {
      try {
        if (w.inputWorker.stdin) w.inputWorker.stdin.destroy();
        w.inputWorker.kill();
      } catch {}
      w.inputWorker = null;
    }
    if (w.captureWorker) {
      try {
        if (w.captureWorker.stdout) w.captureWorker.stdout.destroy();
        w.captureWorker.kill();
      } catch {}
      w.captureWorker = null;
    }

    if (w.pendingWaiters && w.pendingWaiters.length > 0) {
      const waiters = w.pendingWaiters;
      w.pendingWaiters = [];
      for (const fn of waiters) {
        try { fn(null); } catch {}
      }
    }
    if (w.frameSeqWaiters && w.frameSeqWaiters.length > 0) {
      const waiters = w.frameSeqWaiters;
      w.frameSeqWaiters = [];
      for (const entry of waiters) {
        clearTimeout(entry.timer);
        try { entry.resolve(null); } catch {}
      }
    }

    if (w.pid) {
      this.pidToWorkerKey.delete(w.pid);
      if (killOsProcess) {
        try {
          execSync(`taskkill /f /pid ${w.pid} /t 2>nul`, { stdio: 'ignore', windowsHide: true });
        } catch {
          try { process.kill(w.pid); } catch {}
        }
      }
    }

    this.workers.delete(workerKey);
    if (w.sessionId) {
      this.sessionFrameBuffers.delete(w.sessionId);
    }

    if (this.workers.size === 0) {
      this.gamePid = null;
      this.gameLaunched = false;
      this.cachedProcess = { running: false, pids: [] };
    } else {
      const firstRemaining = this.workers.values().next().value;
      this.gamePid = firstRemaining ? firstRemaining.pid : null;
      this.gameLaunched = Boolean(this.gamePid);
    }
    return true;
  }

  stopSessionWorker(sessionId) {
    if (!sessionId) return { ok: false, stopped: false };
    if (!this.workers.has(sessionId)) {
      this.sessionFrameBuffers.delete(sessionId);
      return { ok: true, stopped: false, sessionId };
    }
    const stopped = this._cleanupWorker(sessionId, true);
    logger.logEvent('SESSION_WORKER_STOPPED', { sessionId, stopped, remainingWorkers: this.workers.size });
    return { ok: true, stopped, sessionId, remainingWorkers: this.workers.size };
  }

  async restartGame(sessionId = null) {
    if (sessionId) {
      const existing = this.workers.get(sessionId);
      const accountId = existing?.accountId || null;
      this.stopSessionWorker(sessionId);
      await new Promise((r) => setTimeout(r, 350));
      return this.launchGame(true, sessionId, { accountId });
    }
    logger.logEvent('GAME_STOPPED', { reason: 'HOST_RESTART' });
    this.stop();

    this.lastCachedFrame = null;
    this.lastCachedFrameTime = 0;
    this.cachedProcess = { running: false, pids: [] };

    await new Promise(r => setTimeout(r, 1200));
    const launchResult = await this.launchGame();
    return {
      success: true,
      restarted: true,
      message: 'Motor de jogo reiniciado. Inicializacao ativa.',
      launchResult
    };
  }

  async requestPlayerLogout(accountId, sessionId) {
    logger.logEvent('HOST_PLAYER_LOGOUT_REQUEST', { accountId, sessionId });
    try {
      this.dispatchInput({
        type: 'logout_player',
        accountId,
        sessionId,
        graceful: true,
        saveCharacter: true
      });

      await new Promise(r => setTimeout(r, 250));
      return { ok: true, confirmed: true, accountId, sessionId };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  stop() {
    logger.logEvent('GAME_STOPPED', { reason: 'SERVER_SHUTDOWN' });
    const legacyPid = this.gamePid;
    for (const key of Array.from(this.workers.keys())) {
      this._cleanupWorker(key, true);
    }
    this.workers.clear();
    this.pidToWorkerKey.clear();
    this.pendingLaunches.clear();

    if (this.inputWorker) {
      try {
        if (this.inputWorker.stdin) this.inputWorker.stdin.destroy();
        this.inputWorker.kill();
      } catch {}
      this.inputWorker = null;
    }
    if (this.captureWorker) {
      try {
        if (this.captureWorker.stdout) this.captureWorker.stdout.destroy();
        this.captureWorker.kill();
      } catch {}
      this.captureWorker = null;
    }
    if (legacyPid && this._isPidAlive(legacyPid)) {
      try {
        execSync(`taskkill /f /pid ${legacyPid} /t 2>nul`, { stdio: 'ignore', windowsHide: true });
      } catch {
        try { process.kill(legacyPid); } catch {}
      }
    }
    this.gameLaunched = false;
    this.gamePid = null;
    this.cachedProcess = { running: false, pids: [] };
  }

  getWorkersSummary() {
    const out = [];
    for (const w of this.workers.values()) {
      const alive = !!(w.pid && this._isPidAlive(w.pid));
      out.push({
        key: w.key,
        sessionId: w.sessionId,
        accountId: w.accountId,
        pid: w.pid,
        alive,
        status: alive ? 'running' : 'stopped',
        frameSeq: w.frameSeq || 0,
        hasFrame: Boolean(w.lastCachedFrame),
        lastFrameAt: w.lastFrameAt || w.lastCachedFrameTime || 0,
        uptimeMs: Date.now() - w.createdAt
      });
    }
    return out;
  }

  async getStatus(sessionId = null) {
    this.reloadConfig();
    const clientPath = this.getClientPath();
    const profile = ClientProfileDetector.detect(clientPath);
    const proc = this.checkProcess();
    const emulator = await this.checkEmulator();
    const workersSummary = this.getWorkersSummary();
    const sessionWorker = sessionId ? this.workers.get(sessionId) : null;
    const port = configManager.get('PORT', '3000');

    return {
      ok: true,
      mode: 'HOST_GAME_ENGINE_WEB_PORT',
      clientPath,
      clientProfile: profile ? {
        version: profile.version,
        name: profile.name,
        shortName: profile.shortName,
        binaryRelative: profile.binaryRelative,
        is64Bit: profile.is64Bit,
        hasVersionDll: profile.hasVersionDll,
        hasDxvk: profile.hasDxvk
      } : null,
      process: proc,
      workers: workersSummary,
      workerCount: workersSummary.length,
      sessionWorkerRunning: Boolean(sessionWorker && sessionWorker.pid && this._isPidAlive(sessionWorker.pid)),
      sessionPid: sessionWorker?.pid || null,
      processProtection: this.protectionMetrics,
      emulator,
      dualPlayable: {
        browser: `http://localhost:${port}`,
        nativeWindows: profile ? profile.binaryRelative : 'bin64\\Aion.bin'
      },
      renderBackends: ['WebGPU', 'WebGL 2'],
      streaming: 'Model A Hybrid Per-Session Isolated Cloud Worker Streaming'
    };
  }
}

export const aionHostEngine = new AionHostEngine();
export default aionHostEngine;
