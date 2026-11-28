// server/AppDataManager.js
// AION WEB PORT — Universal AppData Storage & Lifecycle Isolation
// AION WEB ENGINE — Persistent Cache & Config Governance

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export class AppDataManager {
  constructor(appName = 'AionClassicBrowserPort') {
    this.appName = appName;
    this.baseDir = this._resolveAppDataRoot();
    this.paths = {
      root: this.baseDir,
      webView: path.join(this.baseDir, 'WebView'),
      cache: path.join(this.baseDir, 'Cache'),
      temp: path.join(this.baseDir, 'Temp'),
      logs: path.join(this.baseDir, 'Logs'),
      sessions: path.join(this.baseDir, 'Sessions'),
      runtime: path.join(this.baseDir, 'Runtime'),
      updates: path.join(this.baseDir, 'Updates'),
      state: path.join(this.baseDir, 'State'),
    };

    this.ensureStructure();
  }

  _resolveAppDataRoot() {
    // Official Windows API path resolution: %LOCALAPPDATA%
    const localAppData = process.env.LOCALAPPDATA;
    if (localAppData && fs.existsSync(localAppData)) {
      return path.join(localAppData, this.appName);
    }

    // Windows standard fallback if LOCALAPPDATA environment variable is missing
    const homeDir = os.homedir();
    const winDefault = path.join(homeDir, 'AppData', 'Local', this.appName);
    if (process.platform === 'win32') {
      return winDefault;
    }

    // Portable fallback for POSIX environments (CI / Linux tests)
    return path.join(homeDir, `.${this.appName.toLowerCase()}`);
  }

  ensureStructure() {
    for (const [key, dirPath] of Object.entries(this.paths)) {
      try {
        if (!fs.existsSync(dirPath)) {
          fs.mkdirSync(dirPath, { recursive: true });
        }
      } catch (err) {
        console.warn(`[AppDataManager] Notice creating directory ${key} (${dirPath}):`, err.message);
      }
    }
  }

  /**
   * Safe startup cleanup (Requirement 1.3):
   * Higieniza apenas caches descartáveis e temporários da execução anterior.
   * NUNCA apaga dados persistentes (Cookies/Credenciais, Sessões, State, Preferences, Updates).
   */
  cleanupOnStartup() {
    this.ensureStructure();

    // 1. Clean disposable Temp files
    this._cleanDirectoryContents(this.paths.temp, false);

    // 2. Clean disposable Cache files (discardable caches only)
    this._cleanDirectoryContents(this.paths.cache, false);

    // 3. Clean discardable WebView GPU / Shader / Code Cache if existing
    const webViewDiscardable = [
      path.join(this.paths.webView, 'Cache'),
      path.join(this.paths.webView, 'Code Cache'),
      path.join(this.paths.webView, 'GPUCache')
    ];

    for (const dir of webViewDiscardable) {
      if (fs.existsSync(dir)) {
        this._cleanDirectoryContents(dir, true);
      }
    }
  }

  _cleanDirectoryContents(dirPath, removeEmptySubdirs = false) {
    if (!fs.existsSync(dirPath)) return;
    try {
      const entries = fs.readdirSync(dirPath, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = path.join(dirPath, entry.name);
        try {
          if (entry.isDirectory()) {
            this._cleanDirectoryContents(fullPath, true);
            if (removeEmptySubdirs) {
              try { fs.rmdirSync(fullPath); } catch {}
            }
          } else {
            // Unlink individual file safely (skip if in use by another process)
            try {
              fs.unlinkSync(fullPath);
            } catch (fileErr) {
              // File is in use or locked - ignore safely to avoid corruption
            }
          }
        } catch {}
      }
    } catch {}
  }

  getPath(name) {
    return this.paths[name] || path.join(this.baseDir, name);
  }

  getLogFilePath(filename = 'aion_web_port.log') {
    return path.join(this.paths.logs, filename);
  }
}

export const appDataManager = new AppDataManager();
export default appDataManager;
