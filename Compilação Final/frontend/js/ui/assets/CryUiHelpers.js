// frontend/js/ui/assets/CryUiHelpers.js
// Shared CryEngine UI constants, class emblems/video mapping, server status skins, color packing & keypad shuffle.

export const LAST_CHAR_STORAGE_KEY = 'aion_last_selected_char_id';

export const CLASS_SKILL_VIDEO_PREFIX = {
  0: 'Fight',
  1: 'Gladiator',
  2: 'Templar',
  3: 'Assassin',
  4: 'Assassin',
  5: 'Ranger',
  6: 'Sorcerer',
  7: 'Sorcerer',
  8: 'Spiritmaster',
  9: 'Cleric',
  10: 'Cleric',
  11: 'Chanter',
  12: 'Thunder',
  13: 'Thunder',
  15: 'Fight',
  16: 'Fight',
  17: 'Lumines',
  18: 'Lumines',
  19: 'Lumines',
  20: 'Lumines',
  21: 'Gunner',
  22: 'Gunner',
  24: 'Runeblade',
  25: 'Runeblade'
};

export function getClassSkillVideos(classId) {
  const prefix = CLASS_SKILL_VIDEO_PREFIX[Number(classId)] || 'Gladiator';
  return [1, 2, 3].map((idx) => {
    const filename = `${prefix}_0${idx}.bik`;
    return {
      index: idx,
      filename,
      relPath: `L10N/BRA/Data/CutScene/skill/${filename}`,
      url: `/api/byoc/video?path=${encodeURIComponent(filename)}`
    };
  });
}

export function resolveClassSymbolState(classId) {
  const cid = Number(classId);
  if (cid === 0 || cid === 1 || cid === 2) return '0'; // Warrior / Gladiator / Templar
  if (cid === 3 || cid === 4 || cid === 5) return '1'; // Scout / Assassin / Ranger
  if (cid === 6 || cid === 7 || cid === 8) return '2'; // Mage / Sorcerer / Spiritmaster
  if (cid === 9 || cid === 10 || cid === 11) return '3'; // Priest / Cleric / Chanter
  return '4'; // Technist / Muse / Painter / Luminess
}

export function resolveServerStatusSkinName(srv = {}) {
  if (srv.online === false) return 'v2_server_status_Gray';
  const load = Number(srv.loadLevel || 0);
  if (load >= 3) return 'v2_server_status_Red';
  if (load === 2) return 'v2_server_status_Orange';
  if (load === 1) return 'v2_server_status_Yellow';
  return 'v2_server_status_Green';
}

export function packRgbBytesToAionColor([r, g, b]) {
  // Windows COLORREF 0xAABBGGRR matching Aion PlayerAppearance wire format
  return ((0xFF << 24) | ((b & 0xFF) << 16) | ((g & 0xFF) << 8) | (r & 0xFF)) >>> 0;
}

export function aionColorToCssHex(val, fallback = '#dfc4b4') {
  const v = Number(val) >>> 0;
  if (!v) return fallback;
  const r = v & 0xFF;
  const g = (v >>> 8) & 0xFF;
  const b = (v >>> 16) & 0xFF;
  return '#' + [r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('');
}

export function shuffleKeypadDigits(rng = Math.random) {
  const digits = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
  for (let i = digits.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = digits[i];
    digits[i] = digits[j];
    digits[j] = tmp;
  }
  return digits;
}

