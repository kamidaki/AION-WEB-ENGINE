import test from 'node:test';
import assert from 'node:assert/strict';

import {
  HudConditionManager,
  HudElementState
} from '../../Código Fonte - Aion Web Port/frontend/js/ui/hud/HudConditionManager.js';
import {
  buildProfile28AttributeGroups
} from '../../Código Fonte - Aion Web Port/frontend/js/ui/dialogs/ProfileTabsRenderer.js';
import {
  VersionDllSessionState
} from '../../Código Fonte - Aion Web Port/frontend/js/net/VersionDllProtocolBridge.js';

test('Fase 2 (Etapa 6) - HudConditionManager enforces 5 states for Fly Gauge, Start Bar, Game Menu, Profile & Chat', () => {
  const mgr = new HudConditionManager();
  const vdll = new VersionDllSessionState();

  // 1. Lv1 in Sanctum Gate (no freefly) -> Fly button VISIBLE_DISABLED, Start Bar strictly 5 core icons
  vdll.onVersionCheckServerId(1); // GameForge
  const flyLv1 = mgr.evaluateFlyGauge({
    versionDllState: vdll,
    stats: { level: 1, hp: 1625, maxHp: 1625, fp: 60, maxFp: 60 },
    worldId: 110010000,
    levelName: 'lc1a'
  });
  assert.equal(flyLv1.state, HudElementState.VISIBLE_DISABLED);
  assert.equal(flyLv1.reason, 'REQUIRES_DAEVA_LV10');

  // 2. Daeva Lv10+ in Abyss (400010000) -> Fly button VISIBLE_ENABLED; low FP triggers critical severity
  const flyAbyss = mgr.evaluateFlyGauge({
    versionDllState: vdll,
    stats: { level: 25, hp: 2400, maxHp: 2400, fp: 10, maxFp: 60 },
    worldId: 400010000,
    levelName: 'ab1',
    isFlying: true
  });
  assert.equal(flyAbyss.state, HudElementState.VISIBLE_ENABLED);
  assert.equal(flyAbyss.severity, 'critical');
  assert.equal(flyAbyss.isFlying, true);

  // 3. FreeFly capability bit enables flight even at Lv1
  vdll.applyServerCapabilities(0x01);
  const flyFree = mgr.evaluateFlyGauge({
    versionDllState: vdll,
    stats: { level: 1, hp: 1625, maxHp: 1625, fp: 60, maxFp: 60 },
    worldId: 110010000,
    levelName: 'lc1a'
  });
  assert.equal(flyFree.state, HudElementState.VISIBLE_ENABLED);
  assert.equal(flyFree.canFly, true);

  // 4. Start Bar GameForge: strictly 5 core icons, default_quna HIDDEN, etc_mail appears ONLY with unread mail
  const barNoMail = mgr.evaluateStartBar({
    versionDllState: vdll,
    protocol: { mailboxState: { unreadCount: 0 } }
  });
  assert.equal(barNoMail.states.get('default_quna'), HudElementState.HIDDEN);
  assert.equal(barNoMail.states.get('etc_mail'), HudElementState.HIDDEN);
  assert.deepEqual(barNoMail.visibleBottomRow, [
    'default_highcraft', 'default_exchange', 'default_devapass', 'default_aionlook', 'default_game_menu'
  ]);

  const barWithMail = mgr.evaluateStartBar({
    versionDllState: vdll,
    protocol: { mailboxState: { unreadCount: 2 } }
  });
  assert.equal(barWithMail.states.get('etc_mail'), HudElementState.CONDITIONALLY_AVAILABLE);
  assert.deepEqual(barWithMail.visibleTopRow, ['etc_mail']);

  // 5. Game Menu Global cleanup hides Aion Today / Aion Shop / Switch Channel; Combat disables Logout
  assert.equal(mgr.evaluateSystemMenuItem('menu_schedule', { versionDllState: vdll }), HudElementState.HIDDEN);
  assert.equal(mgr.evaluateSystemMenuItem('menu_quna', { versionDllState: vdll }), HudElementState.HIDDEN);
  assert.equal(mgr.evaluateSystemMenuItem('menu_channel_change', { versionDllState: vdll }), HudElementState.HIDDEN);
  assert.equal(mgr.evaluateSystemMenuItem('cha_info', { versionDllState: vdll }), HudElementState.VISIBLE_ENABLED);
  assert.equal(mgr.evaluateSystemMenuItem('menu_logout', { versionDllState: vdll, inCombat: true }), HudElementState.TEMPORARILY_UNAVAILABLE);

  // 6. Battle Royale (GSID=3) trims Start Bar to 3 core icons, hides BR menus & locks chat when noChat=true
  vdll.resetSession();
  vdll.onVersionCheckServerId(3);
  vdll.applyServerCapabilities(0x02 | 0x04 | 0x08);
  const barBr = mgr.evaluateStartBar({ versionDllState: vdll });
  assert.deepEqual(barBr.visibleBottomRow, ['default_devapass', 'default_aionlook', 'default_game_menu']);
  assert.equal(mgr.evaluateSystemMenuItem('menu_region', { versionDllState: vdll }), HudElementState.HIDDEN);
  assert.equal(mgr.evaluateChatInput({ versionDllState: vdll }).state, HudElementState.TEMPORARILY_UNAVAILABLE);

  // 7. Profile [P] tabs: Motion visible, Account Information hidden per Version.dll
  const profTabs = mgr.evaluateProfileTabs({ versionDllState: vdll });
  assert.equal(profTabs.tabbtn_custom_motion, HudElementState.VISIBLE_ENABLED);
  assert.equal(profTabs.tabbtn_account_info, HudElementState.HIDDEN);
});

test('Fase 2 (Etapa 5) - Profile [P] builds all 28 real SM_STATS_INFO attributes across 4 groups', () => {
  const sampleStats = {
    level: 50,
    hp: 6420, maxHp: 6420,
    mp: 3180, maxMp: 3180,
    dp: 2000, maxDp: 4000,
    combatTalent: 4285,
    mainHandPAtk: 512, offHandPAtk: 140,
    mainHandPAcc: 2150, mainHandPCrit: 480,
    attackSpeed: 1300,
    magicBoost: 1420, magicAccuracy: 1620, magicCrit: 120, magicAttack: 290,
    castSpeed: 900, healingBoost: 150,
    physicalDefence: 1850, evasion: 1720, parry: 2010, block: 2240,
    magicResist: 1540, magicSuppression: 680, concentration: 100,
    strikeResist: 110, spellResist: 95, pCritDamReduce: 40, mCritDamReduce: 35,
    speed: 7.2
  };
  const groups = buildProfile28AttributeGroups(sampleStats, { level: 50 }, {}, false);
  assert.equal(groups.length, 4);
  const totalRows = groups.reduce((acc, g) => acc + g.rows.length, 0);
  assert.equal(totalRows, 28, 'Profile [P] must display all 28 authentic attributes');
  const flat = new Map(groups.flatMap((g) => g.rows));
  assert.equal(flat.get('Main Hand'), '512');
  assert.equal(flat.get('Off Hand'), '140');
  assert.equal(flat.get('Parry'), '2,010');
  assert.equal(flat.get('Block'), '2,240');
  assert.equal(flat.get('Magic Supp.'), '680');
  assert.equal(flat.get('Speed'), '7.2');
});
