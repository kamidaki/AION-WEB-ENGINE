import fs from 'fs';
import path from 'path';
import https from 'https';
import { execSync } from 'child_process';

const ROOT_DIR = process.cwd();
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const OWNER = 'kamidaki';
const REPO = 'AION-WEB-ENGINE';
const TAG = 'webport-v1.1.4';
const NAME = 'AION WEB ENGINE webport-v1.1.4';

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

  // Release notes
  const releaseBody = `## AION WEB ENGINE ${TAG} — Release Oficial

### Correção Definitiva de Hit-Testing da UI (\`r_Fullscreen\` CVar), Hover, Cliques e Digitação Sem Sequestro de Cursor
- **Engenharia Reversa da Cadeia de UI (\`Game.dll+0xb249c0\` & \`CUIManager::WndProc\` em \`Game.dll+0xb11be0\` via Ghidra 12.1.4):** Identificado que \`Game.dll+0xb249c0\` consulta a CVar \`"r_FullScreen"\` em \`CXConsole\` (\`CrySystem.dll+0x66370\`) a cada \`WM_MOUSEMOVE (0x0200)\`. Quando \`r_FullScreen != 0\`, o motor descarta \`lParam\` e sobrescreve \`g_mouseX\` (\`Game.dll+0x168cfb0\`) e \`g_mouseY\` (\`Game.dll+0x168cfb4\`) com \`GetCursorPos(&pt)\` bruto da área de trabalho, fazendo com que \`CUIManager::HitTestWidget\` (\`Game.dll+0xb16910\`) erre todos os botões e caixas de texto no modo \`-webPort\`.
- **Neutralização Direta de \`r_Fullscreen\` em Memória (\`disable_r_fullscreen_cvar\` em \`aion_bridge.exe\`):** Localização automática do nó \`"r_fullscreen"\` em \`g_pISystem (+0x1279d0) -> pConsole (+0x26f0) -> cvar_map (+0x130)\` e escrita direta de \`0\` em \`*(int32_t*)(icvar + 0xa8)\` com cache por PID, permitindo que \`Game.dll\` utilize exatamente as coordenadas \`(x, y)\` enviadas via \`PostMessageW\` sem tocar no cursor físico do usuário.
- **Hover Imediato, Cliques Precisos e Digitação Completa (\`bridge_main.rs\` & \`AionScene.js\`):** Ativação automática dos estados internos de foco (\`WM_ACTIVATEAPP\`, \`WM_ACTIVATE\`, \`WM_SETFOCUS\`) logo no primeiro movimento do mouse para resposta imediata de hover, pré-atualização de \`WM_MOUSEMOVE\` em \`mousedown\`/\`mouseup\`/\`wheel\`, e digitação completa (\`WM_KEYDOWN\` / \`WM_CHAR\` / \`VK_BACK\`) validada ao vivo no cliente real \`Aion.bin\`.
`;

  // Create Release on GitHub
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
      console.log('[PUBLISHER] Release already exists, fetching existing release info...');
      const existing = await requestJson('GET', `https://api.github.com/repos/${OWNER}/${REPO}/releases/tags/${TAG}`);
      release = existing;
    } else {
      throw err;
    }
  }

  // Assets to upload (GitHub replaces spaces with dots, so Aion.Web.Port.exe is the canonical asset)
  const filesToUpload = [
    'Aion.Web.Port.exe',
    'aion_bridge.exe',
    'AION-WEB-ENGINE-v1.1.4-windows-x64.zip',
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
