// public/js/ui/CursorManager.js
// AION WEB ENGINE — Authentic Native Cursor System
// Maps interactive UI & 3D world picking hover states to extracted client cursor assets.

export const CursorState = {
  BASIC: 'basic',
  ATTACK: 'attack',
  NON_ATTACK: 'non_attack',
  COMMUNICATION: 'communication',
  NON_COMMUNICATION: 'non_communication',
  LOOT: 'loot_item',
  NON_LOOT: 'non_loot_item',
  ITEM: 'item',
  NON_ITEM: 'non_item',
  MOVE: 'move',
  NON_MOVE: 'nonmove',
  POINT_MOVE: 'pointmove',
  DOOR: 'door',
  NON_DOOR: 'non_door',
  TRADE: 'trade',
  CAMERA: 'camera',
  ROTATE: 'rotate',
  COLLECT_AXE: 'collect_axe',
  NON_COLLECT_AXE: 'non_collect_axe',
  COLLECT_HOE: 'collect_hoe',
  NON_COLLECT_HOE: 'non_collect_hoe',
  COLLECT_FISHING: 'collect_fishing',
  NON_COLLECT_FISHING: 'non_collect_fishing',
  COLLECT_MANDREL: 'collect_mandrel',
  COLLECT_SAW: 'collect_saw',
  COLLECT_SICKLE: 'collect_sickle',
  CRAFT: 'craft',
  NON_CRAFT: 'non_craft',
  ENCHANT: 'enchant',
  NON_ENCHANT: 'non_enchant',
  DYE: 'dye',
  NON_DYE: 'non_dye',
  TOYPET: 'toypet',
  NON_TOYPET: 'non_toypet',
  POLYMORPH: 'polymorph',
  NON_POLYMORPH: 'non_polymorph',
  WORK: 'work',
  NON_WORK: 'non_work',
  GLASS: 'glass',
  INDICATOR: 'indicator',
  COOP: 'coop',
  PACK: 'pack',
  NON_PACK: 'non_pack',
  RESIZE_WIDTH: 'width',
  RESIZE_LENGTH: 'length',
  RESIZE_DIAG_A: 'diagonal_a',
  RESIZE_DIAG_B: 'diagonal_b'
};

const CURSOR_CONFIG = {
  [CursorState.BASIC]: { file: 'cursor_basic.png', hotX: 2, hotY: 2 },
  [CursorState.ATTACK]: { file: 'cursor_attack.png', hotX: 2, hotY: 2 },
  [CursorState.NON_ATTACK]: { file: 'cursor_non_attack.png', hotX: 2, hotY: 2 },
  [CursorState.COMMUNICATION]: { file: 'cursor_communication.png', hotX: 2, hotY: 2 },
  [CursorState.NON_COMMUNICATION]: { file: 'cursor_non_communication.png', hotX: 2, hotY: 2 },
  [CursorState.LOOT]: { file: 'cursor_loot_item.png', hotX: 5, hotY: 2 },
  [CursorState.NON_LOOT]: { file: 'cursor_non_loot_item.png', hotX: 5, hotY: 2 },
  [CursorState.ITEM]: { file: 'cursor_item.png', hotX: 5, hotY: 2 },
  [CursorState.NON_ITEM]: { file: 'cursor_non_item.png', hotX: 5, hotY: 2 },
  [CursorState.MOVE]: { file: 'cursor_move.png', hotX: 16, hotY: 16 },
  [CursorState.NON_MOVE]: { file: 'cursor_nonmove.png', hotX: 16, hotY: 16 },
  [CursorState.POINT_MOVE]: { file: 'cursor_pointmove.png', hotX: 16, hotY: 16 },
  [CursorState.DOOR]: { file: 'cursor_door.png', hotX: 8, hotY: 2 },
  [CursorState.NON_DOOR]: { file: 'cursor_non_door.png', hotX: 8, hotY: 2 },
  [CursorState.TRADE]: { file: 'cursor_trade.png', hotX: 8, hotY: 8 },
  [CursorState.CAMERA]: { file: 'cursor_camera.png', hotX: 16, hotY: 16 },
  [CursorState.ROTATE]: { file: 'cursor_rotate.png', hotX: 16, hotY: 16 },
  [CursorState.COLLECT_AXE]: { file: 'cursor_collect_axe.png', hotX: 4, hotY: 4 },
  [CursorState.NON_COLLECT_AXE]: { file: 'cursor_non_collect_axe.png', hotX: 4, hotY: 4 },
  [CursorState.COLLECT_HOE]: { file: 'cursor_collect_hoe.png', hotX: 4, hotY: 4 },
  [CursorState.NON_COLLECT_HOE]: { file: 'cursor_non_collect_hoe.png', hotX: 4, hotY: 4 },
  [CursorState.COLLECT_FISHING]: { file: 'cursor_collect_fishing.png', hotX: 4, hotY: 4 },
  [CursorState.NON_COLLECT_FISHING]: { file: 'cursor_non_collect_fishing.png', hotX: 4, hotY: 4 },
  [CursorState.COLLECT_MANDREL]: { file: 'cursor_collect_mandrel.png', hotX: 4, hotY: 4 },
  [CursorState.COLLECT_SAW]: { file: 'cursor_collect_saw.png', hotX: 4, hotY: 4 },
  [CursorState.COLLECT_SICKLE]: { file: 'cursor_collect_sickle.png', hotX: 4, hotY: 4 },
  [CursorState.CRAFT]: {
    file: 'cursor_craft01.png',
    frames: [
      'cursor_craft01.png',
      'cursor_craft02.png',
      'cursor_craft03.png',
      'cursor_craft04.png',
      'cursor_craft05.png'
    ],
    hotX: 4,
    hotY: 4
  },
  [CursorState.NON_CRAFT]: {
    file: 'cursor_non_craft01.png',
    frames: [
      'cursor_non_craft01.png',
      'cursor_non_craft02.png',
      'cursor_non_craft03.png',
      'cursor_non_craft04.png',
      'cursor_non_craft05.png'
    ],
    hotX: 4,
    hotY: 4
  },
  [CursorState.ENCHANT]: {
    file: 'mouse_cursor_enchant01.png',
    frames: [
      'mouse_cursor_enchant01.png',
      'mouse_cursor_enchant02.png',
      'cursor_enchant05.png',
      'cursor_enchant06.png'
    ],
    hotX: 4,
    hotY: 4
  },
  [CursorState.NON_ENCHANT]: {
    file: 'mouse_cursor_cannot_enchant01.png',
    frames: ['mouse_cursor_cannot_enchant01.png', 'mouse_cursor_cannot_enchant02.png'],
    hotX: 4,
    hotY: 4
  },
  [CursorState.DYE]: {
    file: 'mouse_cursor_dye01.png',
    frames: ['mouse_cursor_dye01.png', 'mouse_cursor_dye02.png'],
    hotX: 4,
    hotY: 4
  },
  [CursorState.NON_DYE]: {
    file: 'mouse_cursor_cannot_dye01.png',
    frames: ['mouse_cursor_cannot_dye01.png', 'mouse_cursor_cannot_dye02.png'],
    hotX: 4,
    hotY: 4
  },
  [CursorState.TOYPET]: { file: 'mouse_cursor_toypet_feed.png', hotX: 4, hotY: 4 },
  [CursorState.NON_TOYPET]: { file: 'mouse_cursor_toypet_cannot_feed.png', hotX: 4, hotY: 4 },
  [CursorState.POLYMORPH]: { file: 'cursor_polymorph01.png', hotX: 4, hotY: 4 },
  [CursorState.NON_POLYMORPH]: { file: 'cursor_non_polymorph01.png', hotX: 4, hotY: 4 },
  [CursorState.WORK]: { file: 'cursor_work.png', hotX: 4, hotY: 4 },
  [CursorState.NON_WORK]: { file: 'cursor_non_work.png', hotX: 4, hotY: 4 },
  [CursorState.GLASS]: { file: 'cursor_glass.png', hotX: 6, hotY: 6 },
  [CursorState.INDICATOR]: { file: 'cursor_indicator.png', hotX: 8, hotY: 8 },
  [CursorState.COOP]: { file: 'cursor_coop.png', hotX: 4, hotY: 4 },
  [CursorState.PACK]: { file: 'mouse_cursor_pack.png', hotX: 4, hotY: 4 },
  [CursorState.NON_PACK]: { file: 'mouse_cursor_cannot_pack.png', hotX: 4, hotY: 4 },
  [CursorState.RESIZE_WIDTH]: { file: 'cursor_width.png', hotX: 16, hotY: 16 },
  [CursorState.RESIZE_LENGTH]: { file: 'cursor_length.png', hotX: 16, hotY: 16 },
  [CursorState.RESIZE_DIAG_A]: { file: 'cursor_diagonal_a.png', hotX: 16, hotY: 16 },
  [CursorState.RESIZE_DIAG_B]: { file: 'cursor_diagonal_b.png', hotX: 16, hotY: 16 }
};

// Native Game.dll cursor index mapping (0x1801b3c80 vtable + 0x8e0/0x8e8)
const NATIVE_SHAPE_ID_TO_STATE = {
  1: CursorState.BASIC,
  2: CursorState.ATTACK,
  3: CursorState.NON_ATTACK,
  4: CursorState.COMMUNICATION,
  5: CursorState.NON_COMMUNICATION,
  6: CursorState.LOOT,
  7: CursorState.ITEM,
  8: CursorState.MOVE,
  9: CursorState.NON_MOVE,
  10: CursorState.POINT_MOVE,
  11: CursorState.DOOR,
  12: CursorState.TRADE,
  13: CursorState.CAMERA,
  14: CursorState.ROTATE,
  15: CursorState.COLLECT_AXE,
  16: CursorState.COLLECT_HOE,
  17: CursorState.COLLECT_FISHING,
  18: CursorState.CRAFT,
  19: CursorState.ENCHANT,
  20: CursorState.DYE,
  21: CursorState.WORK
};

export class CursorManager {
  constructor(canvasElement) {
    this.canvas = canvasElement;
    this.currentState = CursorState.BASIC;
    this.enabled = true;
    this.animTimer = null;
    this.animFrameIndex = 0;
    this.lastAppliedCss = '';
    this.nativeCursorShapeId = 1;
    this.init();
  }

  init() {
    this.setCursor(CursorState.BASIC);
  }

  _stopAnimation() {
    if (this.animTimer) {
      clearInterval(this.animTimer);
      this.animTimer = null;
    }
    this.animFrameIndex = 0;
  }

  _applyCursorFile(file, hotX, hotY) {
    if (!this.canvas || !this.enabled) return;
    const url = `/assets/cursors/${file}`;
    const cssVal = `url('${url}') ${hotX} ${hotY}, auto`;
    if (this.lastAppliedCss !== cssVal) {
      this.canvas.style.cursor = cssVal;
      if (typeof document !== 'undefined' && document.documentElement?.style?.setProperty) {
        document.documentElement.style.setProperty('--aion-active-cursor', cssVal);
      }
      this.lastAppliedCss = cssVal;
    }

    if (typeof document !== 'undefined' && typeof document.querySelector === 'function') {
      const virtCursorImg = document.querySelector('#virtual-cursor .virtual-cursor-img');
      if (virtCursorImg && virtCursorImg.getAttribute('src') !== url) {
        virtCursorImg.src = url;
      }
    }
  }

  /**
   * Sets the active authentic Aion cursor state on the canvas immediately.
   * Supports multi-frame animated cursors (craft, enchant, dye) from cursor.pak.
   */
  setCursor(state) {
    if (!this.canvas || !this.enabled) return;
    if (this.currentState === state && this.lastAppliedCss) return;

    this._stopAnimation();
    this.currentState = CURSOR_CONFIG[state] ? state : CursorState.BASIC;
    const cfg = CURSOR_CONFIG[this.currentState];
    this._applyCursorFile(cfg.file, cfg.hotX, cfg.hotY);

    if (Array.isArray(cfg.frames) && cfg.frames.length > 1 && typeof setInterval === 'function') {
      this.animTimer = setInterval(() => {
        if (!this.enabled || !this.canvas) return;
        this.animFrameIndex = (this.animFrameIndex + 1) % cfg.frames.length;
        this._applyCursorFile(cfg.frames[this.animFrameIndex], cfg.hotX, cfg.hotY);
      }, 120);
    }
  }

  /**
   * Synchronizes cursor state with the native Win32/CryEngine cursor shape reported by Version.dll.
   */
  syncFromNativeCursorShape(shapeId) {
    if (!shapeId || shapeId === this.nativeCursorShapeId) return;
    this.nativeCursorShapeId = shapeId;
    const mappedState = NATIVE_SHAPE_ID_TO_STATE[shapeId] || CursorState.BASIC;
    this.setCursor(mappedState);
  }

  /**
   * Immediately updates the native cursor according to 3D world picking context
   * (NPCs, hostile mobs, interactive objects, doors, gathering nodes, camera rotation, ground).
   */
  updateFromWorldContext(hitResult, isCameraRotating = false) {
    if (isCameraRotating) {
      this.setCursor(CursorState.CAMERA);
      return;
    }
    if (!hitResult) {
      this.setCursor(CursorState.BASIC);
      return;
    }
    switch (hitResult.category) {
      case 'hostile_npc':
      case 'enemy':
        this.setCursor(hitResult.outOfRange ? CursorState.NON_ATTACK : CursorState.ATTACK);
        break;
      case 'npc':
      case 'friendly_npc':
        this.setCursor(hitResult.outOfRange ? CursorState.NON_COMMUNICATION : CursorState.COMMUNICATION);
        break;
      case 'loot':
        this.setCursor(CursorState.LOOT);
        break;
      case 'door':
      case 'portal':
        this.setCursor(CursorState.DOOR);
        break;
      case 'gather':
      case 'interactive_object':
        this.setCursor(CursorState.WORK);
        break;
      case 'player':
        this.setCursor(CursorState.BASIC);
        break;
      case 'ground':
      default:
        this.setCursor(CursorState.BASIC);
        break;
    }
  }

  getState() {
    return this.currentState;
  }

  getCurrentState() {
    return this.currentState;
  }

  resetToDefault() {
    this.setCursor(CursorState.BASIC);
  }

  setEnabled(val) {
    this.enabled = !!val;
    if (!this.enabled && this.canvas) {
      this._stopAnimation();
      this.canvas.style.cursor = 'default';
      this.lastAppliedCss = '';
    } else {
      this.lastAppliedCss = '';
      this.setCursor(this.currentState);
    }
  }

  dispose() {
    this._stopAnimation();
  }
}
