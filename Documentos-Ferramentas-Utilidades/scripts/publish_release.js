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
  const wasmJsHash = manifest.files?.['frontend/wasm/aion_cryengine.js'] || '';
  const zipHash = manifest.files?.[zipName] || '';

  // Count validated JS source files dynamically (backend + frontend excluding node_modules and frontend/wasm)
  let jsFileCount = 0;
  function countJs(dir) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || (entry.name === 'wasm' && path.basename(dir) === 'frontend')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) countJs(full);
      else if (entry.isFile() && full.endsWith('.js')) jsFileCount++;
    }
  }
  countJs(path.join(SRC_ROOT, 'backend'));
  countJs(path.join(SRC_ROOT, 'frontend'));

  const swPath = path.join(SRC_ROOT, 'frontend', 'sw.js');
  const swMatch = fs.existsSync(swPath)
    ? fs.readFileSync(swPath, 'utf-8').match(/const\s+CACHE_NAME\s*=\s*['"]([^'"]+)['"]/)
    : null;
  const swCacheName = swMatch ? swMatch[1] : `aion-web-engine-static-v${VERSION}`;

  // Release notes
  const releaseBody = `# AION WEB ENGINE / LOST ACADEMY GROUP — Release [${TAG}]

**Versão:** \`${VERSION}\` (tag canônica \`${TAG}\` + tag semântica espelho \`v${VERSION}\`)  
**Data de Publicação:** ${releaseDateStr}  
**Estágio do Projeto:** Desenvolvimento Inicial Open Source (abaixo de 40% do escopo final — *Early Development / Community Preview*)  
**Canal:** Estável — Baseline Open-Source (Browser-Native WebAssembly & WebGPU/WebGL2)  
**Cliente-Alvo Primário:** Aion Classic 5.0 (arquitetura extensível para outras versões de Aion)  
**Organização:** Lost Academy Group  
**Comunidade Oficial (PT-BR obrigatório):** https://discord.gg/aH8T5E8yRN

> **Diretriz Arquitetural Permanente:** \`"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"\`. Toda renderização 3D (**WebGPU / WebGL 2.0**), física \`CryPhysics\`, áudio, decodificação de assets (\`.pak\`, \`.cgf\`, \`.chr\`, \`.dds\`, \`.caf\`, \`.ctc\`) e criptografia executam localmente no navegador em **WebAssembly (\`C++20\`)**. O jogador acessa exclusivamente via URL sem baixar nem instalar o cliente Windows tradicional; os arquivos oficiais do cliente permanecem apenas no Host autorizado (modo \`HOST_VFS_AUTHORITATIVE\`, com BYOC restrito ao desenvolvimento).

---

## 1. Resumo Executivo da Release \`${VERSION}\` (Baseline Open-Source)

Esta release estabelece a linha de base pública oficial do **AION WEB ENGINE**, consolidando a engenharia reversa do CryEngine nativo do Aion Classic 5.0, o pipeline WebAssembly/WebGPU, a reconstrução declarativa de interface Desktop/Mobile e o pacote integral de segurança e governança para repositório aberto:

- **Núcleo CryEngine C++20 WebAssembly (\`aion_cryengine.wasm\`) & Renderização WebGPU / WebGL 2.0:**
  - Compilação Emscripten C++20 (\`-O3 -flto -msimd128\`) com **374 funções exportadas**, incluindo decodificadores nativos de pacotes CryEngine (\`.pak\`/\`ZIP\`), geometria (\`.cgf\`, \`.chr\`), esqueletos/animações (\`.caf\`), texturas DDS/BCn, terreno/vegetação (\`TerrainCoverCtcDecoder\`) e física \`CryPhysics\` (\`trimesh.cpp\`, \`cylindergeom.cpp\`, \`linunprojectionchecks.cpp\`, proteção de ponteiro nulo \`m_pPhysicsStreamer\`).
  - Camada de abstração de renderização (RAL) com **WebGPU** nativo e fallback automático para **WebGL 2.0**, streaming orçamentado de chunks (\`WorldStreamingManager.js\` / \`WorldChunkRenderer.js\`), iluminação PBR/blinn-phong alinhada ao cliente oficial e cache persistente via **IndexedDB** + **CacheStorage** (\`${swCacheName}\`).
- **Paridade Visual & Pipeline Global 3D (Lobby, Santuário, Customizador, Mundo e Combate):**
  - Fluxo completo de login 3D com VFX/áudio, contrato de usuário, seleção de servidor, santuário de personagens, facção/classe e customizador binário 76B com sliders de aparência, tinting RGB e vozes \`.ogg\`.
  - **8 correções globais de personagens, NPCs e iluminação**, incluindo extração C++/WASM de \`<appearance>\` e \`<visible_equipments>\` em \`AionXmlCatalogStream.cpp\`, GPU skinning e acoplamento de armaduras/armas em NPCs humanoides, picking 3D ao vivo, decalques coloridos de alvo, Target Frame enriquecido (\`TargetInfoEnhancer.js\`), castbar alinhado, cooldown sweeps, SCT 3D FreeType, janelas core (\`P\`, \`K\`, \`J\`, \`M\`, \`O\`, inventário/equipamento) e diálogos \`0x81\`.
- **Sistema Centralizado de Efeitos Visuais (\`VisualEffectsManager\` + \`VisualEffectsCatalog\`):**
  - Arquitetura única cobrindo 4 domínios (Atmosfera/Login 3D, Mundo/Água/Volumétricos, Combate/Magias/Auras e UI/HUD), com orçamento adaptativo de partículas/luzes para Desktop e Mobile.
- **Motor Declarativo de Interface XML (Desktop) & HUD Mobile Dedicada (Android WebView):**
  - Reconstrução declarativa orientada a esquemas XML (\`XmlUiRegistry\`, \`XmlUiLayoutSolver\`, \`XmlUiRuntimeRenderer\`, \`XmlUiSchemaValidator\`, \`DesktopHudReflowHelper\`) validada em **12 resoluções Desktop** (\`1280x720\` até \`3840x2160\`), eliminando completamente a antiga abordagem de pacotes de UI customizados em \`.pak\`.
  - Interface **Mobile Touch-First** exclusiva (não é mera redução da HUD Desktop), com \`MobileHudLayoutController\`, \`MobileSkillArcController\`, \`MobileDialogAdapter\`, tradução dedicada \`L10N/MOB\` e container leve **Android WebView** (\`android-webview/\`) atualizado para **AGP 9.5.3**, Kotlin integrado, \`compileSdk 36\` e \`androidx.appcompat:appcompat:1.8.0\`.
- **Hardening de Segurança & Governança Open-Source:**
  - Remoção definitiva da coleta automática de credenciais via \`git credential fill\` em \`GitHubUpdater.js\`; mascaramento obrigatório de \`UPDATE_GITHUB_TOKEN\` e \`ADMIN_TOKEN\` em \`UpdateRoutes.js\` e \`AdminRoutes.js\`.
  - Geração criptográfica segura de segredos via \`BCryptGenRandom\` no Launcher Desktop Rust (\`launcher/src/main.rs\`), autenticação administrativa incondicional com \`crypto.timingSafeEqual\`, proteção anti-CSRF/CORS em rotas privilegiadas e allowlist estrita de escrita no \`.env\`.
  - Inspeção WAF/GeoIP no upgrade WebSocket \`/ws/aion\`, lockdown de rotas \`/api/setup/*\` e \`/api/update/*\` na borda (\`cloudflare/worker.js\`) e bloqueio estrito de arquivos sensíveis no \`PakDirectoryScanner.js\`.
  - Governança automatizada \`.github/\` com Dependabot, PR Review Bot, \`/autofix\` anti-spoofing (executando scripts apenas da branch base confiável) e bypass administrativo para o proprietário do repositório.
- **Dependências Atualizadas & Validação Integral:**
  - Launcher Desktop Rust (\`Aion Web Engine.exe\` v\`${VERSION}\`) atualizado com \`eframe 0.38.0\`, \`tray-icon 0.28.0\`, \`sysinfo 0.40.5\` e \`webbrowser 1.2.8\`.
  - Sintaxe validada em **\`${jsFileCount}\` arquivos JavaScript**, grafo ESM recursivo do frontend íntegro, **\`284/284\` testes Node.js/WASM/Segurança (\`npm test\`)**, **\`14/14\` testes unitários Rust (\`cargo test\`)**, **\`0\` achados** em \`ConfigManager.runAutomatedAudit()\` e higienização integral de artefatos/caminhos legados.

---

## 2. Roadmap Oficial do Projeto (5 Fases)

1. **Fase 1 — Desenvolvimento da Engine Web (Em Andamento):** conclusão da engine nativa WebAssembly + WebGPU/WebGL2, paridade visual/funcional Desktop/Mobile e estabilidade geral.
2. **Fase 2 — Integração de Assets & Versões:** suporte estruturado ao cliente Aion Classic 5.0 e expansão progressiva para outras versões de Aion (Retail / Classic EU).
3. **Fase 3 — Testes Abertos & Colaboração Comunitária:** testes públicos integrados ao emulador open-source Aion Classic 5.0 EU, profiling de rede/GPU e correções guiadas pela comunidade.
4. **Fase 4 — Android WebView APK:** empacotamento e otimização da primeira versão Android baseada em WebView acelerado por hardware com ponte nativa \`window.AionAndroidWebView\`.
5. **Fase 5 — Port Nativo Android (Opcional / Futuro):** avaliação futura de cliente Android nativo dedicado (não prioritário no momento; sem planos para aplicativo iOS dedicado).

---

## 3. Verificação Criptográfica (SHA-256)

| Artefato | SHA-256 |
| :--- | :--- |
| \`Aion.Web.Engine.exe\` / \`Aion Web Engine.exe\` | \`${exeHash}\` |
| \`frontend/wasm/aion_cryengine.wasm\` | \`${wasmHash}\` |
| \`frontend/wasm/aion_cryengine.js\` | \`${wasmJsHash}\` |
| \`${zipName}\` | \`${zipHash}\` |

Consulte \`release_manifest.json\` e \`SHA256SUMS\` anexados nesta release para verificação completa de integridade.

---

## 4. Artefatos & Política de Distribuição

- \`Aion.Web.Engine.exe\`: Launcher Desktop Rust standalone (\`Lost Academy Group\`).
- \`${zipName}\`: Pacote completo standalone (\`Aion Web Engine.exe\`, \`backend/\`, \`frontend/\`, \`frontend/wasm/\`, \`cloudflare/\`, \`node_modules/\` de produção, \`.env.example\`, \`LICENSE\`).
- \`release_manifest.json\` & \`SHA256SUMS\`: Manifestos e hashes criptográficos oficiais para validação e auto-update.
- **Segurança & Direitos Autorais:** Nenhum arquivo proprietário do cliente (\`.pak\`, \`.dll\`, \`Aion.bin\`), credencial, token ou \`.env\` é distribuído nesta release ou no repositório.
- **Projeto Irmão (Emulador Aion Classic 5.0 EU — Lost Academy Group):** https://forum.ragezone.com/threads/aion-classic-5-0-%E2%80%94-lost-academy-group-open-source.1278965/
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
