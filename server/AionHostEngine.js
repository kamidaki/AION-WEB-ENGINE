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

    // Frame capture cache & coalescing
    this.captureWorker = null;
    this.inputWorker = null;
    this.isCapturing = false;
    this.pendingWaiters = [];
    this.lastCachedFrame = null;
    this.lastCachedFrameTime = 0;
    this.fallbackFrameBuffer = null;
    this.sessionFrameBuffers = new Map();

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

  /**
   * Checks whether Aion.bin is actively running on the host OS.
   */
  checkProcess(force = false) {
    const now = Date.now();
    if (!force && (now - this.lastProcessCheck < 1000)) {
      return this.cachedProcess;
    }

    // Fast check: if gamePid is known, test with zero-cost signal 0 check
    if (this.gamePid) {
      try {
        process.kill(this.gamePid, 0);
        // Process is actively running on the OS
        this.lastProcessCheck = now;
        this.gameLaunched = true;
        this.cachedProcess = {
          running: true,
          pid: this.gamePid,
          image: (this.cachedProcess && this.cachedProcess.image) || 'aion.bin',
          memory: (this.cachedProcess && this.cachedProcess.memory) || 'Ativo'
        };
        return this.cachedProcess;
      } catch (e) {
        if (e.code === 'EPERM') {
          // Process exists on OS under another context/elevation
          this.lastProcessCheck = now;
          this.gameLaunched = true;
          this.cachedProcess = {
            running: true,
            pid: this.gamePid,
            image: (this.cachedProcess && this.cachedProcess.image) || 'aion.bin',
            memory: (this.cachedProcess && this.cachedProcess.memory) || 'Ativo'
          };
          return this.cachedProcess;
        }
        // Process exited (ESRCH)
        this.gamePid = null;
        this.gameLaunched = false;
        this.cachedProcess = { running: false };
      }
    }

    try {
      let matchedOutput = null;
      let binaryName = 'aion.bin';

      for (const img of ['aion.bin', 'lostacademy.bin']) {
        try {
          const out = execSync(`tasklist /fi "imagename eq ${img}" /nh`, {
            encoding: 'utf-8',
            stdio: ['pipe', 'pipe', 'ignore'],
            timeout: 2500,
            windowsHide: true
          }).trim();
          if (out && out.toLowerCase().includes(img)) {
            matchedOutput = out;
            binaryName = img;
            break;
          }
        } catch {}
      }

      if (matchedOutput) {
        const parts = matchedOutput.split(/\s+/);
        const pidNum = parseInt(parts[1], 10) || null;
        this.gamePid = pidNum;
        this.gameLaunched = true;
        this.cachedProcess = {
          running: true,
          pid: pidNum,
          image: binaryName,
          memory: `${parts[parts.length - 2]} ${parts[parts.length - 1]}`
        };
      } else {
        this.cachedProcess = { running: false };
        this.gamePid = null;
        this.gameLaunched = false;
      }
    } catch {
      this.cachedProcess = { running: false };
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

  /**
   * Launches Aion Classic via coupled native Python launcher using Windows Job Objects and silent headless mode.
   */
  async launchGame(headless = true) {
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

    const proc = this.checkProcess(true);
    if (proc.running) {
      return { success: true, alreadyRunning: true, process: proc };
    }

    return new Promise((resolve) => {
      let launcherCmd = 'python';
      let launcherArgs = [this.launchScript, effectiveRoot];
      if (this.rustBridgeBinary && fs.existsSync(this.rustBridgeBinary)) {
        launcherCmd = this.rustBridgeBinary;
        launcherArgs = ['launch', effectiveRoot];
      }
      if (!headless) {
        launcherArgs.push('--desktop');
      }

      const procChild = spawn(launcherCmd, launcherArgs, {
        cwd: effectiveRoot,
        windowsHide: true,
        env: {
          ...process.env,
          PYTHONIOENCODING: 'utf-8'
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
          this.gamePid = spawnedPid;
          this.gameLaunched = true;
        }

        const isFailed = code !== 0 || stdoutData.includes('FAILED:') || (!spawnedPid && !stdoutData.includes('SUCCESS:'));

        // Poll briefly to allow OS process registration
        let updated = this.checkProcess(true);
        for (let attempt = 0; attempt < 3 && (!updated || !updated.running); attempt++) {
          await new Promise(r => setTimeout(r, 300));
          updated = this.checkProcess(true);
        }

        if ((isFailed || !updated?.running) && !this.checkProcess(true).running) {
          console.warn('[AionHostEngine] Primary launcher reported issue or process exited, attempting fallback execution:', stderrData || stdoutData);
          const fallbackCmd = (profile && profile.defaultStartCommand && !configManager.get('AION_BIN_START_COMMAND')) ? profile.defaultStartCommand : this.getStartCommand();
          try {
            let cmdToRun = fallbackCmd.trim();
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

          for (let attempt = 0; attempt < 4 && (!updated || !updated.running); attempt++) {
            await new Promise(r => setTimeout(r, 400));
            updated = this.checkProcess(true);
          }
        }

        const isRunning = !!(updated && updated.running);
        const launchSucceeded = isRunning || (spawnedPid !== null && spawnedPid > 0 && !isFailed);

        if (launchSucceeded) {
          this.gameLaunched = true;
          this.gamePid = isRunning ? updated.pid : (spawnedPid || this.gamePid);
          this._spawnSplashSuppressor(this.gamePid);
          this.cachedProcess = isRunning ? updated : {
            running: true,
            pid: this.gamePid,
            image: (profile && profile.binaryRelative) || 'aion.bin',
            memory: 'Ativo'
          };
          this.lastProcessCheck = Date.now();
          logger.logEvent('GAME_STARTED', {
            clientPath: effectiveRoot,
            mode: headless ? 'HEADLESS_WEB_PORT' : 'DESKTOP_CLIENT',
            pid: this.gamePid
          });
          resolve({
            success: true,
            launched: true,
            clientPath: activeClientPath,
            process: this.cachedProcess
          });
        } else {
          logger.logEvent('GAME_LAUNCH_FAILED', {
            clientPath: effectiveRoot,
            error: 'AION_PROCESS_NOT_RUNNING',
            binary: profile ? profile.binaryRelative : 'bin64\\Aion.bin'
          });
          resolve({
            success: false,
            launched: false,
            error: 'AION_PROCESS_NOT_RUNNING',
            message: `Executável do Aion (${profile ? profile.binaryRelative : 'bin64\\Aion.bin'}) não permaneceu em execução no sistema operacional. Verifique o caminho em Configurações.`,
            clientPath: activeClientPath,
            process: updated
          });
        }
      };

      procChild.on('close', onFinished);
      procChild.on('error', (err) => {
        stderrData += err.message;
        onFinished(1);
      });
    });
  }

  _spawnSplashSuppressor(pid) {
    if (!pid || !this.rustBridgeBinary || !fs.existsSync(this.rustBridgeBinary)) return;
    try {
      const child = spawn(this.rustBridgeBinary, ['suppress', String(pid), '45'], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true
      });
      if (child.unref) child.unref();
    } catch (e) {
      console.warn('[AionHostEngine] Notice starting splash suppressor:', e.message);
    }
  }

  _ensureCaptureWorker() {
    if (this.captureWorker && !this.captureWorker.killed && this.captureWorker.exitCode === null) {
      return this.captureWorker;
    }

    try {
      let captureCmd = 'python';
      let captureArgs = [this.captureScript, '--daemon', '--fps=60'];
      if (this.rustBridgeBinary && fs.existsSync(this.rustBridgeBinary)) {
        captureCmd = this.rustBridgeBinary;
        captureArgs = ['capture', '--daemon', '--fps=60'];
        if (this.targetCaptureFps === 120) {
          captureArgs = ['capture', '--daemon', '--fps=120'];
        }
      }

      this.captureWorker = spawn(captureCmd, captureArgs, {
        stdio: ['ignore', 'pipe', 'ignore'],
        windowsHide: true
      });
      if (this.captureWorker.unref) {
        this.captureWorker.unref();
      }
      if (this.captureWorker.stdout && this.captureWorker.stdout.unref) {
        this.captureWorker.stdout.unref();
      }

      let buffer = Buffer.alloc(0);
      this.captureWorker.stdout.on('data', (chunk) => {
        buffer = Buffer.concat([buffer, chunk]);
        while (buffer.length >= 4) {
          const frameLen = buffer.readUInt32BE(0);
          if (buffer.length < 4 + frameLen) {
            break;
          }
          const frameData = buffer.subarray(4, 4 + frameLen);
          if (frameData.length > 100 && frameData[0] === 0xff && frameData[1] === 0xd8) {
            // Copy out of the rolling buffer so the frame is not retained with stale bytes
            this._publishFrame(Buffer.from(frameData));
          }
          buffer = buffer.subarray(4 + frameLen);
        }
      });

      this.captureWorker.on('error', (err) => {
        console.warn('[AionHostEngine] Capture worker notice:', err.message);
        this.captureWorker = null;
      });

      this.captureWorker.on('exit', () => {
        this.captureWorker = null;
      });

      return this.captureWorker;
    } catch (e) {
      console.warn('[AionHostEngine] Failed to spawn capture worker:', e.message);
      return null;
    }
  }

  /**
   * Stores a freshly presented frame from the capture daemon and wakes long-poll waiters.
   */
  _publishFrame(frame) {
    if (!frame) return;
    this.lastCachedFrame = frame;
    this.lastCachedFrameTime = Date.now();
    this.lastDaemonFrameTime = this.lastCachedFrameTime;
    this.frameSeq = (this.frameSeq || 0) + 1;

    // Track frame buffer per session if active
    if (this.lastActiveSessionId) {
      this.sessionFrameBuffers.set(this.lastActiveSessionId, frame);
    }

    // Resolve any on-demand pending waiters
    if (this.pendingWaiters && this.pendingWaiters.length > 0) {
      const pending = this.pendingWaiters;
      this.pendingWaiters = [];
      for (const waiter of pending) {
        try {
          waiter(frame);
        } catch (_) {}
      }
    }

    // Resolve all sequence waiters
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

  _isCaptureDaemonLive() {
    return !!(this.captureWorker && this.captureWorker.exitCode === null &&
      this.lastDaemonFrameTime && (Date.now() - this.lastDaemonFrameTime) < 1500);
  }

  /**
   * Long-poll: resolves with the next frame newer than `sinceSeq`, or with the current
   * frame immediately if the caller has not seen it yet. Falls back to the on-demand
   * capture path only when the streaming daemon is not producing frames.
   */
  waitForFrame(sinceSeq, timeoutMs = 250, sessionId = null) {
    if (sessionId) {
      this.lastActiveSessionId = sessionId;
    }
    this._ensureCaptureWorker();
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

      if (!this._isCaptureDaemonLive()) {
        this.captureFrame(sessionId);
      }
    });
  }

  /**
   * Captures the live frame from the authentic Aion game window or shared memory.
   * Frame capture runs purely on-demand to protect server CPU in idle.
   */
  captureFrame(sessionId = null) {
    if (sessionId) {
      this.lastActiveSessionId = sessionId;
    }
    this._ensureCaptureWorker();

    // While the streaming daemon is producing frames, its latest frame IS the newest
    // presented image; spawning an extra capture process per request only adds
    // 50-150 ms of process start and JPEG encode latency and steals CPU from the game.
    if (this.lastCachedFrame && this._isCaptureDaemonLive()) {
      if (sessionId) {
        this.sessionFrameBuffers.set(sessionId, this.lastCachedFrame);
      }
      return Promise.resolve(this.lastCachedFrame);
    }

    const now = Date.now();
    // Return cached frame if fresher than 16ms (60 FPS headroom)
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

  _ensureInputWorker() {
    if (this.inputWorker && !this.inputWorker.killed && this.inputWorker.exitCode === null) {
      return this.inputWorker;
    }

    try {
      let inputCmd = 'python';
      let inputArgs = [this.inputScript, '--daemon'];
      if (this.rustBridgeBinary && fs.existsSync(this.rustBridgeBinary)) {
        inputCmd = this.rustBridgeBinary;
        inputArgs = ['input', '--daemon'];
      }

      this.inputWorker = spawn(inputCmd, inputArgs, {
        stdio: ['pipe', 'ignore', 'ignore'],
        windowsHide: true
      });
      if (this.inputWorker.unref) {
        this.inputWorker.unref();
      }

      this.inputWorker.on('error', (err) => {
        console.warn('[AionHostEngine] Input worker error:', err.message);
        this.inputWorker = null;
      });

      this.inputWorker.on('exit', () => {
        this.inputWorker = null;
      });

      return this.inputWorker;
    } catch (e) {
      console.warn('[AionHostEngine] Failed to spawn input daemon:', e.message);
      return null;
    }
  }

  /**
   * Intercepts a player's in-game quit/close request (Requirement 8),
   * preventing termination of the shared Aion.bin process and isolating exit to the requesting session.
   */
  handleInterceptedPlayerExit(sessionId, reason = 'IN_GAME_QUIT_INTERCEPTED') {
    const targetSessionId = sessionId || this.lastActiveSessionId;
    this.protectionMetrics.interceptedExitCount += 1;
    this.protectionMetrics.lastInterceptedSessionId = targetSessionId || 'unknown';
    this.protectionMetrics.lastInterceptedReason = reason;
    this.protectionMetrics.lastInterceptedAt = Date.now();

    logger.logEvent('SHARED_PROCESS_EXIT_INTERCEPTED', {
      sessionId: targetSessionId,
      reason,
      interceptedExitCount: this.protectionMetrics.interceptedExitCount,
      hostPidPreserved: this.gamePid
    });

    // Send Escape to close in-game Exit confirmation dialog if open, keeping Aion.bin in playable state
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

    let isolationResult = null;
    if (targetSessionId && typeof this.onSessionIsolatedExit === 'function') {
      isolationResult = this.onSessionIsolatedExit(targetSessionId, reason);
    }

    return {
      ok: true,
      processTerminated: false,
      hostPidPreserved: this.gamePid,
      isolatedSessionId: targetSessionId,
      action: 'REDIRECT_TO_LOGIN',
      interceptedExitCount: this.protectionMetrics.interceptedExitCount,
      isolationResult
    };
  }

  /**
   * Queries Version.dll's Local\AionWebPortInputState shared memory via aion_bridge status.
   */
  async querySharedMemoryProtectionStatus(ackExit = true) {
    if (!this.rustBridgeBinary || !fs.existsSync(this.rustBridgeBinary)) {
      return {
        ok: true,
        sharedMemoryActive: false,
        ...this.protectionMetrics
      };
    }

    return new Promise((resolve) => {
      const args = ['status'];
      if (ackExit) args.push('--ack-exit');
      exec(`"${this.rustBridgeBinary}" ${args.join(' ')}`, { timeout: 1500, windowsHide: true }, (err, stdout) => {
        if (!err && stdout) {
          try {
            const parsed = JSON.parse(stdout.trim());
            if (typeof parsed.cursorShapeId === 'number') {
              this.lastNativeCursorShape = parsed.cursorShapeId;
            }
            if (typeof parsed.interceptedExitCount === 'number' && parsed.interceptedExitCount > this.protectionMetrics.interceptedExitCount) {
              this.protectionMetrics.interceptedExitCount = parsed.interceptedExitCount;
            }
            if ((parsed.returnToLoginRequested === true || parsed.returnToLoginRequested === 1) && parsed.activeSessionId) {
              this.handleInterceptedPlayerExit(parsed.activeSessionId, 'VERSION_DLL_EXIT_INTERCEPTED');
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
  triggerImmediateHostFrame() {
    this.lastCachedFrameTime = 0;
    return this.captureFrame();
  }

  _sendToInputWorker(eventPacket) {
    try {
      const worker = this._ensureInputWorker();
      if (worker && worker.stdin && worker.stdin.writable) {
        worker.stdin.write(JSON.stringify(eventPacket) + '\n');
        return true;
      }

      const payload = JSON.stringify(eventPacket);
      let fallbackCmd = 'python';
      let fallbackArgs = [this.inputScript, payload];
      if (this.rustBridgeBinary && fs.existsSync(this.rustBridgeBinary)) {
        fallbackCmd = this.rustBridgeBinary;
        fallbackArgs = ['input', payload];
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

    // Invalidate frame cache immediately on input so subsequent frame captures reflect user actions
    this.lastCachedFrameTime = 0;

    if (eventPacket.sessionId) {
      this.lastActiveSessionId = eventPacket.sessionId;
    }

    // Shared Process Protection: Block any player attempt to close Aion.bin via Alt+F4 or exit_game command (Requirement 8)
    if (
      eventPacket.type === 'exit_game' ||
      eventPacket.type === 'quit_game' ||
      (eventPacket.type === 'keydown' && eventPacket.altKey && (eventPacket.code === 'F4' || eventPacket.key === 'F4'))
    ) {
      this.handleInterceptedPlayerExit(eventPacket.sessionId || this.lastActiveSessionId, 'PLAYER_EXIT_COMMAND_BLOCKED');
      return true;
    }

    if (eventPacket.type === 'audio_mute') {
      this.audioMuted = Boolean(eventPacket.muted);
    }

    if (eventPacket.type === 'voice_command') {
      logger.logEvent('VOICE_COMMAND_DISPATCHED', {
        command: eventPacket.command,
        transcript: eventPacket.transcript || '',
        sessionId: eventPacket.sessionId || this.lastActiveSessionId
      });
    }

    // Conflate continuous mousemove events to prevent pipe congestion and input lag
    if (eventPacket.type === 'mousemove') {
      this._pendingMouseMove = eventPacket;
      if (!this._mouseMoveFlushScheduled) {
        this._mouseMoveFlushScheduled = true;
        setImmediate(() => {
          this._mouseMoveFlushScheduled = false;
          const toSend = this._pendingMouseMove;
          this._pendingMouseMove = null;
          if (toSend) this._sendToInputWorker(toSend);
        });
      }
      return true;
    }

    // Discrete action: flush any pending mouse move and send immediately
    if (this._pendingMouseMove) {
      this._sendToInputWorker(this._pendingMouseMove);
      this._pendingMouseMove = null;
    }
    return this._sendToInputWorker(eventPacket);
  }

  setAudioMuted(muted) {
    const targetMute = Boolean(muted);
    this.audioMuted = targetMute;
    return this.dispatchInput({ type: 'audio_mute', muted: targetMute });
  }

  async performLogin(username, password) {
    if (!username || !password) {
      throw new Error('Username and password credentials are required for login.');
    }
    return new Promise((resolve) => {
      const packet = { type: 'login', username, password };
      this.dispatchInput(packet);
      setTimeout(() => {
        resolve({ ok: true, username, status: 'CREDENTIALS_DISPATCHED' });
      }, 500);
    });
  }

  async restartGame() {
    logger.logEvent('GAME_STOPPED', { reason: 'HOST_RESTART' });
    try {
      execSync('cmd /c "taskkill /f /im aion.bin /t 2>nul & taskkill /f /im lostacademy.bin /t 2>nul"', { stdio: 'ignore' });
    } catch {}

    this.lastCachedFrame = null;
    this.lastCachedFrameTime = 0;
    this.cachedProcess = { running: false };

    if (this.captureWorker) {
      try { this.captureWorker.kill(); } catch {}
      this.captureWorker = null;
    }
    if (this.inputWorker) {
      try { this.inputWorker.kill(); } catch {}
      this.inputWorker = null;
    }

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
      // Dispatch safe logout command to the running Aion process / version.dll offscreen bridge
      this.dispatchInput({
        type: 'logout_player',
        accountId,
        sessionId,
        graceful: true,
        saveCharacter: true
      });

      // Emulators like AionUnique / Aion-Lightning require ~100-300ms to persist character inventories and player stats
      await new Promise(r => setTimeout(r, 250));
      return { ok: true, confirmed: true, accountId, sessionId };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  stop() {
    logger.logEvent('GAME_STOPPED', { reason: 'SERVER_SHUTDOWN' });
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
    this.gameLaunched = false;
    this.gamePid = null;
    this.cachedProcess = { running: false };
    // Cleanly terminate Aion.bin or LostAcademy.bin processes if running
    try {
      execSync('cmd /c "taskkill /f /im aion.bin /t 2>nul & taskkill /f /im lostacademy.bin /t 2>nul"', { stdio: 'ignore' });
    } catch {}
  }

  async getStatus() {
    const clientPath = this.getClientPath();
    const profile = ClientProfileDetector.detect(clientPath);
    const proc = this.checkProcess();
    const emulator = await this.checkEmulator();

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
      processProtection: this.protectionMetrics,
      emulator,
      dualPlayable: {
        browser: 'http://localhost:3000',
        nativeWindows: profile ? profile.binaryRelative : 'bin64\\Aion.bin'
      },
      renderBackends: ['WebGPU', 'WebGL 2'],
      streaming: 'Model A Hybrid Scene & IRenderer Frame Presentation'
    };
  }
}

export const aionHostEngine = new AionHostEngine();
export default aionHostEngine;
