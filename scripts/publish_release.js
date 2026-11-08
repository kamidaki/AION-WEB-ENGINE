import fs from 'fs';
import path from 'path';
import https from 'https';
import { execSync } from 'child_process';

const ROOT_DIR = process.cwd();
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const OWNER = 'kamidaki';
const REPO = 'AION-WEB-ENGINE';
const TAG = 'webport-v1.1.1';
const NAME = 'AION WEB ENGINE webport-v1.1.1';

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

### Correção Crítica de Inicialização do Cliente e Resiliência de Sockets (WSAETIMEDOUT 10060)
- **Desacoplamento de Job Object Efêmero no Bridge (\`aion_bridge launch\`):** Remoção de \`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE\` em chamadas one-shot que causavam o encerramento prematuro imediato do binário do jogo (\`Aion.bin\` / \`LostAcademy.bin\`) pelo Windows assim que o utilitário bridge finalizava.
- **Normalização e Compatibilidade Multi-Client no Rust Bridge:** Normalização robusta de caminhos raiz (\`bin64\`, \`bin32\`, \`LostAcademy\`), suporte a parâmetros de emulador do Lost Academy 4.8 e injeção transparente de comando customizado (\`AION_BIN_START_COMMAND\`).
- **Resiliência e Headroom de Timeout HTTP no Launcher (\`launcher\`):** Aumento do timeout de leitura em chamadas de inicialização assíncrona (\`/api/game/launch\`) para 30 segundos e chamadas POST em geral para 15 segundos, eliminando o erro de timeout de socket Win32 \`WSAETIMEDOUT (os error 10060)\` decorrente do tempo de boot e verificação de hardware pelo DirectX/DXVK.
- **Auditoria de Processo e Fallback no Host Engine (\`AionHostEngine.js\`):** Validação estrita do estado de execução do processo com polling rápido e ativação automática de fallback de inicialização apenas se o processo não responder no sistema operacional.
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
    'AION-WEB-ENGINE-v1.1.1-windows-x64.zip',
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
