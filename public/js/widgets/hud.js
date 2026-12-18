// Toast HUD over the deck: a short message with an app icon or a colour dot.
import { REAL_ICONS } from '../assets/icons.js';

let hudTimer = null;
export function flashHud(msg, color = '#10b981', iconKey = null) {
  const el = document.getElementById('hud');
  const wrap = document.getElementById('hud-icon-wrap');
  if (iconKey && REAL_ICONS[iconKey]) {
    wrap.innerHTML = `<img src="${REAL_ICONS[iconKey]}" class="w-full h-full object-cover" alt="" />`;
  } else {
    wrap.innerHTML = `<span class="w-2 h-2 rounded-full" style="background:${color}"></span>`;
  }
  document.getElementById('hud-msg').textContent = msg;
  el.classList.remove('hud-hide');
  el.classList.add('hud-show');
  clearTimeout(hudTimer);
  hudTimer = setTimeout(() => {
    el.classList.remove('hud-show');
    el.classList.add('hud-hide');
  }, 1900);
}
