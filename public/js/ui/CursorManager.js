// public/js/ui/CursorManager.js
// Aion Classic Authentic Dynamic Cursor Management System
// Controls CSS cursor states with correct hotspots for all in-game interactions,
// preserving original game identity and isolating external UI controls from game cursors.

export const CursorState = {
  BASIC: 'basic',
  ATTACK: 'attack',
  COMMUNICATION: 'communication',
  LOOT: 'loot_item',
  ITEM: 'item',
  MOVE: 'move',
  NON_MOVE: 'nonmove',
  POINT_MOVE: 'pointmove',
  DOOR: 'door',
  TRADE: 'trade',
  CAMERA: 'camera',
  ROTATE: 'rotate',
  COLLECT_AXE: 'collect_axe',
  COLLECT_HOE: 'collect_hoe',
  COLLECT_FISHING: 'collect_fishing',
  CRAFT: 'craft',
  ENCHANT: 'enchant',
  DYE: 'dye',
  TOYPET: 'toypet',
  POLYMORPH: 'polymorph',
  WORK: 'work'
};

const CURSOR_CONFIG = {
  [CursorState.BASIC]: { file: 'cursor_basic.png', hotX: 2, hotY: 2 },
  [CursorState.ATTACK]: { file: 'cursor_attack.png', hotX: 2, hotY: 2 },
  [CursorState.COMMUNICATION]: { file: 'cursor_communication.png', hotX: 2, hotY: 2 },
  [CursorState.LOOT]: { file: 'cursor_loot_item.png', hotX: 5, hotY: 2 },
  [CursorState.ITEM]: { file: 'cursor_item.png', hotX: 5, hotY: 2 },
  [CursorState.MOVE]: { file: 'cursor_move.png', hotX: 16, hotY: 16 },
  [CursorState.NON_MOVE]: { file: 'cursor_nonmove.png', hotX: 16, hotY: 16 },
  [CursorState.POINT_MOVE]: { file: 'cursor_pointmove.png', hotX: 16, hotY: 16 },
  [CursorState.DOOR]: { file: 'cursor_door.png', hotX: 8, hotY: 2 },
  [CursorState.TRADE]: { file: 'cursor_trade.png', hotX: 8, hotY: 8 },
  [CursorState.CAMERA]: { file: 'cursor_camera.png', hotX: 16, hotY: 16 },
  [CursorState.ROTATE]: { file: 'cursor_rotate.png', hotX: 16, hotY: 16 },
  [CursorState.COLLECT_AXE]: { file: 'cursor_collect_axe.png', hotX: 4, hotY: 4 },
  [CursorState.COLLECT_HOE]: { file: 'cursor_collect_hoe.png', hotX: 4, hotY: 4 },
  [CursorState.COLLECT_FISHING]: { file: 'cursor_collect_fishing.png', hotX: 4, hotY: 4 },
  [CursorState.CRAFT]: { file: 'cursor_craft01.png', hotX: 4, hotY: 4 },
  [CursorState.ENCHANT]: { file: 'mouse_cursor_enchant01.png', hotX: 4, hotY: 4 },
  [CursorState.DYE]: { file: 'mouse_cursor_dye01.png', hotX: 4, hotY: 4 },
  [CursorState.TOYPET]: { file: 'mouse_cursor_toypet_feed.png', hotX: 4, hotY: 4 },
  [CursorState.POLYMORPH]: { file: 'cursor_polymorph01.png', hotX: 4, hotY: 4 },
  [CursorState.WORK]: { file: 'cursor_work.png', hotX: 4, hotY: 4 }
};

export class CursorManager {
  constructor(canvasElement) {
    this.canvas = canvasElement;
    this.currentState = CursorState.BASIC;
    this.enabled = true;
    this.init();
  }

  init() {
    this.setCursor(CursorState.BASIC);
  }

  /**
   * Sets the active in-game cursor state on the canvas.
   * Does not affect external UI controls (settings button, modals, etc.)
   */
  setCursor(state) {
    if (!this.canvas || !this.enabled) return;
    this.currentState = state;
    const cfg = CURSOR_CONFIG[state] || CURSOR_CONFIG[CursorState.BASIC];
    const url = `/assets/cursors/${cfg.file}`;
    this.canvas.style.cursor = `url('${url}') ${cfg.hotX} ${cfg.hotY}, auto`;

    if (typeof document !== 'undefined') {
      const virtCursorImg = document.querySelector('#virtual-cursor .virtual-cursor-img');
      if (virtCursorImg) {
        virtCursorImg.src = url;
      }
    }
  }

  getState() {
    return this.currentState;
  }

  resetToDefault() {
    this.setCursor(CursorState.BASIC);
  }

  setEnabled(val) {
    this.enabled = !!val;
    if (!this.enabled && this.canvas) {
      this.canvas.style.cursor = 'default';
    } else {
      this.setCursor(this.currentState);
    }
  }
}
