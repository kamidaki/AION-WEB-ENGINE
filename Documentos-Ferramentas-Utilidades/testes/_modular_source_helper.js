// Documentos-Ferramentas-Utilidades/testes/_modular_source_helper.js
// Resolves modular CSS (@import url(...)) and JS facade + relative local submodules so static audit tests
// inspect 100% of modularized source code without weakening any security, fidelity, or zero-emoji assertions.

import fs from 'node:fs';
import path from 'node:path';

/**
 * Reads a CSS file and recursively expands all local `@import url("...")` statements in cascade order.
 */
export function readCssBundle(entryPath, seen = new Set()) {
  const abs = path.resolve(entryPath);
  if (seen.has(abs) || !fs.existsSync(abs)) return '';
  seen.add(abs);
  const raw = fs.readFileSync(abs, 'utf-8');
  const dir = path.dirname(abs);
  return raw.replace(/@import\s+url\(['"](\.[^'"]+)['"]\)\s*;?/g, (_m, rel) => {
    const childPath = path.resolve(dir, rel);
    return `\n/* @import ${rel} */\n${readCssBundle(childPath, seen)}\n`;
  });
}

/**
 * Reads a JS facade entrypoint plus any relative local submodule imports under matching subdirectories
 * (e.g. `./app/*`, `./routes/*`, `./runtime/*`, `./http/*`, `./subsystems/*`, `./streaming/*`, `./shaders/*`,
 * `./webgpu/*`, `./webgl2/*`, `./protocol/*`, `./pak/*`, `./assets/*`, `./screens/*`, `./hud/*`, `./dialogs/*`,
 * `./mobile/*`, `./modules/*`, `./session/*`, `./vfs/*`, `./updater/*`, `./Wasm*.js`).
 */
export function readJsModuleTree(entryPath, seen = new Set()) {
  const abs = path.resolve(entryPath);
  if (seen.has(abs) || !fs.existsSync(abs)) return '';
  seen.add(abs);
  const raw = fs.readFileSync(abs, 'utf-8');
  const dir = path.dirname(abs);
  const parts = [raw];

  const re = /(?:import|export)\s+(?:[^'"`]*?\s+from\s+)?['"](\.\/[^'"]+)['"]/g;
  let m;
  while ((m = re.exec(raw)) !== null) {
    const cleanRel = m[1].split('?')[0];
    const childPath = path.resolve(dir, cleanRel);
    if (!fs.existsSync(childPath) || !childPath.endsWith('.js')) continue;
    // Follow local submodule directories (./sub/...) or sibling Wasm*.js bridges within wasm/
    const isSubdir = cleanRel.slice(2).includes('/');
    const isWasmSibling = path.basename(dir) === 'wasm' && /^\.\/Wasm.+\.js$/.test(cleanRel);
    if (isSubdir || isWasmSibling) {
      parts.push(`\n/* submodule ${cleanRel} */\n${readJsModuleTree(childPath, seen)}`);
    }
  }
  return parts.join('\n');
}
