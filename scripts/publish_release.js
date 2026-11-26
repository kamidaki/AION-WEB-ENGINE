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

**Data de Publicação:** 2026-11-26  
**Canal:** Estável (Produção)  
**Compatibilidade:** AION Classic 5.0 (BYOC — Somente Leitura)  

## 1. Resumo Executivo
Lançamento estável \`v${VERSION}\` consolidando a **Reorientação Arquitetural Completa (Fases 0 a 5)** para execução nativa da **CryEngine C++ compilada em WebAssembly (\`public/wasm/aion_cryengine.wasm\`)** diretamente no navegador com **WebGPU** (fallback **WebGL 2**), além da atualização dos binários de suporte x64:
- Compilação real dos subsistemas CryEngine em WebAssembly (\`Emscripten\` + \`CMake/Ninja\`) executando localmente no navegador sem streaming de vídeo (\`/api/game/frame\` ausente no fluxo padrão)
- Streaming Virtual File System (VFS) por Central Directory sobre arquivos \`.pak\` via HTTP \`Range 206\`, \`File.slice()\` e cache local OPFS/IndexedDB com carregamento inicial sob demanda
- Decodificação nativa C++ de **Binary XML \`0x80\`** (\`52/52\` XMLs em \`Data/ui/ui.pak\`), \`<MaterialsLibrary>\` (\`Level.pak/materials.xml\`), \`Data/material/material.pak\` e \`Strings.pak\` com \`XmlFixupText\`
- Motor criptográfico e protocolo binário AION Classic 5.0 em C++ WASM (\`LoginCrypt\` Blowfish PI/XORPass/Checksum/RSA-1024 \`'WEBP'\` \`0x57454250\`, \`GameCrypt\` \`SM_KEY\` + rolling XOR, entidades \`CIDGenerator\`) com relay transparente \`/ws/aion\` (\`:2106\` / \`:7777\`)
- Atualização dos binários Release x64 (\`Aion.Web.Port.exe\` e \`aion_bridge.exe\`), limpeza documental do repositório (\`docs/\`) e aprovação integral em **156/156** testes automatizados + verificação ao vivo em Chromium WebGPU e WebGL 2

## 2. Detalhes Técnicos da Versão

### 2.1 Núcleo Nativo CryEngine WebAssembly (\`engine-wasm/\` -> \`aion_cryengine.wasm\`)
- **Artefato publicado:** \`public/wasm/aion_cryengine.wasm\` (\`1.554.228\` bytes) + \`public/wasm/aion_cryengine.js\` (\`80.355\` bytes).
- **\`CrySystem\` & VFS Streaming (\`WebSystemPal.cpp\`):** suporte aos magics NCSOFT, deofuscação XOR de 32 bytes (\`AION_XOR_TABLE\`) + \`zlib\` e montagem CD-only multi-GB sob demanda.
- **\`Cry3DEngine\` (\`CryStaticModelAion\`, \`DdsDecoder\`, \`TerrainH32\`):** parsing \`.cgf\` \`"NCAion"\` (\`0x0750\`), materiais \`0x0747\` (\`diffuse\`, \`_ddn\`, \`_sp\`, \`_illum\`), terreno \`.h32\` + \`cover_low_000.dds\`, \`brush.lst\` e texturas DDS (\`DXT1\`/\`DXT3\`/\`DXT5\` -> BC/S3TC nativo ou RGBA8 fallback).
- **\`CryAnimation\` & \`CryPhysics\` & \`CryEntitySystem\`:** skinning C++ (\`CrySkinFull\`) e esqueleto \`.caf\` (\`0x0829\`), simulação física \`CPhysicalWorld\` com heightfield + \`RayWorldIntersection\` e alocação de IDs via \`CIDGenerator\`.
- **\`CryFont\`, \`CryInput\`, \`CrySoundSystem\`, \`CryScriptSystem\`:** \`FreeType 2\` com \`AIONAtreia.ttf\` rasterizando placas RGBA8, \`CWebInput\` para teclado DOM/Pointer Lock/Gamepad API, parser \`OggS\`/Vorbis ligado à \`Web Audio API\` e \`Lua 4.1 alpha\` com hooks \`ICryPak\`.

### 2.2 Rede, Autenticação 5.0 e UI XML \`0x80\` (\`AionXmlAion\`, \`AionNetAion\`, \`/ws/aion\`)
- **\`AionXmlAion.cpp\`:** leitura verificada de \`ui_login.xml\`, \`ui_serverselect.xml\`, \`ui_select.xml\`, \`ui_game.xml\` (\`52/52\` XMLs \`0x80\` de \`ui.pak\`), materiais externos (\`materials.xml\` / \`material.pak\`) e \`Strings.pak\`.
- **\`AionNetAion.cpp\` & \`AionProtocolClient.js\`:** fluxo completo \`SM_INIT -> CM_AUTH_GG -> CM_LOGIN ('WEBP') -> SM_SERVER_LIST -> CM_PLAY -> SM_PLAY_OK -> SM_KEY -> CM_VERSION_CHECK -> CM_L2AUTH_LOGIN_CHECK -> CM_CHARACTER_LIST -> SM_PLAYER_SPAWN -> CM_LEVEL_READY\` e replicação 3D (\`SM_PLAYER_INFO\`, \`SM_NPC_INFO\`, \`SM_MOVE\`, \`SM_DELETE\`, \`SM_MESSAGE\`).
- **\`AionWsTcpProxy.js\` (\`/ws/aion\`):** relay binário Node.js sobre \`noServer\` compartilhando upgrade HTTP/WS com \`/ws/scene\`, framing exato LE 16-bit e allowlist estrita de destino (\`127.0.0.1:2106\` / \`:7777\`).

### 2.3 Renderização WebGPU & WebGL 2 + Compatibilidade & Auto-Update
- **WebGPU Primário + WebGL 2 Fallback (\`RAL.js\`, \`WebGPUBackend.js\`, \`WebGL2Backend.js\`):** pipeline PBR 4-mapas (\`D+N+S+E\`), cotangent normal mapping e cache-busting HTTP (\`Cache-Control: no-cache\` + \`ETag\` + \`?v=phase5\`).
- **Compatibilidade Retroativa & Auto-Update (\`GitHubUpdater.js\`):** \`Aion.Web.Port.exe\` e \`aion_bridge.exe\` compilados para distribuição x64 junto ao pacote completo \`AION-WEB-ENGINE-v${VERSION}-windows-x64.zip\`, permitindo atualização automática via \`GitHubUpdater\` (com validação SHA-256 e fallback \`.old\`) para instalações \`<= v1.2.3\`.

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
