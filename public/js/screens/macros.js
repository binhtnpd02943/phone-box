// Actions screen: action keys (mic, camera, shortcuts) above the system strip.
import { state } from '../core/state.js';
import { TOKEN, api } from '../core/api.js';
import { REAL_ICONS } from '../assets/icons.js';
import { flashHud } from '../widgets/hud.js';
import { renderPager } from '../widgets/pager.js';
import { fireSheen, renderSystemStrip } from './apps.js';
import { renderStage } from './stage.js';

const SHORTCUTS_TILE = `
  <div class="w-full h-full flex items-center justify-center pointer-events-none" style="background: linear-gradient(135deg,#f472b6 0%,#a855f7 45%,#3b82f6 100%)">
    <svg viewBox="0 0 48 48" class="w-[52%] h-[52%] drop-shadow-lg">
      <path d="M14 8h14l-6 14h12L18 40l4-14H12z" fill="#fff" opacity=".95"/>
    </svg>
  </div>`;

export function tapAction(id) {
  const act = state.actionKeys.find(a => a.id === id);
  if (!act) return;
  if (TOKEN) {
    fireSheen('sock-' + id);
    api({ type: 'action', id }).then(r => {
      if (r.micMuted !== undefined) { state.micMuted = r.micMuted; renderStage(false); }
      flashHud(r.message, r.ok ? (act.id === 'act-mic' && r.micMuted ? '#ef4444' : act.glow) : '#ef4444', act.iconKey);
    });
    return;
  }
  if (id === 'act-mic') {
    state.micMuted = !state.micMuted;
    renderStage(false);
    setTimeout(() => fireSheen('sock-' + id), 10);
    flashHud(state.micMuted ? 'Microphone Muted' : 'Microphone Live', state.micMuted ? '#ef4444' : '#10b981', act.iconKey);
    return;
  }
  if (id === 'act-cam') {
    state.camOn = !state.camOn;
    renderStage(false);
    setTimeout(() => fireSheen('sock-' + id), 10);
    flashHud(state.camOn ? 'FaceTime Camera On' : 'FaceTime Camera Off', '#22c55e', act.iconKey);
    return;
  }
  fireSheen('sock-' + id);
  flashHud(act.msg, act.glow, act.iconKey);
}

export function renderMacrosView(animate) {
  return `
    ${renderPager('macros', state.actionKeys, (k, i) => {
          const isMicMuted = k.id === 'act-mic' && state.micMuted;
          const isCamOff = k.id === 'act-cam' && !state.camOn;
          const glow = isMicMuted ? '#ef4444' : k.glow;
          const glowSoft = isMicMuted ? 'rgba(239, 68, 68, 0.45)' : k.glowSoft;
          return `
            <button
              id="sock-${k.id}"
              onclick="tapAction('${k.id}')"
              onpointermove="onKeyMove(event, this)"
              onpointerleave="onKeyLeave(this)"
              onpointerdown="this.classList.add('is-pressing')"
              onpointerup="this.classList.remove('is-pressing')"
              aria-label="${k.name}"
              style="--app-glow: ${glow}; --app-glow-soft: ${glowSoft}; animation-delay: ${i * 25}ms"
              class="${animate ? 'key-cascade' : ''} lcd-socket ${isMicMuted ? 'lcd-socket-front' : ''} cursor-pointer">
              <div class="shock-ring"></div>
              <div class="lcd-lens ${isCamOff ? 'lcd-dormant' : ''}">
                ${REAL_ICONS[k.iconKey] ? `<img src="${REAL_ICONS[k.iconKey]}" alt="${k.name}" class="w-full h-full object-cover pointer-events-none block" draggable="false" />` : SHORTCUTS_TILE}
                <div class="acrylic-dome"></div>
                <div class="sheen-flash"></div>
                ${k.id === 'act-mic' ? `<span class="absolute top-1.5 right-1.5 w-2.5 h-2.5 rounded-full z-30 ring-2 ring-black/35 ${isMicMuted ? 'bg-[#ef4444]' : 'bg-[#22c55e]'}"></span>` : ''}
                ${k.id === 'act-cam' ? `<span class="absolute top-1.5 right-1.5 w-2.5 h-2.5 rounded-full z-30 ring-2 ring-black/35 ${!isCamOff ? 'bg-[#22c55e]' : 'bg-zinc-400 opacity-50'}"></span>` : ''}
              </div>
            </button>
          `;
        })}
    <div class="pt-[7px] strip-slot">
      ${renderSystemStrip()}
    </div>
  `;
}
