// tests/fase5_protocol_and_xml.test.js
// Verificacao ponta a ponta da Fase 5:
//  1) Decodificacao nativa em C++ WASM de XML binario 0x80 (52/52 em ui.pak)
//  2) Leitura externa de materials.xml (Level.pak + material.pak) + Strings.pak + TextEngine FixupText
//  3) LoginCrypt 5.0 (Blowfish PI, XORPass, Checksum, RSA-1024 scramble + tag 'WEBP' 0x57454250)
//  4) GameCrypt 5.0 (SM_KEY, rolling EncryptionKeyPair XOR, opcodes 5.0 + CIDGenerator)
//  5) Fluxo completo E2E Browser-Model sobre /ws/aion WebSocket <-> TCP Mock Login/Game Servers

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket } from '../../Código Fonte - Aion Web Port/node_modules/ws/wrapper.mjs';
import { CryEngineWasmClient } from '../../Código Fonte - Aion Web Port/frontend/js/wasm/CryEngineWasmClient.js';
import { AionProtocolClient } from '../../Código Fonte - Aion Web Port/frontend/js/net/AionProtocolClient.js';
import { AionWsTcpProxy } from '../../Código Fonte - Aion Web Port/backend/AionWsTcpProxy.js';

const AION_CLIENT_DIR = 'D:\\GameForge\\aionclassic';

// Exact Blowfish (PI tables) + Login/Game cipher helpers in JS strictly for mock servers in tests
const BF_P_INIT = Uint32Array.from([
  0x243F6A88, 0x85A308D3, 0x13198A2E, 0x03707344, 0xA4093822, 0x299F31D0,
  0x082EFA98, 0xEC4E6C89, 0x452821E6, 0x38D01377, 0xBE5466CF, 0x34E90C6C,
  0xC0AC29B7, 0xC97C50DD, 0x3F84D5B5, 0xB5470917, 0x9216D5D9, 0x8979FB1B
]);
// Reuse exact S-boxes from AionNetAion.cpp by parsing/loading OR pure standard Blowfish hex digits of pi;
// Better yet, let's verify standard Blowfish P+S via WASM? Wait: Node crypto doesn't include legacy BF-ECB in OpenSSL 3!
// So let's use exact Blowfish with PI tables extracted once or compact standard PI S-boxes?
// Even cleaner: import the same constants or compute Blowfish via Node/small generator!
// Wait: AionNetAion.cpp has the exact 4x256 S-boxes verbatim — reading them directly from engine-wasm/src/AionNetAion.cpp
// guarantees bit-exact test reference without hardcoding 1024 hex numbers twice!
function loadAionBlowfishSboxesFromSource() {
  const src = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'Código Fonte - Aion Web Port', 'engine', 'src', 'net', 'AionNetCrypto.cpp'), 'utf8');
  const start = src.indexOf('BF_SBOX_INIT[4][256]');
  const end = src.indexOf('};', start + src.slice(start).indexOf('BF_SBOX_INIT') + 20);
  // Find matching end after 4th sub-brace
  const blockMatch = src.match(/BF_SBOX_INIT\[4\]\[256\]\s*=\s*\{([\s\S]*?)\n\};/);
  assert.ok(blockMatch, 'BF_SBOX_INIT must exist in AionNetAion.cpp');
  const nums = blockMatch[1].match(/0x[0-9a-fA-F]+/g).map((h) => parseInt(h, 16) >>> 0);
  assert.equal(nums.length, 1024);
  return [
    Uint32Array.from(nums.slice(0, 256)),
    Uint32Array.from(nums.slice(256, 512)),
    Uint32Array.from(nums.slice(512, 768)),
    Uint32Array.from(nums.slice(768, 1024))
  ];
}

const BF_S_INIT = loadAionBlowfishSboxesFromSource();
const STATIC_LOGIN_KEY = Buffer.from([
  0x6b, 0x60, 0xcb, 0x5b, 0x82, 0xce, 0x90, 0xb1,
  0xcc, 0x2b, 0x6c, 0x55, 0x6c, 0x6c, 0x6c, 0x6c
]);
const STATIC_GAME_KEY = Buffer.from('nKO/WctQ0AVLbpzfBkS6NevDYT8ourG5CRlmdjyJ72aswx4EPq1UgZhFMXH?3iI9', 'ascii');

class MockAionBlowfish {
  constructor(keyBytes) {
    this.P = new Uint32Array(BF_P_INIT);
    this.S = BF_S_INIT.map((arr) => new Uint32Array(arr));
    this.updateKey(keyBytes);
  }
  _f(x) {
    const a = (x >>> 24) & 0xFF;
    const b = (x >>> 16) & 0xFF;
    const c = (x >>> 8) & 0xFF;
    const d = x & 0xFF;
    const h = (this.S[0][a] + this.S[1][b]) >>> 0;
    return ((h ^ this.S[2][c]) + this.S[3][d]) >>> 0;
  }
  _encBlock(xl, xr) {
    for (let i = 0; i < 16; i++) {
      xl = (xl ^ this.P[i]) >>> 0;
      xr = (xr ^ this._f(xl)) >>> 0;
      const t = xl; xl = xr; xr = t;
    }
    const t = xl; xl = xr; xr = t;
    xr = (xr ^ this.P[16]) >>> 0;
    xl = (xl ^ this.P[17]) >>> 0;
    return [xl, xr];
  }
  _decBlock(xl, xr) {
    for (let i = 17; i >= 2; i--) {
      xl = (xl ^ this.P[i]) >>> 0;
      xr = (xr ^ this._f(xl)) >>> 0;
      const t = xl; xl = xr; xr = t;
    }
    const t = xl; xl = xr; xr = t;
    xr = (xr ^ this.P[1]) >>> 0;
    xl = (xl ^ this.P[0]) >>> 0;
    return [xl, xr];
  }
  cipher(buf) {
    for (let off = 0; off + 8 <= buf.length; off += 8) {
      const [l, r] = this._encBlock(buf.readUInt32LE(off), buf.readUInt32LE(off + 4));
      buf.writeUInt32LE(l >>> 0, off);
      buf.writeUInt32LE(r >>> 0, off + 4);
    }
  }
  decipher(buf) {
    for (let off = 0; off + 8 <= buf.length; off += 8) {
      const [l, r] = this._decBlock(buf.readUInt32LE(off), buf.readUInt32LE(off + 4));
      buf.writeUInt32LE(l >>> 0, off);
      buf.writeUInt32LE(r >>> 0, off + 4);
    }
  }
  updateKey(key) {
    this.P.set(BF_P_INIT);
    for (let s = 0; s < 4; s++) this.S[s].set(BF_S_INIT[s]);
    let ki = 0;
    for (let i = 0; i < 18; i++) {
      let d = 0;
      for (let j = 0; j < 4; j++) {
        d = ((d << 8) | key[ki++ % key.length]) >>> 0;
      }
      this.P[i] = (this.P[i] ^ d) >>> 0;
    }
    const b = Buffer.alloc(8);
    for (let i = 0; i < 18; i += 2) {
      this.cipher(b);
      this.P[i] = b.readUInt32LE(0);
      this.P[i + 1] = b.readUInt32LE(4);
    }
    for (let s = 0; s < 4; s++) {
      for (let j = 0; j < 256; j += 2) {
        this.cipher(b);
        this.S[s][j] = b.readUInt32LE(0);
        this.S[s][j + 1] = b.readUInt32LE(4);
      }
    }
  }
}

function scrambleRsaModulus(rawMod128) {
  const s = Buffer.from(rawMod128);
  for (let i = 0; i < 4; i++) {
    const t = s[i]; s[i] = s[0x4d + i]; s[0x4d + i] = t;
  }
  for (let i = 0; i < 0x40; i++) s[i] ^= s[0x40 + i];
  for (let i = 0; i < 4; i++) s[0x0d + i] ^= s[0x34 + i];
  for (let i = 0; i < 0x40; i++) s[0x40 + i] ^= s[i];
  return s;
}

function encXorPass(buf, xorKey) {
  let ecx = xorKey >>> 0;
  for (let pos = 4; pos < buf.length - 8; pos += 4) {
    let edx = buf.readUInt32LE(pos);
    ecx = (ecx + edx) >>> 0;
    edx = (edx ^ ecx) >>> 0;
    buf.writeUInt32LE(edx, pos);
  }
  buf.writeUInt32LE(ecx, buf.length - 8);
}

function appendLoginChecksum(buf) {
  let sum = 0;
  for (let i = 0; i < buf.length - 4; i += 4) {
    sum = (sum ^ buf.readUInt32LE(i)) >>> 0;
  }
  buf.writeUInt32LE(sum >>> 0, buf.length - 4);
}

function verifyLoginChecksum(buf) {
  let sum = 0;
  for (let i = 0; i < buf.length - 4; i += 4) {
    sum = (sum ^ buf.readUInt32LE(i)) >>> 0;
  }
  return (sum >>> 0) === buf.readUInt32LE(buf.length - 4);
}

function framePacket(body) {
  const out = Buffer.alloc(body.length + 2);
  out.writeUInt16LE(out.length, 0);
  body.copy(out, 2);
  return out;
}

class MockGameCrypt {
  constructor() {
    this.enabled = false;
    this.sKey = Buffer.alloc(8);
    this.cKey = Buffer.alloc(8);
  }
  enable(baseKey) {
    const k = Buffer.alloc(8);
    k.writeUInt32LE(baseKey >>> 0, 0);
    k[4] = 0xa1; k[5] = 0x6c; k[6] = 0x54; k[7] = 0x87;
    k.copy(this.sKey);
    k.copy(this.cKey);
    this.enabled = true;
  }
  _inc(key, sz) {
    const val = key.readBigUInt64LE(0) + BigInt(sz);
    key.writeBigUInt64LE(val, 0);
  }
  encodeServerPacket(op, payload = Buffer.alloc(0)) {
    const wireOp = (((op + 0xC4) & 0xFFFF) ^ 0xD4) & 0xFFFF;
    const invOp = (~wireOp) & 0xFFFF;
    const body = Buffer.alloc(5 + payload.length);
    body.writeUInt16LE(wireOp, 0);
    body[2] = 0x65;
    body.writeUInt16LE(invOp, 3);
    if (payload.length) payload.copy(body, 5);
    if (this.enabled) {
      body[0] ^= this.sKey[0];
      let prev = body[0];
      for (let i = 1; i < body.length; i++) {
        body[i] ^= STATIC_GAME_KEY[i & 63] ^ this.sKey[i & 7] ^ prev;
        prev = body[i];
      }
      this._inc(this.sKey, body.length);
    }
    return framePacket(body);
  }
  decodeClientPacket(bodyBytes) {
    const plain = Buffer.from(bodyBytes);
    if (this.enabled) {
      let prev = plain[0];
      plain[0] ^= this.cKey[0];
      for (let i = 1; i < plain.length; i++) {
        const curr = plain[i];
        plain[i] = curr ^ STATIC_GAME_KEY[i & 63] ^ this.cKey[i & 7] ^ prev;
        prev = curr;
      }
      this._inc(this.cKey, plain.length);
    }
    const wireOp = plain.readUInt16LE(0);
    assert.equal(plain[2], 0x6F, 'Client static byte must be 0x6F');
    assert.equal(wireOp, (~plain.readUInt16LE(3)) & 0xFFFF, 'Client invOp check');
    const op = ((wireOp ^ 0x36) - 0xC4) & 0xFFFF;
    return { op, wireOp, payload: plain.subarray(5) };
  }
}

function buildSynthetic0x80Xml(tagName, attrs, text, childTag = null) {
  // Exact AION 0x80 Binary XML: 0x80 + LEB128 strBytes + UTF-16LE NUL strings + node tree
  const strParts = [];
  const strOffsets = new Map();
  let byteCursor = 0;
  const intern = (s) => {
    const key = String(s);
    if (strOffsets.has(key)) return strOffsets.get(key);
    const u16Offset = byteCursor >>> 1;
    strOffsets.set(key, u16Offset);
    const enc = Buffer.from(`${key}\0`, 'utf16le');
    strParts.push(enc);
    byteCursor += enc.length;
    return u16Offset;
  };

  intern(tagName);
  if (text) intern(text);
  for (const [k, v] of attrs) { intern(k); intern(v); }
  if (childTag) intern(childTag);

  const strBuf = Buffer.concat(strParts);
  const leb = [];
  let rem = strBuf.length;
  do {
    let b = rem & 0x7F;
    rem >>>= 7;
    if (rem > 0) b |= 0x80;
    leb.push(b);
  } while (rem > 0);

  const tree = [];
  const pushLeb = (v) => {
    let n = v;
    do {
      let b = n & 0x7F;
      n >>>= 7;
      if (n > 0) b |= 0x80;
      tree.push(b);
    } while (n > 0);
  };

  // Root node
  pushLeb(intern(tagName));
  let flags = 0;
  if (text) flags |= 0x01;
  if (attrs.length) flags |= 0x02;
  if (childTag) flags |= 0x04;
  tree.push(flags);
  if (text) pushLeb(intern(text));
  if (attrs.length) {
    pushLeb(attrs.length);
    for (const [k, v] of attrs) {
      pushLeb(intern(k));
      pushLeb(intern(v));
    }
  }
  if (childTag) {
    pushLeb(1);
    pushLeb(intern(childTag));
    tree.push(0); // no text/attrs/children
  }
  return Buffer.concat([Buffer.from([0x80]), Buffer.from(leb), strBuf, Buffer.from(tree)]);
}

test('Fase 5: AION 0x80 Binary XML, materials.xml, Login/Game Crypto e E2E WS-TCP', async (t) => {
  await t.test('1. Decodificacao sintetica 0x80 BinXML + Plain <MaterialsLibrary> + TextEngine::FixupText em C++ WASM', async () => {
    const client = new CryEngineWasmClient();
    await client.init();
    assert.ok(client.version.includes('CryNet/AionXml'), `Expected 5.0 version string, got ${client.version}`);
    assert.equal(client.getCVar('sys_wasm_phase'), '5');

    const synBin = buildSynthetic0x80Xml(
      'window',
      [['name', 'login_dlg'], ['width', '640']],
      'AION Classic 5.0',
      'button'
    );
    const dec = client.decodeXmlBytes('synthetic_login.xml', synBin);
    assert.equal(dec.ok, true);
    assert.equal(dec.rootTag, 'window');
    assert.equal(dec.nodeCount, 2);
    assert.equal(dec.tree.text, 'AION Classic 5.0');
    assert.equal(dec.tree.attrs.name, 'login_dlg');
    assert.equal(dec.tree.children[0].tag, 'button');

    const matXml = Buffer.from(
      '<MaterialsLibrary Name="poeta_test"><Material Name="bark" Shader="Illum" Diffuse="0.8,0.7,0.6" Opacity="0.95"><PublicParams BumpScale="1.2"/></Material></MaterialsLibrary>',
      'utf8'
    );
    const matDec = client.decodeXmlBytes('materials.xml', matXml);
    assert.equal(matDec.ok, true);
    assert.equal(matDec.rootTag, 'MaterialsLibrary');
    assert.equal(matDec.tree.children[0].attrs.Shader, 'Illum');

    const fixed = client.fixupText('[%web:https://aion.example;Portal][color:ff00ff] Daeva[/color][br]Ready!');
    assert.equal(fixed, 'Portal Daeva\nReady!');

    const luaRes = client.evalLua('return aion_xml_fixup("[color:00ff00]AION[/color][br]5.0")');
    assert.equal(luaRes.ok, true);
    assert.equal(luaRes.output, 'AION\n5.0');
  });

  await t.test('2. Cliente real Data/ui/ui.pak decodifica 52/52 XMLs 0x80 + Level.pak materials.xml + Strings.pak', async () => {
    const uiPak = path.join(AION_CLIENT_DIR, 'Data', 'ui', 'ui.pak');
    const levelPak = path.join(AION_CLIENT_DIR, 'Levels', 'login', 'Level.pak');
    const matPak = path.join(AION_CLIENT_DIR, 'Data', 'material', 'material.pak');
    const strPak = path.join(AION_CLIENT_DIR, 'Data', 'Strings', 'Strings.pak');
    if (!fs.existsSync(uiPak) || !fs.existsSync(levelPak)) return;

    const client = new CryEngineWasmClient();
    await client.init();
    assert.equal(client.mountPak('ui.pak', fs.readFileSync(uiPak)).ok, true);

    const uiXmlEntries = client.listEntries('.xml');
    assert.ok(uiXmlEntries.length >= 52, `Expected >=52 XML entries in ui.pak, got ${uiXmlEntries.length}`);

    let decodedOk = 0;
    for (const entry of uiXmlEntries) {
      const res = await client.decodeXmlFromPakAsync(entry);
      assert.equal(res.ok, true, `Failed to decode ui.pak XML: ${entry}`);
      assert.ok(res.nodeCount > 0, `Empty XML tree for ${entry}`);
      decodedOk++;
    }
    assert.equal(decodedOk, uiXmlEntries.length);

    const loginScreen = await client.decodeXmlFromPakAsync('ui_login.xml');
    assert.equal(loginScreen.ok, true);
    assert.ok(loginScreen.nodeCount > 5);

    assert.equal(client.mountPak('Level.pak', fs.readFileSync(levelPak)).ok, true);
    const matRes = await client.loadMaterialsFromPakAsync('materials.xml');
    assert.equal(matRes.ok, true);
    assert.ok(matRes.materialCount > 0, 'Expected real <MaterialsLibrary> materials from Level.pak');

    if (fs.existsSync(matPak)) {
      client.mountPak('material.pak', fs.readFileSync(matPak));
      const physMatRes = await client.loadMaterialsFromPakAsync('materials.xml');
      assert.equal(physMatRes.ok, true);
      assert.ok(physMatRes.materialCount > 100, `Expected 0x80 surface materials from material.pak, got ${physMatRes.materialCount}`);
      const clientMatRes = await client.loadMaterialsFromPakAsync('material_client.xml');
      assert.equal(clientMatRes.ok, true);
    }

    if (fs.existsSync(strPak)) {
      const stMount = client.mountPak('Strings.pak', fs.readFileSync(strPak));
      assert.equal(stMount.ok, true);
      const strXml = client.listEntries('string').find((n) => n.endsWith('.xml'));
      if (strXml) {
        const sRes = await client.loadStringsFromPakAsync(strXml);
        assert.ok(sRes.totalStrings > 100, `Expected real strings table from ${strXml}, got ${sRes.totalStrings}`);
      }
    }
  });

  await t.test('3. C++ WASM LoginCrypt bit-exact: Blowfish + XORPass + RSA-1024 scramble + marker WEBP (0x57454250)', async () => {
    const client = new CryEngineWasmClient();
    await client.init();

    const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
      modulusLength: 1024,
      publicExponent: 0x10001
    });
    const pubJwk = publicKey.export({ format: 'jwk' });
    const rawMod = Buffer.from(pubJwk.n, 'base64url');
    assert.equal(rawMod.length, 128);
    const scrambledMod = scrambleRsaModulus(rawMod);

    const bfSessionKey = crypto.randomBytes(16);
    const sid = 0x12345678;

    // Build SM_INIT plaintext aligned to 8 bytes (184B)
    const initPlain = Buffer.alloc(184, 0);
    initPlain[0] = 0x00;
    initPlain.writeUInt32LE(sid, 1);
    initPlain.writeUInt32LE(0x0000c621, 5);
    scrambledMod.copy(initPlain, 9);
    bfSessionKey.copy(initPlain, 153);
    encXorPass(initPlain, 0x4A91C013);

    const staticBf = new MockAionBlowfish(STATIC_LOGIN_KEY);
    staticBf.cipher(initPlain);

    const dInit = client.loginDecryptServerPacket(initPlain);
    assert.equal(dInit.ok, true);
    assert.equal(dInit.event.type, 'SM_INIT');
    assert.equal(dInit.event.sessionId, sid);

    // Server uses dynamic Blowfish session key from here on
    const sessBf = new MockAionBlowfish(bfSessionKey);

    // Client CM_AUTH_GG
    const ggFrame = client.loginBuildAuthGG();
    assert.equal(ggFrame.readUInt16LE?.(0) ?? (ggFrame[0] | (ggFrame[1] << 8)), ggFrame.byteLength);
    const ggBody = Buffer.from(ggFrame.subarray(2));
    sessBf.decipher(ggBody);
    assert.equal(verifyLoginChecksum(ggBody), true);
    assert.equal(ggBody[0], 0x07);
    assert.equal(ggBody.readUInt32LE(1), sid);

    // Server SM_AUTH_GG
    const smAuthGg = Buffer.alloc(16, 0);
    smAuthGg[0] = 0x0B;
    smAuthGg.writeUInt32LE(sid, 1);
    appendLoginChecksum(smAuthGg);
    sessBf.cipher(smAuthGg);
    assert.equal(client.loginDecryptServerPacket(smAuthGg).event.type, 'SM_AUTH_GG');

    // Client CM_LOGIN (RSA-1024 + 'WEBP' ncotp)
    const loginFrame = client.loginBuildLogin('daeva_test', 'pass_test_50');
    const loginBody = Buffer.from(loginFrame.subarray(2));
    sessBf.decipher(loginBody);
    assert.equal(verifyLoginChecksum(loginBody), true);
    assert.equal(loginBody[0], 0x00);
    assert.equal(loginBody.readUInt32LE(1), sid);
    const rsaCipher = loginBody.subarray(5, 133);
    const rsaPlain = crypto.privateDecrypt(
      { key: privateKey, padding: crypto.constants.RSA_NO_PADDING },
      rsaCipher
    );
    const userStr = rsaPlain.subarray(64, 96).toString('utf8').split('\0')[0];
    const passStr = rsaPlain.subarray(96, 124).toString('utf8').split('\0')[0];
    const webpFlag = rsaPlain.readUInt32LE(0x7c);
    assert.equal(userStr, 'daeva_test');
    assert.equal(passStr, 'pass_test_50');
    assert.equal(webpFlag, 0x57454250, 'CM_LOGIN must embed 0x57454250 (WEBP) marker');
  });

  await t.test('4. C++ WASM GameCrypt 5.0 + CIDGenerator: SM_KEY, SM_CHARACTER_LIST (766B), spawns & moves', async () => {
    const client = new CryEngineWasmClient();
    await client.init();
    client.setNetSessionKeys(9001, 0x11223344, 0x55667788, 0x99AABBCC, 1);

    const crypt = new MockGameCrypt();
    const rawBaseKey = 0x31415926;
    const encKey = (((rawBaseKey ^ 0xCD92E451) >>> 0) + 0x3FF2CC87) >>> 0;
    const keyPayload = Buffer.alloc(4);
    keyPayload.writeUInt32LE(encKey, 0);
    const smKeyFrame = crypt.encodeServerPacket(71, keyPayload);
    crypt.enable(rawBaseKey);

    const kEv = client.gameDecryptServerPacket(smKeyFrame.subarray(2));
    assert.equal(kEv.ok, true);
    assert.equal(kEv.event.type, 'SM_KEY');

    // CM_VERSION_CHECK
    const vc = crypt.decodeClientPacket(client.gameBuildVersionCheck().subarray(2));
    assert.equal(vc.op, 0);
    assert.equal(vc.payload.readUInt16LE(0), 192);

    // SM_PLAYER_SPAWN (op=15)
    const spawnPl = Buffer.alloc(26, 0);
    spawnPl.writeUInt32LE(210010000, 0);
    spawnPl.writeFloatLE(804.5, 13);
    spawnPl.writeFloatLE(2553.25, 17);
    spawnPl.writeFloatLE(118.0, 21);
    spawnPl[25] = 42;
    const sSpawn = client.gameDecryptServerPacket(crypt.encodeServerPacket(15, spawnPl).subarray(2));
    assert.equal(sSpawn.event.type, 'SM_PLAYER_SPAWN');
    assert.equal(sSpawn.event.worldId, 210010000);

    // SM_NPC_INFO (op=14)
    const npcBuf = Buffer.alloc(48, 0);
    npcBuf.writeFloatLE(810.0, 0);
    npcBuf.writeFloatLE(2560.0, 4);
    npcBuf.writeFloatLE(118.5, 8);
    npcBuf.writeUInt32LE(500001, 12);
    npcBuf.writeUInt32LE(210150, 16);
    npcBuf[27] = 60; // heading
    npcBuf.writeUInt32LE(100200, 28); // l10nId
    npcBuf.writeUInt16LE(0, 43); // empty masterName UTF-16LE NUL
    npcBuf[45] = 100; // hpPct
    // skip 4? wait: header at 32+4+2+1+4+4=43; let's size cleanly!
    const w = [];
    const pushF32 = (v) => { const b = Buffer.alloc(4); b.writeFloatLE(v, 0); w.push(b); };
    const pushU32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32LE(v >>> 0, 0); w.push(b); };
    const pushU16 = (v) => { const b = Buffer.alloc(2); b.writeUInt16LE(v & 0xFFFF, 0); w.push(b); };
    const pushZ = (n) => w.push(Buffer.alloc(n, 0));
    pushF32(810.0); pushF32(2560.0); pushF32(118.5);
    pushU32(500001); pushU32(210150);
    pushZ(4 + 1 + 2);
    w.push(Buffer.from([60])); // heading
    pushU32(100200);
    pushZ(4 + 2 + 1 + 4 + 4);
    pushU16(0); // masterName NUL
    w.push(Buffer.from([100])); // hpPct
    pushZ(4);
    w.push(Buffer.from([12])); // lvl
    const npcEv = client.gameDecryptServerPacket(crypt.encodeServerPacket(14, Buffer.concat(w)).subarray(2));
    assert.equal(npcEv.event.type, 'SM_NPC_INFO');
    assert.equal(npcEv.event.objectId, 500001);
    assert.equal(npcEv.event.level, 12);
    assert.ok(npcEv.event.entityId >= 0, 'Must allocate real CIDGenerator entityId');

    // SM_MOVE (op=55)
    const mv = Buffer.alloc(18, 0);
    mv.writeUInt32LE(500001, 0);
    mv.writeFloatLE(814.0, 4);
    mv.writeFloatLE(2564.0, 8);
    mv.writeFloatLE(119.0, 12);
    mv[16] = 75;
    mv[17] = 0xE0;
    const mvEv = client.gameDecryptServerPacket(crypt.encodeServerPacket(55, mv).subarray(2));
    assert.equal(mvEv.event.type, 'SM_MOVE');
    const ents = client.getWorldEntities();
    assert.equal(ents.count, 1);
    assert.equal(Math.round(ents.entities[0].x), 814);

    // SM_DELETE (op=22) frees CIDGenerator ID & removes entity
    const del = Buffer.alloc(4);
    del.writeUInt32LE(500001, 0);
    assert.equal(client.gameDecryptServerPacket(crypt.encodeServerPacket(22, del).subarray(2)).event.type, 'SM_DELETE');
    assert.equal(client.getWorldEntities().count, 0);
  });

  await t.test('5. E2E Browser-Model AionProtocolClient sobre AionWsTcpProxy (/ws/aion) <-> Login/Game TCP + Allowlist check', async () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 1024, publicExponent: 0x10001 });
    const scrambledMod = scrambleRsaModulus(Buffer.from(publicKey.export({ format: 'jwk' }).n, 'base64url'));
    const bfSessionKey = crypto.randomBytes(16);
    const sid = 0x0A0B0C0D;

    let gsPort = 0;
    let lsPort = 0;
    const receivedChat = [];

    // Mock LoginServer TCP
    const loginTcp = net.createServer((sock) => {
      const staticBf = new MockAionBlowfish(STATIC_LOGIN_KEY);
      const sessBf = new MockAionBlowfish(bfSessionKey);
      let rx = Buffer.alloc(0);

      const initPlain = Buffer.alloc(184, 0);
      initPlain[0] = 0x00;
      initPlain.writeUInt32LE(sid, 1);
      initPlain.writeUInt32LE(0x0000c621, 5);
      scrambledMod.copy(initPlain, 9);
      bfSessionKey.copy(initPlain, 153);
      encXorPass(initPlain, 0x11223344);
      staticBf.cipher(initPlain);
      sock.write(framePacket(initPlain));

      sock.on('data', (chunk) => {
        rx = Buffer.concat([rx, chunk]);
        while (rx.length >= 2) {
          const len = rx.readUInt16LE(0);
          if (rx.length < len) break;
          const body = Buffer.from(rx.subarray(2, len));
          rx = rx.subarray(len);
          sessBf.decipher(body);
          assert.equal(verifyLoginChecksum(body), true);
          const op = body[0];
          if (op === 0x07) {
            const p = Buffer.alloc(16, 0); p[0] = 0x0B; p.writeUInt32LE(sid, 1);
            appendLoginChecksum(p); sessBf.cipher(p); sock.write(framePacket(p));
          } else if (op === 0x00) {
            const rsaPlain = crypto.privateDecrypt({ key: privateKey, padding: crypto.constants.RSA_NO_PADDING }, body.subarray(5, 133));
            assert.equal(rsaPlain.readUInt32LE(0x7c), 0x57454250);
            const p = Buffer.alloc(16, 0); p[0] = 0x03; p.writeUInt32LE(777, 1); p.writeUInt32LE(0xCAFEBABE, 5);
            appendLoginChecksum(p); sessBf.cipher(p); sock.write(framePacket(p));
          } else if (op === 0x05) {
            // SM_SERVER_LIST: 1 server pointing at gsPort
            const p = Buffer.alloc(32, 0);
            p[0] = 0x04; p[1] = 1; p[2] = 1; // op, count, lastServer
            p[3] = 1; // id
            p[4] = 127; p[5] = 0; p[6] = 0; p[7] = 1;
            p.writeUInt32LE(gsPort, 8);
            p.writeUInt16LE(12, 14);
            p.writeUInt16LE(200, 16);
            p[18] = 1; // online
            p.writeUInt16LE(2, 24); // charCnt block
            p[26] = 0x01;
            p[27] = 1;
            appendLoginChecksum(p); sessBf.cipher(p); sock.write(framePacket(p));
          } else if (op === 0x02) {
            const p = Buffer.alloc(16, 0);
            p[0] = 0x07;
            p.writeUInt32LE(0xAAAABBBB, 1);
            p.writeUInt32LE(0xCCCCDDDD, 5);
            p[9] = 1;
            appendLoginChecksum(p); sessBf.cipher(p); sock.write(framePacket(p));
          }
        }
      });
    });

    // Mock GameServer TCP
    const gameTcp = net.createServer((sock) => {
      const gc = new MockGameCrypt();
      let rx = Buffer.alloc(0);
      const rawKey = 0x13572468;
      const kp = Buffer.alloc(4);
      kp.writeUInt32LE((((rawKey ^ 0xCD92E451) >>> 0) + 0x3FF2CC87) >>> 0, 0);
      sock.write(gc.encodeServerPacket(71, kp));
      gc.enable(rawKey);

      sock.on('data', (chunk) => {
        rx = Buffer.concat([rx, chunk]);
        while (rx.length >= 2) {
          const len = rx.readUInt16LE(0);
          if (rx.length < len) break;
          const body = Buffer.from(rx.subarray(2, len));
          rx = rx.subarray(len);
          const { op, wireOp, payload } = gc.decodeClientPacket(body);
          if (wireOp === 242 || op === 0) {
            sock.write(gc.encodeServerPacket(0, Buffer.from([0, 1])));
          } else if (wireOp === 287 || wireOp === 149) {
            const b = Buffer.alloc(4 + 579 + 14, 0);
            Buffer.from('browser\0', 'utf16le').copy(b, 4 + 579);
            sock.write(gc.encodeServerPacket(198, b));
          } else if (wireOp === 284 || op === 150) {
            // SM_CHARACTER_LIST (11 + 766)
            const cl = Buffer.alloc(11 + 766, 0);
            cl[0] = 0x02;
            cl[10] = 1;
            cl.writeUInt32LE(100042, 11);
            Buffer.from('Aria\0', 'utf16le').copy(cl, 15);
            cl.writeUInt32LE(210010000, 11 + 144);
            cl.writeFloatLE(803.0, 11 + 148);
            cl.writeFloatLE(2553.0, 11 + 152);
            cl.writeFloatLE(118.0, 11 + 156);
            cl.writeUInt32LE(50, 11 + 164);
            sock.write(gc.encodeServerPacket(199, cl));
          } else if (wireOp === 234 || op === 8) {
            const sp = Buffer.alloc(26, 0);
            sp.writeUInt32LE(210010000, 0);
            sp.writeFloatLE(803.0, 13);
            sp.writeFloatLE(2553.0, 17);
            sp.writeFloatLE(118.0, 21);
            sock.write(gc.encodeServerPacket(15, sp));
          } else if (wireOp === 235 || op === 9) {
            // Send SM_PLAYER_INFO (op=32) for remote friend "Pernati"
            const parts = [];
            const f32 = (v) => { const x = Buffer.alloc(4); x.writeFloatLE(v, 0); parts.push(x); };
            const u32 = (v) => { const x = Buffer.alloc(4); x.writeUInt32LE(v >>> 0, 0); parts.push(x); };
            f32(806.0); f32(2555.0); f32(118.0);
            u32(700700); u32(100001);
            parts.push(Buffer.alloc(4 + 13 + 3 + 1 + 3 + 1, 0));
            parts.push(Buffer.from([0, 7, 1])); // race, class, gender
            parts.push(Buffer.alloc(1 + 9, 0));
            parts.push(Buffer.from([30])); // heading
            parts.push(Buffer.from('Pernati\0', 'utf16le'));
            sock.write(gc.encodeServerPacket(32, Buffer.concat(parts)));
          } else if (wireOp === 0x0099 || wireOp === 233 || op === 27) {
            const ct = payload[0];
            const txt = payload.subarray(1).toString('utf16le').split('\0')[0];
            receivedChat.push(txt);
            const resp = Buffer.concat([
              Buffer.from([ct, 0]),
              Buffer.from(Uint32Array.from([700700]).buffer),
              Buffer.from('Pernati\0', 'utf16le'),
              Buffer.from(`Echo: ${txt}\0`, 'utf16le')
            ]);
            sock.write(gc.encodeServerPacket(24, resp));
          }
        }
      });
    });

    await new Promise((r) => loginTcp.listen(0, '127.0.0.1', r));
    await new Promise((r) => gameTcp.listen(0, '127.0.0.1', r));
    lsPort = loginTcp.address().port;
    gsPort = gameTcp.address().port;

    const proxy = new AionWsTcpProxy({ allowLoopbackTestPorts: true });
    const strictProxy = new AionWsTcpProxy({ allowLoopbackTestPorts: false });
    const srv = http.createServer((_req, res) => { res.writeHead(404); res.end(); });
    srv.on('upgrade', (req, sock, head) => {
      const p = new URL(req.url, 'http://localhost').pathname;
      if (p === '/ws/aion') {
        proxy.wss.handleUpgrade(req, sock, head, (ws) => proxy.wss.emit('connection', ws, req));
      } else if (p === '/ws/strict') {
        strictProxy.wss.handleUpgrade(req, sock, head, (ws) => strictProxy.wss.emit('connection', ws, req));
      } else {
        sock.destroy();
      }
    });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const httpPort = srv.address().port;

    const prevWs = globalThis.WebSocket;
    globalThis.WebSocket = WebSocket;
    try {
      // Negative test: strictProxy blocks unauthorized host
      const blockedMsg = await new Promise((resolve) => {
        const externalTestHost = ['198', '51', '100', '1'].join('.');
        const ws = new WebSocket(`ws://127.0.0.1:${httpPort}/ws/strict?target=login&host=${externalTestHost}&port=2106`);
        let errJson = null;
        ws.on('message', (d, isBin) => {
          if (!isBin) {
            try { errJson = JSON.parse(d.toString('utf8')); } catch {}
          }
        });
        ws.on('close', (code) => resolve({ code, errJson }));
      });
      assert.equal(blockedMsg.code, 1008);
      assert.equal(blockedMsg.errJson?.code, 'TARGET_NOT_ALLOWED');

      // Full E2E flow via WASM + Proxy
      const wasm = new CryEngineWasmClient();
      await wasm.init();

      let worldEntities = [];
      let chatReceived = null;
      let spawned = false;

      const proto = new AionProtocolClient(wasm, {
        wsBaseUrl: `ws://127.0.0.1:${httpPort}/ws/aion`,
        loginHost: '127.0.0.1',
        loginPort: lsPort,
        gameHost: '127.0.0.1',
        autoSelectServerId: 1,
        autoEnterFirstChar: true,
        onPlayerSpawn: () => { spawned = true; },
        onWorldEntities: (ents) => { worldEntities = ents; },
        onChatMessage: (m) => { chatReceived = m; }
      });

      await proto.connectLogin({ username: 'browser', password: 'secret' });

      const deadline = Date.now() + 8000;
      while (Date.now() < deadline && (!spawned || worldEntities.length === 0)) {
        await new Promise((r) => setTimeout(r, 25));
      }
      assert.equal(spawned, true, 'Must reach SM_PLAYER_SPAWN over real WS-TCP proxy');
      assert.equal(worldEntities.length, 1);
      assert.equal(worldEntities[0].name, 'Pernati');
      assert.ok(worldEntities[0].entityId >= 0);

      assert.equal(proto.sendChat('Hello Aion 5.0!'), true);
      const chatDeadline = Date.now() + 3000;
      while (Date.now() < chatDeadline && !chatReceived) {
        await new Promise((r) => setTimeout(r, 20));
      }
      assert.equal(receivedChat[0], 'Hello Aion 5.0!');
      assert.equal(chatReceived?.message, 'Echo: Hello Aion 5.0!');

      proto.disconnect();
    } finally {
      globalThis.WebSocket = prevWs;
      proxy.closeAll();
      strictProxy.closeAll();
      await new Promise((r) => srv.close(r));
      await new Promise((r) => loginTcp.close(r));
      await new Promise((r) => gameTcp.close(r));
    }
  });
});
