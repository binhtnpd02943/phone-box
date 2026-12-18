// Bento Mac Apps screen: CPU dial, network latency history and the Now Playing / volume tile.
import { state, ipShort, outShort } from '../core/state.js';
import { THERMAL, HIST_LEN } from '../core/constants.js';
import { mmss } from '../core/time.js';
import { esc } from '../core/dom.js';
import { TOKEN } from '../core/api.js';
import { scrubbing } from './scrub.js';

const bentoHist = { ms: [], cpu: [] };
export function pushHist(key, v) {
  if (typeof v !== 'number') return;
  bentoHist[key] = [...bentoHist[key], v].slice(-HIST_LEN);
}

// Car-cluster dial: graduated ticks, gradient value arc, white knob at the tip.
export function bentoDial(pct, size) {
  const cx = 50, r = 36, span = 270, start = 135, n = 36, C = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(1, pct));
  const pt = (deg, rad) => [cx + rad * Math.cos(deg * Math.PI / 180), cx + rad * Math.sin(deg * Math.PI / 180)];
  const ticks = Array.from({ length: n + 1 }, (_, i) => {
    const d = start + span * i / n, [x1, y1] = pt(d, 44), [x2, y2] = pt(d, i % 6 ? 41.5 : 40);
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="var(--ink-${i / n <= p ? 1 : 3})" stroke-opacity="${i / n <= p ? .8 : .35}" stroke-width="${i % 6 ? 1 : 1.6}" stroke-linecap="round"/>`;
  }).join('');
  const [kx, ky] = pt(start + span * p, r);
  return `<svg viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true">
    <defs><linearGradient id="bdg" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#30d158"/><stop offset=".6" stop-color="#a8e05f"/><stop offset="1" stop-color="#ffd60a"/></linearGradient></defs>
    ${ticks}
    <g transform="rotate(${start} ${cx} ${cx})">
      <circle cx="${cx}" cy="${cx}" r="${r}" fill="none" stroke="var(--ink-3)" stroke-opacity=".18" stroke-width="5" stroke-linecap="round" stroke-dasharray="${C * .75} ${C}"/>
      <circle cx="${cx}" cy="${cx}" r="${r}" fill="none" stroke="url(#bdg)" stroke-width="5" stroke-linecap="round" stroke-dasharray="${C * .75 * p} ${C}"/>
    </g>
    <circle cx="${kx}" cy="${ky}" r="3.4" fill="#fff" stroke="rgba(0,0,0,.35)" stroke-width=".8"/>
    <text x="50" y="56" text-anchor="middle" fill="var(--ink-1)" font-size="25" font-weight="200" letter-spacing="-1">${Math.round(p * 100)}<tspan font-size="10" fill="var(--ink-2)" dx="1">%</tspan></text>
    <text x="50" y="70" text-anchor="middle" fill="var(--ink-3)" font-size="8" font-weight="600" letter-spacing="1">LOAD</text></svg>`;
}

function bentoNetBars() {
  const v = bentoHist.ms;
  if (v.length < 2) return '<div class="b-hist"></div>';
  const lo = Math.max(0, Math.min(...v) - 6), hi = Math.max(...v) + 4;
  const y = x => Math.round((x - lo) / (hi - lo) * 100);
  const avg = Math.round(v.reduce((a, b) => a + b, 0) / v.length);
  const bars = v.map((x, i) => `<i class="${i === v.length - 1 ? 'now' : ''}" style="height:${Math.max(4, y(x))}%;opacity:${i === v.length - 1 ? 1 : (.25 + .55 * i / v.length).toFixed(2)}"></i>`).join('');
  const pad = '<i style="height:4%;opacity:.15"></i>'.repeat(HIST_LEN - v.length);
  return `<div class="b-hist">${pad}${bars}<span class="b-avg" style="bottom:${y(avg)}%"></span></div>`;
}

export function renderBentoMini() {
  const therm = THERMAL[state.thermal] || THERMAL[0];
  const peak = bentoHist.cpu.length ? Math.max(...bentoHist.cpu) : state.cpuLoad;
  const ms = state.ms;
  const netColor = ms == null ? '#ef4444' : ms < 60 ? '#30d158' : ms < 150 ? '#f59e0b' : '#ef4444';
  return `
    <button class="bento-tile b-cpu text-left" data-action="flashHud" data-msg="Apple Silicon load: ${state.cpuLoad}%" data-color="#0ea5e9">
      ${bentoDial(state.cpuLoad / 100, 64)}
      <div class="min-w-0">
        <div class="b-cap">CPU</div>
        <div class="flex items-center gap-1.5 text-[13px] mt-1" style="color: var(--ink-1)"><span class="b-dot" style="background:${therm[1]}"></span>${therm[0]}</div>
        <div class="text-[11px] mt-0.5 whitespace-nowrap" style="color: var(--ink-2)">peak ${peak}%</div>
      </div>
    </button>
    <button class="bento-tile b-net text-left" data-action="flashHud" data-msg="LAN ${esc(state.ip || 'unknown')}" data-color="#10b981">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0"><div class="b-cap">Network</div>
          <div class="flex items-center gap-1.5 text-[11.5px] mt-1" style="color: var(--ink-2)"><span class="b-dot" style="background:${netColor}"></span>LAN ${ipShort()}</div></div>
        <span class="b-thin">${ms == null ? '–' : ms}<small>ms</small></span>
      </div>
      ${bentoNetBars()}
    </button>`;
}

function bentoRamp(kind, pct, n, h, color, lo) {
  const lit = pct == null ? 0 : Math.round(pct / 100 * n);
  const bars = Array.from({ length: n }, (_, i) =>
    `<i class="${i < lit ? 'lit' : ''}" style="height:${Math.round((lo + (1 - lo) * i / (n - 1)) * 100)}%"></i>`).join('');
  const drag = pct == null ? '' : `data-scrub="${kind}" data-on-pointerdown="startScrub" data-on-pointermove="moveScrub" data-on-pointerup="endScrub" data-on-pointercancel="endScrub"`;
  return `<div id="ramp-${kind}" class="ramp" style="height:${h}px;--c:${color}" ${drag} role="slider" aria-label="${kind === 'vol' ? 'Volume' : 'Brightness'}" aria-valuenow="${pct ?? 0}">${bars}</div>`;
}

const NP_ICONS = {
  prev: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h2v14H6zM20 5v14L9 12z"/></svg>',
  next: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M16 5h2v14h-2zM4 5v14l11-7z"/></svg>',
  play: '<svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l13-7.5z"/></svg>',
  pause: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/></svg>',
  sun: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4" fill="currentColor"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></svg>',
};

export function currentTrack() {
  if (!TOKEN) {
    const t = state.tracks[state.trackIdx]; // demo playlist
    const [posLabel, durLabel] = t.time.split(' / ');
    return { ...t, posLabel, durLabel, art: null };
  }
  const m = state.media;
  if (!m) return { title: 'Nothing playing', artist: 'Play something in Spotify or Music', pct: 0, color: '#1ed760', art: null, posLabel: '0:00', durLabel: '0:00' };
  return {
    title: m.title, artist: [m.artist, m.album !== m.title && m.album].filter(Boolean).join(' · '),
    pct: m.dur ? Math.min(100, Math.round(m.pos / m.dur * 100)) : 0,
    color: m.player === 'Spotify' ? '#1ed760' : '#fa2d48', art: m.art,
    posLabel: mmss(m.pos), durLabel: mmss(m.dur),
  };
}

export function renderBentoNp() {
  const t = currentTrack();
  const playing = TOKEN ? !!state.media?.playing : state.vinylPlaying;
  // the art URL comes from Spotify / Music on the Mac and lands in a style attribute
  const art = t.art && /^https:\/\/[^"'()\s]+$/.test(t.art) ? t.art : null;
  return `
    <div class="np-bg ${art ? '' : 'none'}" ${art ? `style="background-image:url('${art}')"` : ''}></div><div class="np-shade"></div>
    <div class="np-track">
      ${art ? `<img class="np-thumb" src="${art}" alt="">` : '<div class="np-thumb"></div>'}
      <div class="np-t"><b>${esc(t.title)}</b><span>${esc(t.artist || '')}</span></div>
      ${playing ? '<span class="np-eq"><i></i><i></i><i></i><i></i></span>' : ''}
    </div>
    <div class="np-vol">
      <div class="b-cap">Volume · ${outShort()}</div>
      <div id="np-vol-val" class="b-thin">${state.macVol}<small>%</small></div>
      ${bentoRamp('vol', state.macVol, 24, 26, 'var(--np-fg)', .28)}
    </div>
    <div class="np-bri">${NP_ICONS.sun}<div class="flex-1">${bentoRamp('bri', state.macBri, 24, 9, '#ffb340', .9)}</div><span id="np-bri-val">${state.macBri == null ? 'n/a' : state.macBri + '%'}</span></div>
    <div class="np-ctrl">
      <button data-action="nextTrack" data-step="-1" aria-label="Previous track">${NP_ICONS.prev}</button>
      <button class="pp" data-action="toggleMedia" aria-label="${playing ? 'Pause' : 'Play'}">${playing ? NP_ICONS.pause : NP_ICONS.play}</button>
      <button data-action="nextTrack" data-step="1" aria-label="Next track">${NP_ICONS.next}</button>
    </div>`;
}

/** Repaints one ramp while the finger drags it, without rebuilding the tile. */
export function paintLevel(kind) {
  const pct = kind === 'vol' ? state.macVol : state.macBri;
  const ramp = document.getElementById('ramp-' + kind);
  if (!ramp) return;
  const bars = ramp.children, lit = Math.round(pct / 100 * bars.length);
  [...bars].forEach((b, i) => b.classList.toggle('lit', i < lit));
  ramp.setAttribute('aria-valuenow', pct);
  const val = document.getElementById(kind === 'vol' ? 'np-vol-val' : 'np-bri-val');
  if (val) val.innerHTML = kind === 'vol' ? `${pct}<small>%</small>` : `${pct}%`;
}

/** Called from applyMac with the changed fields. */
export function refreshBento(s) {
  const mini = document.getElementById('bento-mini');
  if (mini && ('cpu' in s || 'ms' in s || 'thermal' in s || 'ip' in s)) mini.innerHTML = renderBentoMini();
  const np = document.getElementById('bento-np');
  if (!np || scrubbing) return;
  // media arrives every 2s with a new position; only a new track, play/pause or level change repaints the tile
  const m = state.media;
  const key = [m?.title, m?.artist, m?.art, m?.playing, state.macVol, state.macBri, state.outName].join('|');
  if (key !== np.dataset.key) { np.innerHTML = renderBentoNp(); np.dataset.key = key; }
}
