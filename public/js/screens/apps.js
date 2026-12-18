// Mac Apps screen: app keys with their LEDs, the key tilt and sheen, and the system strip shared with Actions.
import { state, ipShort, outShort } from '../core/state.js';
import { esc } from '../core/dom.js';
import { TOKEN, api } from '../core/api.js';
import { THERMAL } from '../core/constants.js';
import { REAL_ICONS } from '../assets/icons.js';
import { flashHud } from '../widgets/hud.js';
import { renderPager } from '../widgets/pager.js';
import { renderBentoMini, renderBentoNp } from '../widgets/bento.js';
import { renderConsole } from './console.js';

export function onKeyMove(e, el) {
  const rect = el.getBoundingClientRect();
  const px = (e.clientX - rect.left) / rect.width;
  const py = (e.clientY - rect.top) / rect.height;
  el.classList.add('is-hovering');
  el.style.setProperty('--rx', ((0.5 - py) * 14).toFixed(2) + 'deg');
  el.style.setProperty('--ry', ((px - 0.5) * 14).toFixed(2) + 'deg');
  el.style.setProperty('--gx', (px * 100).toFixed(1) + '%');
  el.style.setProperty('--gy', (py * 100).toFixed(1) + '%');
}

export function onKeyLeave(el) {
  el.classList.remove('is-hovering', 'is-pressing');
  el.style.setProperty('--rx', '0deg');
  el.style.setProperty('--ry', '0deg');
  el.style.setProperty('--gx', '30%');
  el.style.setProperty('--gy', '22%');
}

// reads the load at tap time, unlike the bento tile's message baked in at render
export function flashCpuLoad() {
  flashHud('Apple Silicon Load: ' + state.cpuLoad + '%', '#0ea5e9');
}

export function fireSheen(btnId) {
  const el = document.getElementById(btnId);
  if (!el) return;
  el.classList.remove('run-sheen');
  void el.offsetWidth;
  el.classList.add('run-sheen');
}

export function tapApp(id) {
  const app = state.macApps.find(a => a.id === id);
  if (!app) return;
  const cold = !app.running;
  app.running = true;
  state.frontApp = id;

  state.macApps.forEach(a => {
    const sock = document.getElementById('sock-' + a.id);
    const lens = document.getElementById('lens-' + a.id);
    const dot = document.getElementById('dot-' + a.id);
    if (!sock || !lens || !dot) return;
    const isFront = state.frontApp === a.id && a.running;
    sock.classList.toggle('lcd-socket-front', isFront);
    lens.classList.toggle('lcd-dormant', !a.running);
    dot.className = `absolute top-1.5 right-1.5 w-2 h-2 rounded-full z-30 transition-all ${
      isFront ? 'bg-white ring-2 ring-black/30 scale-110 shadow' : a.running ? 'bg-[#22c55e] ring-1 ring-black/30' : 'opacity-0'
    }`;
  });

  if (cold) renderConsole();
  fireSheen('sock-' + id);
  flashHud(cold ? `Launched ${app.name} on Mac` : `${app.name} · Frontmost`, app.glow, id);
  if (TOKEN) api({ type: 'app', id }).then(r => { if (!r.ok) flashHud(r.message, '#ef4444', id); });
}

export function renderSystemStrip() {
  return `
    <div class="system-strip h-[58px] rounded-[13px] grid grid-cols-4 overflow-hidden shrink-0">
      <button data-action="flashHud" data-msg="LAN ${esc(state.ip || 'unknown')}" data-color="#10b981" class="strip-cell px-2.5 py-1.5 flex flex-col justify-between text-left cursor-pointer" style="border-right: 1px solid var(--strip-divider)">
        <div class="flex items-center justify-between text-xs whitespace-nowrap">
          <span class="font-medium" style="color: var(--ink-2)">Network</span>
          <span class="font-mono text-xs" style="color: var(--ink-3)">${state.ms == null ? 'offline' : state.ms + ' ms'}</span>
        </div>
        <div class="flex items-center justify-between whitespace-nowrap">
          <span class="w-[17px] h-[17px] rounded-[5px] bg-gradient-to-b from-[#34d399] to-[#059669] shadow-sm flex items-center justify-center shrink-0">
            <svg class="w-3 h-3 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M5 12.5a11 11 0 0 1 14 0"/><path d="M8.5 16a6 6 0 0 1 7 0"/><circle cx="12" cy="19.5" r="1" fill="currentColor"/></svg>
          </span>
          <span class="text-xs font-mono font-bold tabular" style="color: var(--ink-1)">${ipShort()}</span>
        </div>
        <div class="w-full h-[4px] rounded-full overflow-hidden" style="background: var(--track-bg)">
          <div class="h-full rounded-full bg-[#10b981]" style="width: 95%"></div>
        </div>
      </button>

      <button data-action="flashCpuLoad" class="strip-cell px-2.5 py-1.5 flex flex-col justify-between text-left cursor-pointer" style="border-right: 1px solid var(--strip-divider)">
        <div class="flex items-center justify-between text-xs whitespace-nowrap">
          <span class="font-medium" style="color: var(--ink-2)">System</span>
          <span class="font-mono text-xs" style="color: ${THERMAL[state.thermal]?.[1] || '#10b981'}">${THERMAL[state.thermal]?.[0] || 'Cool'}</span>
        </div>
        <div class="flex items-center justify-between whitespace-nowrap">
          <span class="w-[17px] h-[17px] rounded-[5px] bg-gradient-to-b from-[#334155] to-[#0f172a] border border-white/15 shadow-sm flex items-center justify-center shrink-0">
            <span class="w-[9px] h-[9px] rounded-[2px] bg-gradient-to-br from-[#38bdf8] to-[#0284c7]"></span>
          </span>
          <span class="text-xs font-mono font-bold tabular" style="color: var(--ink-1)">${state.cpuLoad}%</span>
        </div>
        <div class="w-full h-[4px] rounded-full overflow-hidden" style="background: var(--track-bg)">
          <div class="bar-tween h-full rounded-full bg-[#0ea5e9]" style="width: ${state.cpuLoad}%"></div>
        </div>
      </button>

      <div data-scrub="vol" data-on-pointerdown="startScrub" data-on-pointermove="moveScrub" data-on-pointerup="endScrub" data-on-pointercancel="endScrub"
        class="strip-cell px-2.5 py-1.5 flex flex-col justify-between text-left cursor-ew-resize" style="border-right: 1px solid var(--strip-divider)">
        <div class="flex items-center justify-between text-xs whitespace-nowrap">
          <span class="font-medium truncate" style="color: var(--ink-2)">${outShort()}</span>
          <span class="font-mono text-xs" style="color: var(--ink-3)">Vol</span>
        </div>
        <div class="flex items-center justify-between whitespace-nowrap">
          <span class="w-[17px] h-[17px] rounded-[5px] bg-gradient-to-b from-[#4ade80] to-[#16a34a] shadow-sm flex items-center justify-center shrink-0">
            <svg class="w-3 h-3 text-white" viewBox="0 0 24 24" fill="currentColor"><path d="M6 7a4 4 0 0 1 4 4v8a1.5 1.5 0 0 1-3 0v-4.5H6a3.5 3.5 0 0 1 0-7.5Zm12 0a3.5 3.5 0 0 1 0 7.5h-1V19a1.5 1.5 0 0 1-3 0v-8a4 4 0 0 1 4-4Z"/></svg>
          </span>
          <span id="val-vol" class="text-xs font-mono font-bold tabular" style="color: var(--ink-1)">${state.macVol}%</span>
        </div>
        <div class="w-full h-[4px] rounded-full overflow-hidden" style="background: var(--track-bg)">
          <div id="bar-vol" class="bar-tween h-full rounded-full bg-[#22c55e]" style="width: ${state.macVol}%"></div>
        </div>
      </div>

      <div data-scrub="bri" data-on-pointerdown="startScrub" data-on-pointermove="moveScrub" data-on-pointerup="endScrub" data-on-pointercancel="endScrub"
        class="strip-cell px-2.5 py-1.5 flex flex-col justify-between text-left cursor-ew-resize">
        <div class="flex items-center justify-between text-xs whitespace-nowrap">
          <span class="font-medium" style="color: var(--ink-2)">Display</span>
          <span class="font-mono text-xs" style="color: var(--ink-3)">Built-in</span>
        </div>
        <div class="flex items-center justify-between whitespace-nowrap">
          <span class="w-[17px] h-[17px] rounded-[5px] bg-gradient-to-b from-[#fbbf24] to-[#ea580c] shadow-sm flex items-center justify-center shrink-0">
            <span class="w-[8px] h-[8px] rounded-full bg-white shadow-[0_0_5px_#fff]"></span>
          </span>
          <span id="val-bri" class="text-xs font-mono font-bold tabular" style="color: var(--ink-1)">${state.macBri == null ? 'n/a' : state.macBri + '%'}</span>
        </div>
        <div class="w-full h-[4px] rounded-full overflow-hidden" style="background: var(--track-bg)">
          <div id="bar-bri" class="bar-tween h-full rounded-full bg-[#f59e0b]" style="width: ${state.macBri}%"></div>
        </div>
      </div>
    </div>
  `;
}

// a live deck shows the app's own icon from the Mac; bundled art and letter tiles are for the offline demo.
// ?v=2 drops icons phones cached for a day before the daemon revalidated them
function appIconHtml(app) {
  const src = TOKEN && !app.tile ? `/icons/${encodeURIComponent(app.id)}.png?v=2` : REAL_ICONS[app.id];
  if (!src) return placeholderTile(app.tile ? app : { ...app, tile: [app.glow, '#111114', app.name[0]] });
  // an app missing from the Mac has no icon; leave the key dark rather than a broken image
  return `<img src="${src}" alt="${esc(app.name)}" data-on-error="removeSelf" class="w-full h-full object-cover pointer-events-none block" draggable="false" />`;
}

export function renderAppsView(animate) {
  return `
    <div class="bento"><div class="bento-left">
    ${renderPager('apps', state.macApps, (app, i) => {
          const isFront = state.frontApp === app.id && app.running;
          return `
            <button
              id="sock-${app.id}"
              data-action="tapApp" data-id="${app.id}"
              data-on-pointermove="onKeyMove"
              data-on-pointerleave="onKeyLeave"
              data-on-pointerdown="pressKey"
              data-on-pointerup="releaseKey"
              aria-label="${app.name}"
              style="--app-glow: ${app.glow}; --app-glow-soft: ${app.glowSoft}; animation-delay: ${i * 25}ms"
              class="${animate ? 'key-cascade' : ''} lcd-socket ${isFront ? 'lcd-socket-front' : ''} cursor-pointer">
              <div class="shock-ring"></div>
              <div id="lens-${app.id}" class="lcd-lens ${!app.running ? 'lcd-dormant' : ''}">
                ${appIconHtml(app)}
                <div class="acrylic-dome"></div>
                <div class="sheen-flash"></div>
                <span id="dot-${app.id}" class="absolute top-1.5 right-1.5 w-2 h-2 rounded-full z-30 transition-all ${
                  isFront ? 'bg-white ring-2 ring-black/30 scale-110 shadow' : app.running ? 'bg-[#22c55e] ring-1 ring-black/30' : 'opacity-0'
                }"></span>
              </div>
            </button>
          `;
        })}
    <div id="bento-mini" class="bento-mini">${renderBentoMini()}</div>
    </div>
    <div id="bento-np" class="bento-np">${renderBentoNp()}</div>
    </div>
  `;
}

function placeholderTile(app) {
  const [a, b, glyph] = app.tile;
  return `
    <div class="w-full h-full flex items-center justify-center pointer-events-none" style="background: linear-gradient(145deg, ${a}, ${b})">
      <span class="text-white font-bold text-[34px] drop-shadow-lg">${glyph}</span>
    </div>`;
}

export function syncAppLeds() {
  state.macApps.forEach(a => {
    const sock = document.getElementById('sock-' + a.id);
    const lens = document.getElementById('lens-' + a.id);
    const dot = document.getElementById('dot-' + a.id);
    if (!sock || !lens || !dot) return;
    const isFront = state.frontApp === a.id && a.running;
    sock.classList.toggle('lcd-socket-front', isFront);
    lens.classList.toggle('lcd-dormant', !a.running);
    dot.className = `absolute top-1.5 right-1.5 w-2 h-2 rounded-full z-30 transition-all ${
      isFront ? 'bg-white ring-2 ring-black/30 scale-110 shadow' : a.running ? 'bg-[#22c55e] ring-1 ring-black/30' : 'opacity-0'
    }`;
  });
}
