// tests/rea_acceptance.test.js
// Automated Acceptance Test Suite for REA (Reverse Engineer Anything) v6.8.0 Integration

import test from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const clientPath = process.env.AION_CLIENT_PATH || 'D:\\GameForge\\aionclassic';
const AION_BIN_DIR = process.env.AION_BIN_DIR || path.join(clientPath, 'bin64');

test('REA Acceptance & Integration Suite', async (t) => {
  const isLocalDev = fs.existsSync('C:\\tools\\rea');
  if (!isLocalDev) {
    // Standalone CI runner or remote host without local REA workstation toolchain
    return;
  }

  await t.test('1. REA CLI is installed globally and doctor reports healthy', () => {
    const stdout = execSync('rea doctor', { encoding: 'utf-8' });
    assert.ok(stdout.includes('healthy: true'), 'rea doctor must report healthy: true');
    assert.ok(stdout.includes('ghidra'), 'rea doctor must report ghidra integration');
    assert.ok(stdout.includes('12.1.4'), 'ghidra version must be 12.1.4');
  });

  await t.test('2. REA PE Inspection: XRenderD3D9.dll imports DirectX 9 (d3d9.dll)', () => {
    const dllPath = `${AION_BIN_DIR}\\XRenderD3D9.dll`;
    assert.ok(fs.existsSync(dllPath), 'XRenderD3D9.dll must exist');

    const stdout = execSync(`rea inspect-pe-imports "${dllPath}"`, { encoding: 'utf-8' });
    assert.ok(stdout.toLowerCase().includes('d3d9.dll'), 'Must import d3d9.dll');
  });

  await t.test('3. REA Native Exports: XRenderD3D9.dll exports PackageRenderConstructor', () => {
    const dllPath = `${AION_BIN_DIR}\\XRenderD3D9.dll`;
    const stdout = execSync(`rea inspect-native-exports "${dllPath}"`, { encoding: 'utf-8' });
    assert.ok(stdout.includes('PackageRenderConstructor'), 'Must export PackageRenderConstructor');
  });

  await t.test('4. REA MCP Configuration is active in Antigravity config', () => {
    // 1. MCP Server Configuration
    const mcpConfigPath = 'C:\\Users\\Fire\\.gemini\\antigravity\\mcp_config.json';
    assert.ok(fs.existsSync(mcpConfigPath), 'mcp_config.json must exist');

    const config = JSON.parse(fs.readFileSync(mcpConfigPath, 'utf-8'));
    assert.ok(config.mcpServers, 'Must define mcpServers');
    assert.ok(config.mcpServers.rea, 'Must define rea MCP server');
    assert.ok(config.mcpServers.rea.command.includes('node.exe'), 'Must use node.exe');
    assert.equal(config.mcpServers.rea.env.REA_ANALYSIS_PROVIDER, 'ghidra');

    // 2. Shared Tools Repository (C:\tools\rea)
    const sharedRepoPath = 'C:\\tools\\rea';
    assert.ok(fs.existsSync(sharedRepoPath), 'C:\\tools\\rea shared directory must exist');
    assert.ok(fs.existsSync(`${sharedRepoPath}\\.git`), 'C:\\tools\\rea must be a valid git repository');
    const remoteOut = execSync(`git -C "${sharedRepoPath}" remote -v`, { encoding: 'utf-8' });
    assert.ok(remoteOut.includes('morluto/rea'), 'Git remote must point to morluto/rea');

    // 3. Submodule verification
    const submodules = ['third_party/binwalk', 'third_party/ghidra-nativeaot', 'third_party/jadx-headless-mcp', 'third_party/unblob', 'third_party/wakaru'];
    for (const sm of submodules) {
      assert.ok(fs.existsSync(`${sharedRepoPath}\\${sm}`), `Submodule ${sm} must exist`);
    }

    // 4. Global Mandatory Policy Rules
    const policyPath = 'C:\\Users\\Fire\\.gemini\\config\\rules\\rea_mandatory_policy.md';
    assert.ok(fs.existsSync(policyPath), 'rea_mandatory_policy.md must exist in config/rules');
    const policyContent = fs.readFileSync(policyPath, 'utf-8');
    assert.ok(policyContent.includes('ESTA É UMA REGRA PERMANENTE PARA TODOS OS NOSSOS AGENTES'), 'Must contain permanent rule declaration');

    // 5. Antigravity Global Environment Rules Injection (GEMINI.md)
    const geminiGlobalPath = 'C:\\Users\\Fire\\.gemini\\GEMINI.md';
    assert.ok(fs.existsSync(geminiGlobalPath), 'GEMINI.md must exist');
    const geminiContent = fs.readFileSync(geminiGlobalPath, 'utf-8');
    assert.ok(geminiContent.includes('Política Obrigatória de Uso do REA'), 'GEMINI.md must include Section 2 REA mandatory policy');

    // 6. Global Skills
    assert.ok(fs.existsSync('C:\\Users\\Fire\\.gemini\\config\\skills\\rea\\SKILL.md'), 'rea SKILL.md must exist');
    assert.ok(fs.existsSync('C:\\Users\\Fire\\.gemini\\config\\skills\\reverse-engineer-anything\\SKILL.md'), 'reverse-engineer-anything SKILL.md must exist');
  });
});
