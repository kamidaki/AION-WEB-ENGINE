// frontend/js/ui/pak/PakItemSlotRenderer.js
// Square CryEngine itemview slot renderer with PAK frame, async DDS icon hydration, enchant badge & stack count.

import { applySkinnedSurface } from './PakStylePrimitives.js';

/**
 * Populate a square CryEngine `itemview` slot (equipment, cube, quickbar, skill, buff)
 * with authentic PAK slot frame, async DDS icon hydration if present in client PAKs,
 * enchant +N corner badge, stack count, hotkey label, and safe tooltip.
 */
export function renderItemViewSlot(renderer, slotEl, {
  label = '',
  shortLabel = '',
  iconName = '',
  count = 0,
  enchantLevel = 0,
  hotkey = '',
  tooltip = '',
  filled = true,
  preset = 'v3_itemview',
  onClick = null,
  onDblClick = null
} = {}) {
  if (!slotEl || typeof document === 'undefined') return slotEl;
  slotEl.innerHTML = '';
  slotEl.classList?.toggle?.('filled', Boolean(filled));
  if (tooltip || label) slotEl.title = tooltip || label;

  const slotState = filled ? 'slot_filled' : 'slot';
  const frameSk = renderer?._resolvePresetSkin?.(preset, slotState)
    || renderer?._resolvePresetSkin?.(preset, 'slot');
  if (frameSk && !slotEl.style.backgroundImage) {
    const url = renderer.renderSkinDataUrl(frameSk, 42, 42);
    if (url) {
      slotEl.style.backgroundImage = `url("${url}")`;
      slotEl.style.backgroundSize = '100% 100%';
    }
  }

  if (filled) {
    const iconLayer = document.createElement('div');
    iconLayer.className = 'cry-pak-slot-icon';
    const cleanIconKey = String(iconName || '').trim().replace(/\\/g, '/').replace(/\.dds$/i, '').toLowerCase();
    const cachedIconUrl = (cleanIconKey && renderer?._iconDataUrls?.get?.(cleanIconKey)) || null;
    if (cachedIconUrl) {
      iconLayer.style.backgroundImage = `url("${cachedIconUrl}")`;
      iconLayer.style.backgroundSize = '100% 100%';
    } else {
      const glyph = shortLabel || (label ? label.replace(/[^A-Za-z0-9À-ÿ ]/g, '').trim().slice(0, 4) : '');
      iconLayer.textContent = glyph;
    }
    slotEl.appendChild(iconLayer);

    if (!cachedIconUrl && iconName && renderer?.resolveIconDataUrlAsync) {
      renderer.resolveIconDataUrlAsync(iconName).then((iconUrl) => {
        if (iconUrl && iconLayer.parentNode === slotEl) {
          iconLayer.style.backgroundImage = `url("${iconUrl}")`;
          iconLayer.style.backgroundSize = '100% 100%';
          iconLayer.textContent = '';
        }
      }).catch(() => {});
    }

    if (Number(enchantLevel) > 0) {
      const ench = document.createElement('span');
      ench.className = 'cry-pak-slot-enchant';
      ench.textContent = `+${enchantLevel}`;
      slotEl.appendChild(ench);
    }
    if (Number(count) > 1) {
      const cnt = document.createElement('span');
      cnt.className = 'cry-pak-slot-count';
      cnt.textContent = String(count);
      slotEl.appendChild(cnt);
    }
  }

  if (hotkey) {
    const hk = document.createElement('span');
    hk.className = 'cry-ui-qb-hotkey';
    hk.textContent = hotkey;
    slotEl.appendChild(hk);
  }

  if (typeof onClick === 'function') {
    slotEl.addEventListener('click', (e) => {
      e.stopPropagation();
      renderer?._playUiClickSound?.();
      onClick(e);
    });
  }
  if (typeof onDblClick === 'function') {
    slotEl.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      onDblClick(e);
    });
  }
  return slotEl;
}
