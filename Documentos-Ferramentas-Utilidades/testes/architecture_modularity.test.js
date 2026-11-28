// Documentos-Ferramentas-Utilidades/testes/architecture_modularity.test.js
// Permanent architectural quality gate: zero circular imports, zero broken JS/CSS imports,
// zero >1,000-line monolithic source files, zero emojis across all backend/frontend modules,
// and intact public facade contracts.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const ROOT_DIR = path.join(REPO_ROOT, 'Código Fonte - Aion Web Port');

function walkFiles(dir, exts, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'target' || e.name === '.git' || e.name === 'wasm') {
      // Only skip binary frontend/wasm directory (Emscripten output), NEVER frontend/js/wasm
      if (e.name === 'wasm' && path.basename(dir) === 'frontend') continue;
      if (e.name !== 'wasm') continue;
    }
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkFiles(p, exts, acc);
    else if (exts.some(ext => e.name.endsWith(ext))) acc.push(p);
  }
  return acc;
}

test('Architectural Modularity & Clean Dependency Graph Guard', async (t) => {
  const jsFiles = [
    ...walkFiles(path.join(ROOT_DIR, 'backend'), ['.js']),
    ...walkFiles(path.join(ROOT_DIR, 'frontend'), ['.js'])
  ];
  const cssFiles = walkFiles(path.join(ROOT_DIR, 'frontend'), ['.css']);

  await t.test('1. Zero broken relative JS/CSS imports and zero circular dependencies', () => {
    const graph = new Map();
    const brokenJs = [];

    for (const f of jsFiles) {
      const src = fs.readFileSync(f, 'utf-8');
      const deps = [];
      const re = /(?:import|export)\s+(?:[^'"`]*?\s+from\s+)?['"](\.[^'"]+)['"]/g;
      let m;
      while ((m = re.exec(src)) !== null) {
        const clean = m[1].split('?')[0];
        const resolved = path.resolve(path.dirname(f), clean);
        if (!fs.existsSync(resolved)) {
          brokenJs.push(`${path.relative(ROOT_DIR, f)} -> ${m[1]}`);
        } else {
          deps.push(resolved);
        }
      }
      graph.set(f, deps);
    }
    assert.deepEqual(brokenJs, [], `Broken JS imports detected: ${brokenJs.join(', ')}`);

    const brokenCss = [];
    for (const cf of cssFiles) {
      const src = fs.readFileSync(cf, 'utf-8');
      const re = /@import\s+url\(['"]([^'"]+)['"]\)/g;
      let m;
      while ((m = re.exec(src)) !== null) {
        const resolved = path.resolve(path.dirname(cf), m[1]);
        if (!fs.existsSync(resolved)) {
          brokenCss.push(`${path.relative(ROOT_DIR, cf)} -> ${m[1]}`);
        }
      }
    }
    assert.deepEqual(brokenCss, [], `Broken CSS @import detected: ${brokenCss.join(', ')}`);

    const state = new Map();
    const cycles = [];
    const dfs = (node, stack) => {
      state.set(node, 1);
      stack.push(node);
      for (const nxt of (graph.get(node) || [])) {
        const st = state.get(nxt) || 0;
        if (st === 1) {
          const idx = stack.indexOf(nxt);
          cycles.push(stack.slice(idx).concat(nxt).map(x => path.relative(ROOT_DIR, x)).join(' -> '));
        } else if (st === 0) {
          dfs(nxt, stack);
        }
      }
      stack.pop();
      state.set(node, 2);
    };
    for (const f of jsFiles) {
      if (!state.get(f)) dfs(f, []);
    }
    assert.deepEqual(cycles, [], `Circular JS dependencies detected: ${cycles.join(' | ')}`);
  });

  await t.test('2. Zero monolithic (>1,000-line) JS or CSS source files across backend and frontend', () => {
    const oversized = [];
    for (const f of [...jsFiles, ...cssFiles]) {
      const lineCount = fs.readFileSync(f, 'utf-8').split(/\r?\n/).length;
      if (lineCount > 1000) {
        oversized.push(`${path.relative(ROOT_DIR, f)} (${lineCount} lines)`);
      }
    }
    assert.deepEqual(oversized, [], `Monolithic files >1000 lines remain: ${oversized.join(', ')}`);
  });

  await t.test('3. Zero emojis across all modularized backend and frontend JS/CSS files', () => {
    const emojiRe = /[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F700}-\u{1F77F}\u{1F780}-\u{1F7FF}\u{1F800}-\u{1F8FF}\u{1F900}-\u{1F9FF}\u{1FA00}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;
    const violations = [];
    for (const f of [...jsFiles, ...cssFiles]) {
      const text = fs.readFileSync(f, 'utf-8');
      const m = emojiRe.exec(text);
      if (m) violations.push(`${path.relative(ROOT_DIR, f)}: ${m[0]}`);
    }
    assert.deepEqual(violations, [], `Emojis found in modular source files: ${violations.join(', ')}`);
  });

  await t.test('4. Backend and Frontend facade public exports remain 100% preserved', async () => {
    const serverMod = await import('../../Código Fonte - Aion Web Port/backend/server.js');
    for (const sym of [
      'default', 'sessionManager', 'ServerState', 'isAdmissionsLocked', 'setAdmissionsLocked',
      'getServerState', 'setServerState', 'getProcessCpuPercent', 'getNetworkTelemetry',
      'MEMORY_CACHE', 'aionTcpProxy', 'getLanIpAddress', 'startMdnsResponder', 'startServerWithAutoPort'
    ]) {
      assert.ok(serverMod[sym] !== undefined, `backend/server.js must preserve export "${sym}"`);
    }

    const vfsMod = await import('../../Código Fonte - Aion Web Port/backend/ClientVfsService.js');
    for (const sym of [
      'IGNORED_VFS_DIRS', 'IGNORED_PAK_FILES', 'decodeSystemCfgBuffer', 'parseSystemCfgBuffer',
      'parseSystemOptionGraphicsBuffer', 'parseAionGraOpDeckBuffer', 'parseScRenewBuffer',
      'computePakMountMeta', 'ClientVfsService', 'clientVfsService', 'default'
    ]) {
      assert.ok(vfsMod[sym] !== undefined, `backend/ClientVfsService.js must preserve export "${sym}"`);
    }

    const uiMod = await import('../../Código Fonte - Aion Web Port/frontend/js/ui/CryUiRenderer.js');
    for (const sym of [
      'CryUiRenderer', 'LAST_CHAR_STORAGE_KEY', 'CLASS_SKILL_VIDEO_PREFIX', 'getClassSkillVideos',
      'resolveClassSymbolState', 'resolveServerStatusSkinName', 'packRgbBytesToAionColor',
      'aionColorToCssHex', 'shuffleKeypadDigits'
    ]) {
      assert.ok(uiMod[sym] !== undefined, `CryUiRenderer.js must preserve export "${sym}"`);
    }
  });

  await t.test('5. Engine C++20/CMake modularity: zero loose root src files, zero >1,000-line units, zero emojis', () => {
    const engineRoot = path.join(ROOT_DIR, 'engine');
    const engineSrcRoot = path.join(engineRoot, 'src');
    const looseRootSrc = fs.readdirSync(engineSrcRoot, { withFileTypes: true })
      .filter(e => e.isFile())
      .map(e => e.name);
    assert.deepEqual(looseRootSrc, [], `Loose files in engine/src/ root: ${looseRootSrc.join(', ')}`);

    const engineFiles = [
      path.join(engineRoot, 'CMakeLists.txt'),
      ...walkFiles(path.join(engineRoot, 'cmake'), ['.cmake']),
      ...walkFiles(engineSrcRoot, ['.h', '.hpp', '.c', '.cpp'])
    ];
    const oversizedEngine = [];
    const emojiRe = /[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F700}-\u{1F77F}\u{1F780}-\u{1F7FF}\u{1F800}-\u{1F8FF}\u{1F900}-\u{1F9FF}\u{1FA00}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;
    const emojiViolations = [];
    for (const f of engineFiles) {
      const text = fs.readFileSync(f, 'utf-8');
      const lines = text.split(/\r?\n/).length;
      if (lines > 1000) oversizedEngine.push(`${path.relative(ROOT_DIR, f)} (${lines} lines)`);
      const m = emojiRe.exec(text);
      if (m) emojiViolations.push(`${path.relative(ROOT_DIR, f)}: ${m[0]}`);
    }
    assert.deepEqual(oversizedEngine, [], `Monolithic engine files >1000 lines remain: ${oversizedEngine.join(', ')}`);
    assert.deepEqual(emojiViolations, [], `Emojis found in engine sources: ${emojiViolations.join(', ')}`);
  });
});
