import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

import {
  buildL10nMob,
  createCryPakZipBuffer
} from '../ferramentas/mobile-l10n/build_l10n_mob.mjs';
import { ClientVfsService } from '../../Código Fonte - Aion Web Port/backend/ClientVfsService.js';
import { computePakMountMeta } from '../../Código Fonte - Aion Web Port/backend/vfs/ClientConfigParsers.js';
import { MobileHudLayoutController } from '../../Código Fonte - Aion Web Port/frontend/js/ui/mobile/MobileHudLayoutController.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..', '..', 'Código Fonte - Aion Web Port');

test('Fase 5 (Etapa 10) - build_l10n_mob creates L10N/MOB cleanly without altering source L10N/BRA SHA-256 and VFS isolates priorities', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aion-mob-l10n-'));
  try {
    const braDataDir = path.join(tmpRoot, 'L10N', 'BRA', 'Data');
    const braTexDir = path.join(tmpRoot, 'L10N', 'BRA', 'Textures');
    fs.mkdirSync(braDataDir, { recursive: true });
    fs.mkdirSync(braTexDir, { recursive: true });

    const braDataPak = createCryPakZipBuffer([{ name: 'strings/client_strings.xml', data: '<strings lang="BRA"/>' }]);
    const braTexPak = createCryPakZipBuffer([{ name: 'textures/ui/sample.dds', data: Buffer.from('DDS ') }]);
    const braDataPath = path.join(braDataDir, 'Data.pak');
    fs.writeFileSync(braDataPath, braDataPak);
    fs.writeFileSync(path.join(braTexDir, 'Textures.pak'), braTexPak);
    fs.writeFileSync(path.join(tmpRoot, 'L10N', 'BRA', 'BRA.pak'), createCryPakZipBuffer([{ name: 'lang.txt', data: 'BRA' }]));

    const shaBefore = crypto.createHash('sha256').update(fs.readFileSync(braDataPath)).digest('hex');

    const manifest = buildL10nMob({
      clientRoot: tmpRoot,
      preferredSourceLang: 'BRA',
      useHardlink: false
    });

    const shaAfter = crypto.createHash('sha256').update(fs.readFileSync(braDataPath)).digest('hex');
    assert.equal(shaAfter, shaBefore, 'L10N/BRA/Data/Data.pak MUST remain 100% byte-identical');
    assert.equal(manifest.sourceLanguage, 'BRA');
    assert.equal(manifest.sourceIntegrityVerified, true);
    assert.ok(fs.existsSync(path.join(tmpRoot, 'L10N', 'MOB', 'Data', 'Data.pak')));
    assert.ok(fs.existsSync(path.join(tmpRoot, 'L10N', 'MOB', 'Data', 'ui_mobile.pak')));
    assert.ok(fs.existsSync(path.join(tmpRoot, 'L10N', 'MOB', 'mob_manifest.json')));

    const vfs = new ClientVfsService();
    const mobScan = vfs.discoverPaks(tmpRoot, true, 'MOB');
    assert.equal(mobScan.activeLanguage, 'MOB');
    const uiMobPak = mobScan.items.find((p) => p.key === 'l10n/mob/data/ui_mobile.pak');
    const dataMobPak = mobScan.items.find((p) => p.key === 'l10n/mob/data/data.pak');
    const braInMob = mobScan.items.find((p) => p.key === 'l10n/bra/data/data.pak');
    assert.equal(uiMobPak?.priority, 70, 'Mobile ui_mobile.pak must mount at override priority 70');
    assert.equal(dataMobPak?.priority, 60, 'Mobile Data.pak must mount at priority 60');
    assert.equal(braInMob?.priority, 5, 'Desktop BRA must stay inactive (priority 5) when MOB is active');

    // Desktop BRA remains unaffected
    const deskMeta = computePakMountMeta('L10N/MOB/Data/ui_mobile.pak', 'BRA');
    assert.equal(deskMeta.priority, 5, 'Desktop BRA must ignore L10N/MOB (priority 5)');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Fase 5 (Etapa 10/11) - MobileHudLayoutController mounts Asian 4-quadrant touch-first HUD & Android WebView container exists', () => {
  // Minimal DOM stub for MobileHudLayoutController verification
  const makeEl = (tag) => {
    const el = {
      tagName: String(tag).toUpperCase(),
      id: '',
      className: '',
      style: {},
      dataset: {},
      children: [],
      textContent: '',
      innerHTML: '',
      title: '',
      type: '',
      classList: {
        _set: new Set(),
        add(...cs) { cs.forEach((c) => this._set.add(c)); },
        remove(...cs) { cs.forEach((c) => this._set.delete(c)); },
        toggle(c, f) { if (f === undefined) { this._set.has(c) ? this._set.delete(c) : this._set.add(c); } else if (f) this._set.add(c); else this._set.delete(c); },
        contains(c) { return this._set.has(c); }
      },
      appendChild(c) { this.children.push(c); c.parentNode = this; return c; },
      removeChild(c) { const idx = this.children.indexOf(c); if (idx >= 0) this.children.splice(idx, 1); },
      remove() { if (this.parentNode) this.parentNode.removeChild(this); },
      addEventListener(ev, fn) { (this._listeners ||= {})[ev] = fn; },
      querySelector() { return null; },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 104, height: 104 }),
      getContext: () => ({ clearRect() {}, drawImage() {} })
    };
    return el;
  };
  const prevDoc = globalThis.document;
  const body = makeEl('body');
  globalThis.document = {
    body,
    createElement: makeEl,
    getElementById: () => null
  };
  try {
    let triggeredSlot = null;
    let castPayload = null;
    const cryUiStub = {
      wasm: {
        uiScreens: {
          mobileHudProfile: {
            tree: {
              tag: 'MobileHudProfile',
              children: [
                { tag: 'SkillArc', attrs: { slots: '5', arcRadius: '98', longPressMs: '280', secondaryBarOffset: '1', maxChainSlots: '5' } },
                { tag: 'MiniMap', attrs: { diameter: '108' } }
              ]
            }
          }
        },
        lookupSkillById: (sid) => ({ skillId: sid, name: `Skill_${sid}`, iconName: `icon_${sid}.dds`, chainCategory: sid === 201 ? 'cat_add_1' : '' }),
        chainQueryNext: (cat) => (cat === 'cat_add_1'
          ? [{ skillId: 301, name: 'Chain Strike I', reqLevel: 1 }, { skillId: 302, name: 'Chain Finisher II', reqLevel: 1 }]
          : [])
      },
      protocol: {
        selectedChar: { name: 'Elyotaqa', classId: 1, objectId: 1001 },
        selectedTarget: { objectId: 9001, name: 'Training Dummy', level: 1 },
        sendCastSpell(payload) { castPayload = payload; return true; }
      },
      scene: { activeKeys: new Set(), captureCharacterPortraitTo2D() {} },
      _quickbars: [
        [{ type: 'attack', label: 'Atk' }, { type: 'skill', skillId: 101, label: 'Slash', shortLabel: 'Slsh' }],
        [null, { type: 'skill', skillId: 201, label: 'Ferocious Strike', shortLabel: 'Fero', chainCategory: 'cat_add_1' }],
        []
      ],
      _skillCooldowns: new Map(),
      triggerQuickbarSlot(bar, slot) { triggeredSlot = [bar, slot]; return true; }
    };
    const host = makeEl('div');
    const mob = new MobileHudLayoutController(cryUiStub);
    const root = mob.mount(host);
    assert.ok(root, 'Mobile HUD root should mount');
    assert.equal(body.classList.contains('aion-mobile-hud-active'), true);
    assert.equal(mob.mobProfile.loadedFromPak, true, 'Mobile HUD must parse L10N/MOB XML profile');
    assert.equal(mob._skillBtns.length, 5, 'Must render authentic 5 main skill slots in a curved semi-arc');

    mob.syncStats({ currentHp: 1200, maxHp: 1625, currentMp: 180, maxMp: 230, level: 1, exp: 50, maxExp: 100 });
    assert.equal(mob._els.hpTxt.textContent, '1,200/1,625');
    assert.equal(mob._els.expRing.textContent, '50%');

    mob.syncTarget({ objectId: 9001, name: 'Training Dummy', level: 1, hpPercent: 64 });
    assert.equal(mob._els.targetBox.style.display, 'flex');
    assert.equal(mob._els.tgtName.textContent, 'Lv1 Training Dummy');

    mob._skillBtns[0].btn._listeners.click({ stopPropagation() {} });
    assert.deepEqual(triggeredSlot, [0, 1], 'Tapping main semi-arc slot 1 must trigger quickbar slot [0, 1]');

    // Verify Long-Press opens Additional Skill Slot AND renders its chains horizontally above the semi-arc
    const lpState = mob.skillArc.openLongPressForSlot(1, 1);
    assert.equal(lpState.additionalInfo.entry.skillId, 201, 'Long-press must reveal linked secondary skill 201');
    assert.equal(mob.skillArc.additionalSlotEl.style.display, 'flex', 'Additional slot must become visible on long-press');
    assert.equal(mob.skillArc.chainRowEl.style.display, 'flex', 'Horizontal chain row above semi-arc must open on long-press');
    assert.equal(mob.skillArc.chainRowEl.children.length, 2, 'Additional slot chains must render in the horizontal chain row');
    mob.skillArc.chainRowEl.children[0]._listeners.click({ stopPropagation() {} });
    assert.equal(castPayload?.spellId, 301, 'Tapping chain skill in horizontal row must cast chain skill 301');

    mob.destroy();
    assert.equal(body.classList.contains('aion-mobile-hud-active'), false, 'Destroying mobile HUD must remove body class cleanly');
  } finally {
    globalThis.document = prevDoc;
  }

  // Verify APK Android WebView container files exist with hardware acceleration & JS bridge
  const manifestXml = fs.readFileSync(path.join(ROOT_DIR, 'android-webview', 'app', 'src', 'main', 'AndroidManifest.xml'), 'utf8');
  const mainKt = fs.readFileSync(path.join(ROOT_DIR, 'android-webview', 'app', 'src', 'main', 'java', 'com', 'aionwebport', 'client', 'MainActivity.kt'), 'utf8');
  assert.ok(manifestXml.includes('android:hardwareAccelerated="true"'));
  assert.ok(manifestXml.includes('android:screenOrientation="sensorLandscape"'));
  assert.ok(mainKt.includes('AionAndroidWebView'));
  assert.ok(mainKt.includes('__aionAndroidLifecycle'));
});
