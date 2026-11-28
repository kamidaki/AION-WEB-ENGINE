import fs from 'fs';
import path from 'path';
import https from 'https';
import { execSync } from 'child_process';

import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const SRC_ROOT = path.join(REPO_ROOT, 'Código Fonte - Aion Web Port');
const DIST_DIR = path.join(REPO_ROOT, 'Documentos-Ferramentas-Utilidades', 'pacotes');
const OWNER = 'kamidaki';
const REPO = 'AION-WEB-ENGINE';

const pkg = JSON.parse(fs.readFileSync(path.join(SRC_ROOT, 'package.json'), 'utf-8'));
const VERSION = pkg.version;
const TAG = `webport-v${VERSION}`;
const NAME = `AION WEB ENGINE ${TAG}`;
const zipName = `AION-WEB-ENGINE-v${VERSION}-windows-x64.zip`;

// Retrieve GitHub Token via git credential helper
function getGitHubToken() {
  try {
    const credOut = execSync('git credential fill', {
      input: 'protocol=https\nhost=github.com\n\n',
      encoding: 'utf-8'
    });
    for (const line of credOut.split('\n')) {
      if (line.startsWith('password=')) {
        return line.substring('password='.length).trim();
      }
    }
  } catch (err) {
    console.error('Failed to get credential from git:', err.message);
  }
  return process.env.GITHUB_TOKEN || process.env.UPDATE_GITHUB_TOKEN || null;
}

const token = getGitHubToken();
if (!token) {
  console.error('ERROR: No GitHub token available to publish release.');
  process.exit(1);
}

function requestJson(method, urlStr, payload) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr);
    const bodyStr = payload ? JSON.stringify(payload) : null;
    const req = https.request({
      hostname: parsed.hostname,
      port: 443,
      path: parsed.pathname + parsed.search,
      method,
      headers: {
        'User-Agent': 'AionWebEngine-Publisher',
        'Authorization': `Bearer ${token}`,
        'Accept': 'application/vnd.github.v3+json',
        ...(bodyStr ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(bodyStr) } : {})
      }
    }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          const parsedRes = data ? JSON.parse(data) : {};
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(parsedRes);
          } else {
            reject(new Error(`HTTP ${res.statusCode}: ${JSON.stringify(parsedRes)}`));
          }
        } catch (e) {
          reject(new Error(`HTTP ${res.statusCode}: parse error (${e.message}): ${data}`));
        }
      });
    });
    req.on('error', reject);
    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

function uploadAsset(uploadUrlTemplate, filePath, fileName) {
  return new Promise((resolve, reject) => {
    const cleanUrl = uploadUrlTemplate.replace(/\{.*?\}$/, '') + `?name=${encodeURIComponent(fileName)}`;
    const parsed = new URL(cleanUrl);
    const fileStats = fs.statSync(filePath);
    const fileStream = fs.createReadStream(filePath);

    console.log(`[PUBLISHER] Uploading asset ${fileName} (${(fileStats.size / (1024 * 1024)).toFixed(2)} MB)...`);

    const req = https.request({
      hostname: parsed.hostname,
      port: 443,
      path: parsed.pathname + parsed.search,
      method: 'POST',
      headers: {
        'User-Agent': 'AionWebEngine-Publisher',
        'Authorization': `Bearer ${token}`,
        'Accept': 'application/vnd.github.v3+json',
        'Content-Type': 'application/octet-stream',
        'Content-Length': fileStats.size
      }
    }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        if (res.statusCode === 201) {
          console.log(`[PUBLISHER] Successfully uploaded ${fileName}!`);
          resolve(JSON.parse(data));
        } else {
          reject(new Error(`Failed to upload ${fileName} (HTTP ${res.statusCode}): ${data}`));
        }
      });
    });

    req.on('error', reject);
    fileStream.pipe(req);
  });
}

async function main() {
  console.log(`[PUBLISHER] Preparing release ${TAG}...`);

  const manifestPath = path.join(DIST_DIR, 'release_manifest.json');
  const manifest = fs.existsSync(manifestPath)
    ? JSON.parse(fs.readFileSync(manifestPath, 'utf-8'))
    : { releaseDate: new Date().toISOString(), files: {} };
  const releaseDateStr = (manifest.releaseDate || new Date().toISOString()).slice(0, 10);
  const exeHash = manifest.files?.['Aion Web Engine.exe'] || '';
  const wasmHash = manifest.files?.['frontend/wasm/aion_cryengine.wasm'] || '';
  const zipHash = manifest.files?.[zipName] || '';

  // Release notes
  const releaseBody = `# AION WEB ENGINE / LOST ACADEMY GROUP — Release [${TAG}]

**Versão:** \`${VERSION}\` (tag canônica \`${TAG}\` + tag semântica espelho \`v${VERSION}\`)  
**Data de Publicação:** ${releaseDateStr}  
**Canal:** Estável (Produção — Browser-Native WebAssembly & WebGPU/WebGL2)  
**Organização:** Lost Academy Group

> Diretriz Arquitetural Permanente: \`"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"\`. Toda renderização 3D (**WebGPU / WebGL 2.0**), física \`CryPhysics\`, áudio e criptografia executam localmente no navegador em **WebAssembly (\`C++20\`)**. O modelo BYOC aplica-se somente ao desenvolvimento; em operação normal apenas o Host retém os arquivos do cliente enquanto os jogadores acessam exclusivamente pela URL.

---

## 1. Resumo Executivo da Release \`${VERSION}\`

- **Correção Crítica do Boot Web em \`Compilação Final/\` (\`INICIALIZANDO SUBSISTEMAS...\`):** Qualificado o filtro \`/XD "%SRC_ROOT%\\frontend\\wasm"\` no \`robocopy\` de \`build and publish.bat\` (o filtro anterior \`/XD "wasm"\` excluía recursivamente \`frontend/js/wasm/CryEngineWasmClient.js\`, gerando HTTP 404 na importação de \`/js/app.js\` e travamento permanente no carregamento). Adicionado gate obrigatório que valida a presença de \`CryEngineWasmClient.js\` e resolve recursivamente todo o grafo de imports ES a partir de \`js/app.js\` antes da promoção.
- **Resiliência de Boot, Watchdog & Cache \`v1.2.7\`:** Atualizado \`frontend/js/app.js\` para tratar \`document.readyState\` e erros fatais de inicialização; adicionado watchdog de módulo em \`frontend/index.html\` com diagnóstico explícito no \`#loading-status-text\`; atualizado Service Worker \`frontend/sw.js\` para \`aion-web-engine-static-v1.2.7\` expurgando caches anteriores.
- **Cobertura Automatizada de Regressão Standalone:** Novo teste em \`corrective_audit_suite.test.js\` assegurando espelhamento integral de \`Código Fonte - Aion Web Port/frontend/\` para \`Compilação Final/frontend/\` e integridade completa do grafo ESM.
- **Validação End-to-End:** Compilação completa CryEngine WASM + Launcher Rust (\`Aion Web Engine.exe\` v\`${VERSION}\`), \`cargo test\`, \`npm test\`, \`ConfigManager.runAutomatedAudit()\` e boot real no navegador sobre \`Compilação Final/backend/server.js\` até \`UI_Login.xml\`.

---

## 2. Verificação Criptográfica (SHA-256)

| Artefato | SHA-256 |
| :--- | :--- |
| \`Aion.Web.Engine.exe\` / \`Aion Web Engine.exe\` | \`${exeHash}\` |
| \`frontend/wasm/aion_cryengine.wasm\` | \`${wasmHash}\` |
| \`${zipName}\` | \`${zipHash}\` |

Consulte \`release_manifest.json\` e \`SHA256SUMS\` anexados nesta release para verificação completa de integridade.
`;

  // Create Release on GitHub (or update existing one cleanly)
  let release;
  try {
    release = await requestJson('POST', `https://api.github.com/repos/${OWNER}/${REPO}/releases`, {
      tag_name: TAG,
      target_commitish: 'main',
      name: NAME,
      body: releaseBody,
      draft: false,
      prerelease: false
    });
    console.log(`[PUBLISHER] GitHub Release created: ID=${release.id}`);
  } catch (err) {
    if (err.message.includes('already_exists')) {
      console.log('[PUBLISHER] Release already exists, fetching and updating existing release info...');
      const existing = await requestJson('GET', `https://api.github.com/repos/${OWNER}/${REPO}/releases/tags/${TAG}`);
      release = await requestJson('PATCH', `https://api.github.com/repos/${OWNER}/${REPO}/releases/${existing.id}`, {
        name: NAME,
        body: releaseBody,
        draft: false,
        prerelease: false
      });
    } else {
      throw err;
    }
  }

  // Assets to upload (GitHub replaces spaces with dots, so Aion.Web.Engine.exe is the canonical asset)
  const filesToUpload = [
    'Aion.Web.Engine.exe',
    zipName,
    'release_manifest.json',
    'SHA256SUMS'
  ];

  for (const fileName of filesToUpload) {
    const filePath = path.join(DIST_DIR, fileName);
    if (!fs.existsSync(filePath)) {
      console.warn(`[PUBLISHER] File not found: ${filePath}, skipping...`);
      continue;
    }

    // Always fetch fresh release info to know current asset list
    const freshRelease = await requestJson('GET', `https://api.github.com/repos/${OWNER}/${REPO}/releases/${release.id}`);
    if (freshRelease.assets && freshRelease.assets.length > 0) {
      const existingAsset = freshRelease.assets.find(a => a.name === fileName);
      if (existingAsset) {
        console.log(`[PUBLISHER] Deleting old asset ${fileName} (ID ${existingAsset.id})...`);
        await requestJson('DELETE', `https://api.github.com/repos/${OWNER}/${REPO}/releases/assets/${existingAsset.id}`);
      }
    }

    await uploadAsset(release.upload_url, filePath, fileName);
  }

  console.log(`[PUBLISHER] Successfully published release ${TAG} with all assets!`);
}

main().catch(err => {
  console.error('[PUBLISHER] Fatal error:', err);
  process.exit(1);
});
