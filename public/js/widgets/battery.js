// iPhone battery under the rail clock. iOS Shortcuts report to the daemon (GET /api/battery), which forwards each report
// over SSE as `battery`; the page hands it to pbBattery. Reports are sparse: only at the automations' trigger marks.
import { state } from '../core/state.js';

export function batteryTone(b) {
  if (b.state === 'charging' || b.state === 'full') return 'charging';
  if (b.level < 10 && b.state === 'unplugged') return 'low';
  return b.level < 20 ? 'warn' : 'ok';
}

/** The HUD line for this report, if any, and the new set of armed low marks. Never mutates `armed`. */
export function batteryAlerts(prev, next, armed) {
  const out = { ...armed };
  let msg = null;
  if (next.state !== 'unplugged') {
    for (const mark of [20, 10]) if (next.level > mark) out[mark] = true;
    return { msg, armed: out };
  }
  if (prev && prev.state !== 'unplugged') {
    msg = `iPhone đã rút sạc · ${next.level}%`;
    // a fresh unplug re-arms every mark it is above, even when no "rising" automation reported the charge
    for (const mark of [20, 10]) if (next.level > mark) out[mark] = true;
  }
  if (!prev) return { msg, armed: out }; // a page opened while already low: the red glyph says it, no toast on every reload
  let crossed = null;
  for (const mark of [10, 20]) if (next.level <= mark && out[mark]) { crossed ??= mark; out[mark] = false; }
  if (crossed) msg = `Pin ${crossed}% · cắm sạc iPhone`;
  return { msg, armed: out };
}

/** Minutes to full (charging) or empty (unplugged) at `now`, straight-line from the first to the last sample. */
export function batteryEstimate(samples, st, now) {
  if (st === 'full' || samples.length < 2) return null;
  const a = samples[0], z = samples[samples.length - 1];
  const perMin = (z.level - a.level) / ((z.t - a.t) / 6e4);
  if (!(st === 'charging' ? perMin > 0 : perMin < 0)) return null;
  // count down from the last report: Shortcuts only reports at trigger marks, often hours apart
  const left = (st === 'charging' ? 100 - z.level : z.level) / Math.abs(perMin) - (now - z.t) / 6e4;
  return left > 0 ? Math.round(left) : null;
}

export function batteryEstimateText(min, st) {
  if (st === 'full') return 'Đã sạc đầy';
  if (min === null) return 'đang tính…';
  const lead = st === 'charging' ? 'Đầy sau' : 'Còn';
  return min < 60 ? `${lead} ~${Math.max(5, Math.round(min / 5) * 5)} phút` : `${lead} khoảng ${Math.round(min / 60)} giờ`;
}

// ---- Markup and the entry point the app calls ----

const BATT_STATES = ['unplugged', 'charging', 'full'];
const BATT_PEEK_MS = 2000;
const BATT_TONE_HEX = { charging: '#34c759', low: '#ff3b30', warn: '#ff9f0a', ok: null };
const BATT_SAY = { unplugged: 'rút sạc', charging: 'đang sạc', full: 'đầy pin' };
const battBolt = '<svg class="batt-bolt" viewBox="0 0 7 10" aria-hidden="true"><path d="M4 0 0 5.6h2.6L2 10l5-6H4.2z"/></svg>';

/** The rail's battery, or today's green dot before the first report. `size` is 'rail' (compact, under the clock) or 'line' (expanded, beside it). */
export function batteryGlyph(b, size) {
  if (!b) return `<span class="w-1.5 h-1.5 rounded-full bg-[#10b981] shadow-[0_0_6px_rgba(16,185,129,0.75)] shrink-0"></span>`;
  const tone = batteryTone(b), still = b.state === 'full' || b.level >= 100;
  return `<button type="button" class="batt batt-${size} is-${tone}${still ? ' is-still' : ''}" data-stop-rail onclick="toggleBatteryPeek(event)"
      aria-label="iPhone pin ${b.level}%, ${BATT_SAY[b.state]}"><span class="batt-cell${b.level >= 100 ? ' is-3' : ''}" style="--lvl:${b.level}%"><i></i><b aria-hidden="true">${tone === 'charging' ? battBolt : ''}${b.level}</b></span></button>`;
}

function batteryPeekHtml(b, samples) {
  const tone = batteryTone(b), ticks = Array.from({ length: 20 }, (_, i) => `<i class="${(i + .5) / 20 <= b.level / 100 ? 'on' : ''}"></i>`).join('');
  return `<div class="b-cap">iPhone · ${BATT_SAY[b.state]}</div>
    <div class="b-thin batt-peek-num">${b.level}<small>%</small></div>
    <div class="batt-peek-ticks is-${tone}">${ticks}</div>
    <div class="batt-peek-say">${batteryEstimateText(batteryEstimate(samples, b.state, Date.now()), b.state)}</div>`;
}

let battPeekTimer = 0;
export function toggleBatteryPeek(e) {
  e?.stopPropagation();
  const peek = document.getElementById('batt-peek'), root = document.getElementById('glass-root');
  if (!peek || !state.battery) return;
  clearTimeout(battPeekTimer);
  if (peek.classList.contains('is-open')) return peek.classList.remove('is-open');
  // the deck is scaled to the screen: convert the glyph's screen box back to unscaled px inside #glass-root
  const r = root.getBoundingClientRect(), g = e.currentTarget.getBoundingClientRect(), k = r.width / root.offsetWidth;
  peek.style.left = `${(g.left - r.left) / k - 6}px`;
  peek.style.top = `${(g.bottom - r.top) / k + 8}px`;
  peek.innerHTML = batteryPeekHtml(state.battery, state.batterySamples);
  peek.classList.add('is-open');
  battPeekTimer = setTimeout(() => peek.classList.remove('is-open'), BATT_PEEK_MS);
}

/** Called for every SSE `battery` event, including the daemon's replay of its last report on (re)connect. Anything malformed is ignored.
 *  `ui` is the page's { flashHud, renderConsole }; main.js binds it into window.pbBattery. */
export function pbBattery(raw, { flashHud, renderConsole }) {
  const level = Math.round(Number(raw?.level)), at = Number(raw?.at) || Date.now();
  // Shortcuts never says "full": 100% on the charger is full
  const st = raw?.state === 'charging' && level >= 100 ? 'full' : raw?.state;
  if (!(level >= 0 && level <= 100) || !BATT_STATES.includes(st)) return;
  const prev = state.battery, next = { level, state: st, at };
  if (prev && prev.at === at) return; // the same report replayed on reconnect: nothing new
  const sample = { t: at, level };
  state.batterySamples = prev?.state === st ? [...state.batterySamples, sample] : [sample];
  const { msg, armed } = batteryAlerts(prev, next, state.batteryArmed);
  state.batteryArmed = armed;
  state.battery = next;
  if (msg) flashHud(msg, BATT_TONE_HEX[batteryTone(next)] || '#f59e0b');
  renderConsole();
}
