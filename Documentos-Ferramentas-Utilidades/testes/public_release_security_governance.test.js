// testes/public_release_security_governance.test.js
// Verification gate for public-repository security hardening, obsolete-artifact hygiene,
// broken-link checks, and hardened .github PR automation / admin bypass parity.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

import { isAllowedLooseRel } from '../../Código Fonte - Aion Web Port/backend/vfs/PakDirectoryScanner.js';
import { downloadFileWithRetry } from '../../Código Fonte - Aion Web Port/backend/updater/UpdateTransfer.js';
import worker from '../../Código Fonte - Aion Web Port/cloudflare/worker.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const SOURCE_ROOT = path.join(REPO_ROOT, 'Código Fonte - Aion Web Port');
const require = createRequire(import.meta.url);

function walkMarkdownFiles(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === 'node_modules' || ent.name === '.git') continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walkMarkdownFiles(full, out);
    else if (ent.name.endsWith('.md')) out.push(full);
  }
  return out;
}

describe('Public Release Security & GitHub Governance Suite', () => {
  test('1. Zero obsolete z_UI_WebPort artifacts, personal email leaks, or broken relative Markdown links', () => {
    const obsoletePak = path.join(REPO_ROOT, 'Documentos-Ferramentas-Utilidades', 'ferramentas', 'customizacao-ui', 'z_UI_WebPort.pak');
    assert.equal(fs.existsSync(obsoletePak), false, 'Obsolete z_UI_WebPort.pak must be removed');
    assert.equal(fs.existsSync(path.join(REPO_ROOT, 'Documentos-Ferramentas-Utilidades', 'documentacao', 'customizacao-ui.md')), false);
    assert.equal(fs.existsSync(path.join(REPO_ROOT, 'Documentos-Ferramentas-Utilidades', 'documentacao', 'customizacao-ui.en.md')), false);

    const gitignore = fs.readFileSync(path.join(REPO_ROOT, '.gitignore'), 'utf-8');
    assert.equal(/z_ui_webport/i.test(gitignore), false, '.gitignore must not exempt z_UI_WebPort.pak');

    const docsToCheck = [
      path.join(REPO_ROOT, 'README.md'),
      path.join(REPO_ROOT, 'CONTRIBUTING.md'),
      path.join(REPO_ROOT, 'SECURITY.md'),
      path.join(REPO_ROOT, 'CODE_OF_CONDUCT.md'),
      path.join(REPO_ROOT, 'SUPPORT.md'),
      ...walkMarkdownFiles(path.join(REPO_ROOT, 'Documentos-Ferramentas-Utilidades', 'documentacao')),
      ...walkMarkdownFiles(path.join(REPO_ROOT, 'Documentos-Ferramentas-Utilidades', 'RoadMap')),
      path.join(SOURCE_ROOT, 'android-webview', 'README.md')
    ];

    const leakedPathRe = new RegExp('D:\\\\Game' + 'Forge\\\\', 'i');
    const leakedEmailRe = new RegExp('databran' + 'future@gmail\\.com', 'i');
    const obsoletePakRe = new RegExp('z_UI_' + 'WebPort', 'i');
    const mdLinkRe = /(?<!\\)!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;

    for (const mdFile of docsToCheck) {
      const content = fs.readFileSync(mdFile, 'utf-8');
      const rel = path.relative(REPO_ROOT, mdFile).replace(/\\/g, '/');
      assert.equal(obsoletePakRe.test(content), false, `Obsolete z_UI_WebPort reference found in ${rel}`);
      assert.equal(leakedPathRe.test(content), false, `Personal local path leak found in ${rel}`);
      assert.equal(leakedEmailRe.test(content), false, `Personal email leak found in ${rel}`);

      let inFence = false;
      for (const line of content.split(/\r?\n/)) {
        const s = line.trimStart();
        if (s.startsWith('```') || s.startsWith('~~~')) {
          inFence = !inFence;
          continue;
        }
        if (inFence) continue;
        for (const m of line.matchAll(mdLinkRe)) {
          const rawTarget = (m[1] || '').trim();
          if (!rawTarget || /^(https?:|mailto:|file:|#|tel:)/i.test(rawTarget)) continue;
          const clean = decodeURIComponent(rawTarget.split('#')[0].split('?')[0]).trim();
          if (!clean) continue;
          const resolved = clean.startsWith('/')
            ? path.resolve(REPO_ROOT, clean.slice(1))
            : path.resolve(path.dirname(mdFile), clean);
          assert.equal(fs.existsSync(resolved), true, `Broken relative Markdown link "${rawTarget}" in ${rel}`);
        }
      }
    }
  });

  test('2. VFS loose scanner, GitHubUpdater & Cloudflare Worker enforce strict security boundaries', async () => {
    // VFS loose file scanner blocks sensitive directories & secret extensions
    assert.equal(isAllowedLooseRel('bin64/version.ini'), false);
    assert.equal(isAllowedLooseRel('bin32/something.cfg'), false);
    assert.equal(isAllowedLooseRel('screenshot/aaion0003.jpg'), false);
    assert.equal(isAllowedLooseRel('.env'), false);
    assert.equal(isAllowedLooseRel('config/private.key'), false);
    assert.equal(isAllowedLooseRel('config/cert.pem'), false);
    assert.equal(isAllowedLooseRel('system.cfg'), true);
    assert.equal(isAllowedLooseRel('l10n/bra/data/strings/client_strings.xml'), true);

    // GitHubUpdater must not harvest OS credentials via git credential fill
    const updaterSrc = fs.readFileSync(path.join(SOURCE_ROOT, 'backend', 'GitHubUpdater.js'), 'utf-8');
    assert.equal(updaterSrc.includes('git credential fill'), false, 'GitHubUpdater must never invoke git credential fill');

    // UpdateTransfer must reject non-HTTPS external URLs and untrusted hosts
    await assert.rejects(
      () => downloadFileWithRetry('http://evil.example.com/payload.zip', path.join(os.tmpdir(), 'never.zip')),
      /Blocked untrusted or non-HTTPS/
    );
    await assert.rejects(
      () => downloadFileWithRetry('https://evil.example.com/payload.zip', path.join(os.tmpdir(), 'never.zip')),
      /Blocked untrusted or non-HTTPS/
    );

    // Cloudflare Worker edge lockdown & exact origin check
    const setupEdge = await worker.fetch(new Request('http://localhost:3000/api/setup/status', {
      headers: { 'User-Agent': 'Mozilla/5.0', 'CF-Connecting-IP': '198.51.100.21' }
    }));
    assert.equal(setupEdge.status, 403, '/api/setup/* must be blocked at Cloudflare Edge');

    const updateEdge = await worker.fetch(new Request('http://localhost:3000/api/update/status', {
      headers: { 'User-Agent': 'Mozilla/5.0', 'CF-Connecting-IP': '198.51.100.22' }
    }));
    assert.equal(updateEdge.status, 403, '/api/update/* must be blocked at Cloudflare Edge');

    const spoofOrigin = await worker.fetch(new Request('http://localhost:3000/api/status', {
      headers: {
        'User-Agent': 'Mozilla/5.0',
        'CF-Connecting-IP': '198.51.100.23',
        'Origin': 'https://game.example.com.evil.com'
      }
    }));
    assert.equal(spoofOrigin.status, 401, 'Subdomain prefix spoof must not bypass exact origin check');

    const placeholderTok = await worker.fetch(new Request('http://localhost:3000/api/status', {
      headers: {
        'User-Agent': 'Mozilla/5.0',
        'CF-Connecting-IP': '198.51.100.24',
        'X-Aion-Client-Token': 'GENERATE_SECURE_TOKEN_HERE'
      }
    }));
    assert.equal(placeholderTok.status, 401, 'Placeholder integrity token must be rejected');

    const badEncoding = await worker.fetch(new Request('http://localhost:3000/api/status?q=%E0%A4%A', {
      headers: { 'User-Agent': 'Mozilla/5.0', 'CF-Connecting-IP': '198.51.100.25' }
    }));
    assert.equal(badEncoding.status, 400, 'Malformed URI encoding must return 400 safely');
  });

  test('3. Live isolated server enforces admin auth (even ADMIN_ACCESS_LAN_ONLY=false), anti-CSRF CORS, token scrub & env allowlist', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aion-sec-hardening-'));
    const tmpEnvPath = path.join(tmpDir, '.env');
    const strongSecret = '9f4a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b9c8d7e6f5a4b3c2d1e0f9a';
    fs.writeFileSync(
      tmpEnvPath,
      [
        'PORT=19931',
        'EXTERNAL_ACCESS_ENABLED=true',
        'ADMIN_ACCESS_LAN_ONLY=false',
        `AION_ADMIN_SECRET=${strongSecret}`,
        'UPDATE_GITHUB_TOKEN=ghp_simulated_dummy_token_for_mask_test_123456',
        'HOST_VFS_AUTHORITATIVE=true',
        'GEOIP_ENABLED=true',
        'GEOIP_ALLOWED_COUNTRIES=BR',
        'AION_CLIENT_PATH=C:\\dummy\\client\\path'
      ].join('\n') + '\n',
      'utf-8'
    );

    const child = spawn(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import { startServerWithAutoPort } from './backend/server.js';
         const port = await startServerWithAutoPort(19931);
         console.log(JSON.stringify({ readyPort: port }));`
      ],
      {
        cwd: SOURCE_ROOT,
        env: {
          ...process.env,
          AION_ENV_PATH: tmpEnvPath,
          EXTERNAL_ACCESS_ENABLED: 'true',
          AION_ADMIN_SECRET: strongSecret,
          UPDATE_GITHUB_TOKEN: 'ghp_simulated_dummy_token_for_mask_test_123456',
          ADMIN_ACCESS_LAN_ONLY: 'false',
          HOST_VFS_AUTHORITATIVE: 'true'
        },
        stdio: ['ignore', 'pipe', 'pipe']
      }
    );

    try {
      const port = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Timed out waiting for security test server')), 10000);
        let buf = '';
        child.stdout.on('data', (chunk) => {
          buf += chunk.toString();
          for (const line of buf.split(/\r?\n/)) {
            if (line.includes('readyPort')) {
              try {
                const p = JSON.parse(line.trim());
                if (p.readyPort) {
                  clearTimeout(timer);
                  resolve(p.readyPort);
                }
              } catch {}
            }
          }
        });
        child.once('exit', (code) => {
          clearTimeout(timer);
          reject(new Error(`Server exited early with code ${code}`));
        });
      });

      const remoteHeaders = {
        'CF-Connecting-IP': '200.160.2.3',
        'CF-IPCountry': 'BR',
        'Content-Type': 'application/json'
      };

      // Unauthenticated remote caller must get 403 even with ADMIN_ACCESS_LAN_ONLY=false
      for (const route of ['/api/admin/metrics', '/api/admin/logs', '/api/admin/settings', '/api/update/status']) {
        const res = await fetch(`http://127.0.0.1:${port}${route}`, { headers: remoteHeaders });
        assert.equal(res.status, 403, `Expected 403 for unauthenticated remote GET ${route}`);
        assert.equal(res.headers.get('access-control-allow-origin'), null, `Privileged route ${route} must not send CORS *`);
      }

      // Remote caller hitting /api/setup/status gets masked host paths
      const setupRes = await fetch(`http://127.0.0.1:${port}/api/setup/status`, { headers: remoteHeaders });
      assert.equal(setupRes.status, 200);
      const setupJson = await setupRes.json();
      assert.equal(setupJson.currentClientPath, '[HOST_AUTHORITATIVE]');
      assert.deepEqual(setupJson.appData, {});

      // Cross-origin attack from malicious external website targeting localhost admin must be blocked with 403
      const csrfRes = await fetch(`http://127.0.0.1:${port}/api/admin/metrics`, {
        headers: { 'Origin': 'https://evil-attacker.example' }
      });
      assert.equal(csrfRes.status, 403, 'Cross-origin request to localhost admin must be rejected');

      // Authorized admin querying /api/update/status must NOT receive raw GitHub token
      const authHeaders = {
        ...remoteHeaders,
        'X-Aion-Admin-Token': strongSecret
      };
      const updRes = await fetch(`http://127.0.0.1:${port}/api/update/status`, { headers: authHeaders });
      assert.equal(updRes.status, 200);
      const updJson = await updRes.json();
      assert.equal(updJson.config.token, undefined, 'Raw GitHub token must never be serialized');
      assert.equal(updJson.config.hasToken, true);

      // Authorized admin querying /api/admin/settings must NOT receive raw ADMIN_TOKEN
      const setGetRes = await fetch(`http://127.0.0.1:${port}/api/admin/settings`, { headers: authHeaders });
      assert.equal(setGetRes.status, 200);
      const setGetJson = await setGetRes.json();
      assert.equal(setGetJson.settings.ADMIN_TOKEN, undefined, 'Raw ADMIN_TOKEN must never be serialized');
      assert.equal(setGetJson.settings.ADMIN_TOKEN_CONFIGURED, true);

      // Dangerous env keys (NODE_OPTIONS / PATH) must be ignored by allowlist on POST /api/admin/settings
      const setPostRes = await fetch(`http://127.0.0.1:${port}/api/admin/settings`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ NODE_OPTIONS: '--require=/tmp/evil.js', MAX_PLAYERS: '42' })
      });
      assert.equal(setPostRes.status, 200);
      const setPostJson = await setPostRes.json();
      assert.ok(setPostJson.ignoredKeys.includes('NODE_OPTIONS'), 'NODE_OPTIONS must be rejected by allowlist');
      const envSaved = fs.readFileSync(tmpEnvPath, 'utf-8');
      assert.equal(envSaved.includes('NODE_OPTIONS='), false, 'NODE_OPTIONS must never be persisted to .env');

      // Static /admin page must enforce anti-clickjacking headers
      const adminPage = await fetch(`http://127.0.0.1:${port}/admin/`);
      assert.equal(adminPage.status, 200);
      assert.equal(adminPage.headers.get('x-frame-options'), 'DENY');
      assert.equal(adminPage.headers.get('x-content-type-options'), 'nosniff');
    } finally {
      try { child.kill('SIGKILL'); } catch {}
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
    }
  });

  test('4. Hardened .github PR analyzer & PR Bot enforce zero .pak, dev-line, anti-spoofing, and owner bypass', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aion-gh-gov-'));
    try {
      const reviewWf = fs.readFileSync(path.join(REPO_ROOT, '.github', 'workflows', 'pr-review-checks.yml'), 'utf-8');
      assert.ok(reviewWf.includes('ref: ${{ github.base_ref }}'), 'pr-review-checks must checkout pr_analyzer.py from base_ref');
      assert.ok(reviewWf.includes('continue-on-error: ${{ github.event.pull_request.user.login == github.repository_owner }}'), 'Owner bypass must be present in pr-review-checks.yml');

      const autofixWf = fs.readFileSync(path.join(REPO_ROOT, '.github', 'workflows', 'pr-autofix.yml'), 'utf-8');
      assert.ok(autofixWf.includes('_trusted_ci/.github/scripts/pr_autofix.py'), 'pr-autofix must run script from default branch');

      // Execute real pr_analyzer.py against synthetic violating external PR
      const filesJson = path.join(tmpDir, 'files.json');
      const eventJson = path.join(tmpDir, 'event.json');
      const outJson = path.join(tmpDir, 'out.json');
      fs.writeFileSync(filesJson, JSON.stringify([
        { filename: 'Documentos-Ferramentas-Utilidades/ferramentas/customizacao-ui/z_UI_WebPort.pak', status: 'added', additions: 1, deletions: 0 },
        { filename: 'Código Fonte - Aion Web Port/backend/AionHostEngine.js', status: 'added', additions: 10, deletions: 0 },
        { filename: '.env', status: 'added', additions: 5, deletions: 0 }
      ]));
      fs.writeFileSync(eventJson, JSON.stringify({
        pr_number: 99,
        title: 'feat: test forbidden items',
        author: 'external_user',
        repo_owner: 'kamidaki',
        head_sha: 'abcdef1234567890',
        is_fork: true,
        draft: false
      }));

      execFileSync('python', [
        path.join(REPO_ROOT, '.github', 'scripts', 'pr_analyzer.py'),
        '--files-json', filesJson,
        '--event-json', eventJson,
        '--repo-root', REPO_ROOT,
        '--output', outJson
      ]);
      const report = JSON.parse(fs.readFileSync(outJson, 'utf-8'));
      assert.equal(report.passed, false);
      const rules = new Set(report.blocking_issues.map((i) => i.rule));
      assert.ok(rules.has('proprietary-asset'), 'Any .pak (including z_UI_WebPort.pak) must be blocked');
      assert.ok(rules.has('development-line'), 'Forbidden streaming file must be blocked by development-line rule');
      assert.ok(rules.has('secret-env-file'), '.env commit must be blocked');

      // Verify pr_bot.js computeDecision: owner bypass vs external failure vs external .github manual review
      const prBot = require(path.join(REPO_ROOT, '.github', 'scripts', 'pr_bot.js'));
      const extFail = prBot.computeDecision({
        pr: { draft: false },
        report: { passed: false },
        checkState: { failing: ['Node.js Test Suite & Env Validation'], pending: [] },
        isOwner: false,
        requiresManualOwnerReview: false
      });
      assert.equal(extFail.decision, 'CHANGES_REQUESTED');

      const extCiEdit = prBot.computeDecision({
        pr: { draft: false },
        report: { passed: true },
        checkState: { failing: [], pending: [] },
        isOwner: false,
        requiresManualOwnerReview: true
      });
      assert.equal(extCiEdit.decision, 'MANUAL_REVIEW', 'External PR modifying .github/ must require manual owner review');

      const ownerBypass = prBot.computeDecision({
        pr: { draft: false },
        report: { passed: false },
        checkState: { failing: ['Node.js Test Suite & Env Validation'], pending: ['Rust Launcher Cargo Build'] },
        isOwner: true,
        requiresManualOwnerReview: false
      });
      assert.equal(ownerBypass.decision, 'APPROVE', 'Repository owner/admin must receive bypass approval');
      assert.equal(ownerBypass.ownerBypassed, true);
    } finally {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
    }
  });
});
