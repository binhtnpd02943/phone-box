// Volume and brightness scrubbing on the system strip and the Now Playing ramps, throttled to the Mac.
import { state, outShort } from '../core/state.js';
import { api } from '../core/api.js';
import { SCRUB_GAP_MS } from '../core/constants.js';
import { flashHud } from './hud.js';
import { paintLevel } from './bento.js';

export let scrubbing = null;
export function startScrub(e, kind, el) {
  scrubbing = { kind, el };
  el.setPointerCapture(e.pointerId);
  updateScrub(e);
}
export function moveScrub(e) {
  if (scrubbing) updateScrub(e);
}
export function endScrub() {
  if (!scrubbing) return;
  const k = scrubbing.kind;
  scrubbing = null;
  sendScrub(k, true);
  flashHud(k === 'vol' ? `${outShort()} volume: ${state.macVol}%` : `Display brightness: ${state.macBri}%`, k === 'vol' ? '#22c55e' : '#f59e0b');
}
function updateScrub(e) {
  const rect = scrubbing.el.getBoundingClientRect();
  const pct = Math.max(5, Math.min(100, Math.round(((e.clientX - rect.left) / rect.width) * 100)));
  if (scrubbing.kind === 'vol') {
    state.macVol = pct;
    const t = document.getElementById('val-vol');
    const b = document.getElementById('bar-vol');
    if (t) t.textContent = pct + '%';
    if (b) { b.style.transition = 'none'; b.style.width = pct + '%'; }
  } else {
    state.macBri = pct;
    const t = document.getElementById('val-bri');
    const b = document.getElementById('bar-bri');
    if (t) t.textContent = pct + '%';
    if (b) { b.style.transition = 'none'; b.style.width = pct + '%'; }
  }
  paintLevel(scrubbing.kind);
  sendScrub(scrubbing.kind);
}

let lastScrubSent = 0;
function sendScrub(kind, final = false) {
  const now = Date.now();
  if (!final && now - lastScrubSent < SCRUB_GAP_MS) return;
  lastScrubSent = now;
  api(kind === 'vol' ? { type: 'volume', value: state.macVol } : { type: 'brightness', value: state.macBri })
    .then(r => { if (final && !r.ok) flashHud(r.message, '#ef4444'); });
}
