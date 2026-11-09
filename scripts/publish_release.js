import fs from 'fs';
import path from 'path';
import https from 'https';
import { execSync } from 'child_process';

const ROOT_DIR = process.cwd();
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const OWNER = 'kamidaki';
const REPO = 'AION-WEB-ENGINE';

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf-8'));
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

  // Release notes
  const releaseBody = `# AION WEB ENGINE — Release [${TAG}]

**Data de Publicação:** 2026-11-09  
**Canal:** Estável (Produção)  
**Compatibilidade:** Aion Classic 5.0 / Aion 4.8 (Lost Academy) (BYOC)  

## 1. Resumo Executivo
Lançamento estável v1.2.1 trazendo correções críticas na camada de entrada e renderização para o port Web:
- Restauração de alinhamento dinâmico em kernel-space (SetWindowPos com SWP_HIDEWINDOW) para hit-testing preciso de botões, abas e campos de texto em modo offscreen (-webPort)
- Despacho completo de digitação de texto via WM_CHAR para todos os caracteres alfanuméricos e teclas de controle (Backspace, Enter) em campos de edição (CEdit / CUIEditBox)
- Invalidação instantânea de quadros (triggerImmediateHostFrame e TTL de 16 ms) eliminando atrasos e permitindo streaming a 60-120 FPS
- Sincronização em tempo real do cursor nativo (nativeCursorShape) com os cursores autênticos do jogo
- Recompilação completa dos executáveis x64 (Aion.Web.Port.exe e aion_bridge.exe)

## 2. Detalhes das Correções e Otimizações

### 2.1 Alinhamento de Janela Offscreen e Hit-Testing (bridge_main.rs & window_input.py)
- Correção na rotina align_hidden_window_to_cursor, restaurando o reposicionamento atômico da janela oculta via Win32 SetWindowPos com SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_HIDEWINDOW | SWP_NOSENDCHANGING.
- Eliminação do deslocamento offscreen que impedia o CUIManager::HitTestWidget de reconhecer cliques do mouse nos botões e caixas de diálogo do CryEngine.
- Manutenção contínua de r_Fullscreen = 0 na árvore de CVars em CXConsole.

### 2.2 Digitação Completa via WM_CHAR (bridge_main.rs & window_input.py)
- Remoção da restrição que descartava mensagens WM_CHAR para caracteres alfanuméricos minúsculos e dígitos.
- Suporte a digitação imediata em campos de texto com suporte a Backspace (0x08) e Enter (0x0D), preservando scan codes de WM_KEYDOWN / WM_KEYUP para atalhos e movimentação.

### 2.3 Invalidação Instantânea e Streaming de Quadros em Alta Taxa (AionHostEngine.js)
- Redução do limiar estático de cache de quadros de 2500 ms para 16 ms, viabilizando streaming fluido a 60-120 FPS.
- Implementação de triggerImmediateHostFrame() e invalidação automática de cache ao despachar inputs, proporcionando feedback visual imediato para hover, cliques e digitação.

### 2.4 Sincronização de Formato de Cursor Nativo (SceneServer.js & CursorManager.js)
- Inclusão do campo nativeCursorShape no payload de SCENE_DELTA emitido pelo WebSocket de cena, sincronizando a forma contextual do cursor do motor com os cursores autênticos do jogo.

### 2.5 Recompilação e Empacotamento
- Binários Release x64 aion_web_port.exe e aion_bridge.exe recompilados e empacotados na distribuição oficial.

## 3. Hashes Criptográficos (SHA-256)
Consulte os arquivos release_manifest.json e SHA256SUMS anexados nesta release.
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
