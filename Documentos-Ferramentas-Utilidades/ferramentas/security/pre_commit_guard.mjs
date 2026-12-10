// Documentos-Ferramentas-Utilidades/ferramentas/security/pre_commit_guard.mjs
// Zero-dependency pre-commit security guard for public repository protection.
// Usage:
//   node Documentos-Ferramentas-Utilidades/ferramentas/security/pre_commit_guard.mjs           (scans staged changes)
//   node Documentos-Ferramentas-Utilidades/ferramentas/security/pre_commit_guard.mjs --all     (scans all tracked files)

import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..', '..');
const scanAll = process.argv.includes('--all');

const FORBIDDEN_FILE_PATTERNS = [
  { name: 'real_env_file', re: /(?:^|\/)\.env(?:\.(?!example$)|$)/i },
  { name: 'private_key_or_cert', re: /\.(?:pem|key|p12|pfx|jks|keystore)$|(?:^|\/)id_(?:rsa|ed25519|dsa)(?:\.|$)/i },
  { name: 'proprietary_client_asset', re: /\.(?:pak|dll|pdb|lib)$|(?:^|\/)(?:Aion\.bin|Aion\.exe|Pub\.key)$/i },
  { name: 'database_or_secret_json', re: /\.(?:sqlite|sqlite3|db)$|(?:^|\/)(?:credentials|secrets)\.[a-z0-9]+$/i }
];

const SECRET_PATTERNS = [
  { name: 'discord_webhook', re: /https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]{20,}/g },
  { name: 'github_token', re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g },
  { name: 'private_key_block', re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/g },
  { name: 'aws_access_key', re: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: 'google_api_key', re: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { name: 'jwt_token', re: /\beyJ[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\b/g },
  {
    name: 'hardcoded_secret_assignment',
    re: /\b(?:AION_ADMIN_SECRET|AION_SESSION_SECRET|ADMIN_PASSWORD|SESSION_SECRET|JWT_SECRET|DB_PASSWORD|MYSQL_PASSWORD|DISCORD_WEBHOOK_URL|CLOUDFLARE_API_TOKEN)\s*=\s*([^\s'"#]{8,})/gi
  }
];

const PLACEHOLDER_RE = /(?:changeme|change_me|your_|example|placeholder|replace_with|sample|dummy|test_secret|generate|xxxxxxxx|12345678|process\.env|\$\{)/i;
const BINARY_EXT_RE = /\.(?:wasm|exe|zip|png|jpg|jpeg|gif|webp|dds|pak|ttf|otf|woff2?|ogg|wav|mp3|bik|dll|so|a|o|bin|ico)$/i;

function runGit(cmd) {
  return execSync(cmd, { cwd: repoRoot, encoding: 'utf8', maxBuffer: 30 * 1024 * 1024 });
}

const files = (scanAll
  ? runGit('git ls-files')
  : runGit('git diff --cached --name-only --diff-filter=ACMR')
).split(/\r?\n/).map((s) => s.trim().replace(/^"|"$/g, '')).filter(Boolean);

const violations = [];

for (const file of files) {
  for (const rule of FORBIDDEN_FILE_PATTERNS) {
    if (rule.re.test(file)) {
      violations.push({ file, rule: rule.name, detail: 'Forbidden filename for public repository' });
    }
  }
  if (BINARY_EXT_RE.test(file)) continue;
  if (file.endsWith('pre_commit_guard.mjs')) continue;

  let text = '';
  try {
    if (scanAll) {
      const full = path.join(repoRoot, file);
      const st = fs.statSync(full);
      if (st.size > 2 * 1024 * 1024) continue;
      text = fs.readFileSync(full, 'utf8');
    } else {
      const diff = runGit(`git diff --cached --unified=0 -- "${file}"`);
      text = diff.split(/\r?\n/).filter((l) => l.startsWith('+') && !l.startsWith('+++')).map((l) => l.slice(1)).join('\n');
    }
  } catch {
    continue;
  }

  for (const pat of SECRET_PATTERNS) {
    const matches = text.match(pat.re);
    if (!matches) continue;
    const real = matches.filter((m) => !PLACEHOLDER_RE.test(m));
    if (real.length > 0) {
      violations.push({ file, rule: pat.name, detail: `Matched ${real.length}x (sample: ${real[0].slice(0, 24)}...)` });
    }
  }
}

if (violations.length > 0) {
  console.error(`[PRE-COMMIT GUARD] BLOCKED: ${violations.length} security violation(s) detected:`);
  for (const v of violations) {
    console.error(`  - [${v.rule}] ${v.file}: ${v.detail}`);
  }
  process.exit(1);
}

console.log(`[PRE-COMMIT GUARD] OK: ${files.length} ${scanAll ? 'tracked' : 'staged'} file(s) verified clean.`);
