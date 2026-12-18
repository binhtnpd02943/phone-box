// StandBy screen: flip clock, Braun dial with the focus timer, and the Now Playing record.
import { state } from '../core/state.js';
import { esc } from '../core/dom.js';
import { TOKEN, api } from '../core/api.js';
import { getClockParts } from '../core/time.js';
import { flashHud } from '../widgets/hud.js';
import { currentTrack } from '../widgets/bento.js';
import { agLeft } from './quota.js';
import { renderStage } from './stage.js';

export function toggleStandbyNight() {
  state.standbyNight = !state.standbyNight;
  document.getElementById('glass-root').classList.toggle('standby-night', state.standbyNight);
  renderStage(false);
  flashHud(state.standbyNight ? '620nm Night OLED Red Active' : 'Daylight StandBy Palette', '#ef4444');
}

export function setStandbyFace(f) {
  state.standbyFace = f;
  renderStage(true);
}

export function togglePomodoro() {
  state.pomoRunning = !state.pomoRunning;
  renderStage(false);
  flashHud(state.pomoRunning ? 'Focus Sprint Started' : 'Focus Sprint Paused', '#f97316');
}

export function setPomoPreset(mins) {
  state.pomoRunning = false;
  state.pomoTotal = mins * 60;
  state.pomoLeft = mins * 60;
  renderStage(false);
}

export function toggleMedia() {
  if (TOKEN && !state.media) { flashHud('Play something in Spotify or Music first', '#f59e0b', 'spotify'); return; }
  state.vinylPlaying = !state.vinylPlaying;
  renderStage(false);
  if (TOKEN) api({ type: 'media', cmd: 'toggle' }).then(r => { if (!r.ok) flashHud(r.message, '#f59e0b', 'spotify'); });
  else flashHud(state.vinylPlaying ? 'Turntable Playing' : 'Turntable Paused', '#1ed760', 'spotify');
}

export function nextTrack(dir) {
  if (TOKEN) {
    api({ type: 'media', cmd: dir > 0 ? 'next' : 'prev' }).then(r => { if (!r.ok) flashHud(r.message, '#f59e0b', 'spotify'); });
    return;
  }
  state.trackIdx = (state.trackIdx + dir + state.tracks.length) % state.tracks.length;
  state.vinylPlaying = true;
  renderStage(false);
  flashHud(`Playing: ${state.tracks[state.trackIdx].title}`, '#1ed760', 'spotify');
}

export function renderStandbyStage(animate) {
  const c = getClockParts();
  const anim = animate ? 'key-cascade' : '';
  const compact = !state.collapsed;

  const topBar = `
    <div class="flex items-center justify-between gap-2 shrink-0 pb-1">
      <div class="inline-flex p-0.5 rounded-full hw-card text-xs font-medium">
        <button data-action="setStandbyFace" data-face="flip" class="px-2.5 py-0.5 rounded-full cursor-pointer transition-all whitespace-nowrap ${state.standbyFace==='flip' ? 'bg-[#f97316] text-white' : ''}" style="${state.standbyFace!=='flip'?'color:var(--ink-2)':''}">
          Flip Clock
        </button>
        <button data-action="setStandbyFace" data-face="chrono" class="px-2.5 py-0.5 rounded-full cursor-pointer transition-all whitespace-nowrap ${state.standbyFace==='chrono' ? 'bg-[#f97316] text-white' : ''}" style="${state.standbyFace!=='chrono'?'color:var(--ink-2)':''}">
          Braun + Focus
        </button>
        <button data-action="setStandbyFace" data-face="vinyl" class="px-2.5 py-0.5 rounded-full cursor-pointer transition-all whitespace-nowrap ${state.standbyFace==='vinyl' ? 'bg-[#f97316] text-white' : ''}" style="${state.standbyFace!=='vinyl'?'color:var(--ink-2)':''}">
          Vinyl
        </button>
      </div>

      <button data-action="toggleStandbyNight" class="px-2.5 py-0.5 rounded-full hw-card text-xs font-mono cursor-pointer flex items-center gap-1.5 whitespace-nowrap">
        <span class="w-2 h-2 rounded-full bg-[#ef4444]"></span>
        <span>${state.standbyNight ? 'Daylight' : 'Night Red'}</span>
      </button>
    </div>
  `;

  let bodyHtml = '';

  if (state.standbyFace === 'flip') {
    const fw = compact ? 'w-[96px] h-[146px]' : 'w-[122px] h-[162px]';
    const fText = compact ? 'text-[62px]' : 'text-[78px]';
    bodyHtml = `
      <div class="${anim} flex-1 flex items-center justify-between gap-2.5 min-h-0">
        <div class="flex items-center gap-2 shrink-0">
          <div class="flip-card ${fw} rounded-[16px] flex items-center justify-center relative">
            <span id="flip-hh" class="${fText} leading-none font-bold tracking-[-0.04em] tabular">${c.hh}</span>
          </div>
          <div class="flip-card ${fw} rounded-[16px] flex items-center justify-center relative">
            <span id="flip-mm" class="${fText} leading-none font-bold tracking-[-0.04em] tabular">${c.mm}</span>
            <span id="flip-ss" class="absolute bottom-2 right-2.5 text-xs font-mono font-semibold tabular text-[#f97316]">${c.ss}</span>
          </div>
        </div>

        <div class="flex-1 hw-card rounded-[16px] ${compact ? 'h-[146px]' : 'h-[162px]'} p-3 flex flex-col justify-between min-w-0">
          <div class="flex items-center justify-between gap-1 pb-1.5" style="border-bottom: 1px solid var(--divider)">
            <span class="text-xs font-semibold text-[#f97316] whitespace-nowrap">${new Date().toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', ' ·')}</span>
            <span class="text-xs font-mono whitespace-nowrap" style="color: var(--ink-3)">${state.tempC == null ? '' : state.tempC + '°C'}</span>
          </div>

          <div class="space-y-1.5 my-auto">
            ${state.agenda.slice(0, 2).map(a => `
            <div class="hw-row rounded-[8px] px-2 py-1 flex items-center justify-between text-xs gap-1">
              <span class="font-medium truncate">${esc(a.title)}</span>
              <span class="font-mono shrink-0 ${a.accent ? 'text-[#f97316]' : ''}" style="${a.accent ? '' : 'color: var(--ink-3)'}">${esc(a.time)}</span>
            </div>`).join('')}
          </div>

          <div class="flex items-center justify-between text-xs font-mono pt-1 whitespace-nowrap" style="border-top: 1px solid var(--divider); color: var(--ink-3)">
            <span>Gem ${agLeft(/gemini/i) ?? '–'}%</span>
            <span class="text-[#10b981]">Claude ${100 - (state.claudeAccounts[state.activeClaudeIdx]?.sessionUsed ?? 0)}%</span>
          </div>
        </div>
      </div>
    `;
  } else if (state.standbyFace === 'chrono') {
    let ticks = '';
    for (let i = 0; i < 60; i++) {
      const major = i % 5 === 0;
      ticks += `<line x1="90" y1="${major ? 10 : 12}" x2="90" y2="${major ? 19 : 16}" stroke="currentColor" stroke-width="${major ? 2 : 1}" opacity="${major ? 0.85 : 0.3}" transform="rotate(${i * 6} 90 90)" />`;
    }
    const sDeg = c.sNum * 6;
    const mDeg = c.mNum * 6 + c.sNum * 0.1;
    const hDeg = (c.hNum % 12) * 30 + c.mNum * 0.5;

    const pm = String(Math.floor(state.pomoLeft / 60)).padStart(2, '0');
    const ps = String(state.pomoLeft % 60).padStart(2, '0');
    const circ = 2 * Math.PI * 46;
    const offset = circ * (1 - state.pomoLeft / state.pomoTotal);
    const dialDim = compact ? 'w-[144px] h-[144px]' : 'w-[172px] h-[172px]';

    bodyHtml = `
      <div class="${anim} flex-1 flex items-center justify-between gap-2.5 min-h-0">
        <div class="${dialDim} rounded-full flex items-center justify-center shrink-0 shadow-md p-1.5" style="background: var(--dial-bg); border: 2px solid var(--dial-ring)">
          <svg class="w-full h-full" viewBox="0 0 180 180">
            ${ticks}
            <text x="90" y="34" text-anchor="middle" fill="currentColor" font-size="12" font-weight="600" opacity="0.7">12</text>
            <text x="148" y="94" text-anchor="middle" fill="currentColor" font-size="12" font-weight="600" opacity="0.7">3</text>
            <text x="90" y="154" text-anchor="middle" fill="currentColor" font-size="12" font-weight="600" opacity="0.7">6</text>
            <text x="32" y="94" text-anchor="middle" fill="currentColor" font-size="12" font-weight="600" opacity="0.7">9</text>
            <text x="90" y="65" text-anchor="middle" fill="currentColor" font-size="12" font-family="monospace" opacity="0.45">BRAUN</text>
            <line id="braun-hr" x1="90" y1="90" x2="90" y2="46" stroke="currentColor" stroke-width="4.2" stroke-linecap="round" transform="rotate(${hDeg} 90 90)" />
            <line id="braun-min" x1="90" y1="90" x2="90" y2="28" stroke="currentColor" stroke-width="3" stroke-linecap="round" transform="rotate(${mDeg} 90 90)" />
            <g id="braun-sec" transform="rotate(${sDeg} 90 90)">
              <line x1="90" y1="106" x2="90" y2="22" stroke="#f59e0b" stroke-width="1.8" stroke-linecap="round" />
              <circle cx="90" cy="90" r="4.2" fill="#f59e0b" />
            </g>
          </svg>
        </div>

        <div class="flex-1 hw-card rounded-[16px] ${compact ? 'h-[156px]' : 'h-[172px]'} p-3 flex items-center justify-between gap-2.5 min-w-0">
          <div class="relative w-[104px] h-[104px] flex items-center justify-center shrink-0">
            <svg class="w-full h-full -rotate-90" viewBox="0 0 108 108">
              <circle cx="54" cy="54" r="46" fill="none" stroke="var(--track-bg)" stroke-width="6.5" />
              <circle id="pomo-arc" cx="54" cy="54" r="46" fill="none" stroke="#f97316" stroke-width="6.5" stroke-linecap="round"
                stroke-dasharray="${circ.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}" />
            </svg>
            <div class="absolute inset-0 flex flex-col items-center justify-center">
              <span id="pomo-time" class="text-lg font-mono font-bold tabular">${pm}:${ps}</span>
              <span class="text-xs font-mono" style="color: var(--ink-3)">Focus</span>
            </div>
          </div>

          <div class="flex-1 flex flex-col justify-between h-full py-0.5 min-w-0">
            <div>
              <div class="flex items-center justify-between gap-1">
                <div class="text-xs font-semibold truncate">Deep Work</div>
              </div>
              <div class="flex items-center gap-1 mt-1">
                <button data-action="setPomoPreset" data-min="25" class="px-2 py-0.5 rounded-[6px] hw-row text-xs font-mono cursor-pointer ${state.pomoTotal===1500?'font-bold text-[#f97316]':''}">25m</button>
                <button data-action="setPomoPreset" data-min="50" class="px-2 py-0.5 rounded-[6px] hw-row text-xs font-mono cursor-pointer ${state.pomoTotal===3000?'font-bold text-[#f97316]':''}">50m</button>
              </div>
            </div>

            <div class="space-y-1.5">
              <button data-action="togglePomodoro" class="w-full h-[32px] rounded-[9px] bg-[#f97316] text-white text-xs font-semibold cursor-pointer shadow-sm active:scale-[0.98]">
                ${state.pomoRunning ? 'Pause' : 'Start'}
              </button>
              <button data-action="resetPomo" class="w-full h-[26px] rounded-[8px] hw-row text-xs font-medium cursor-pointer">
                Reset
              </button>
            </div>
          </div>
        </div>
      </div>
    `;
  } else {
    const tr = currentTrack();
    const playing = state.vinylPlaying;
    const artSize = compact ? 150 : 176;
    bodyHtml = `
      <div class="${anim} flex-1 rounded-[18px] flex items-center gap-6 px-6 min-h-0 overflow-hidden" style="background: radial-gradient(120% 150% at 12% 15%, ${tr.color}55 0%, transparent 55%), linear-gradient(135deg, #10301b 0%, #0b0b0d 62%, #050506 100%)">
        <div class="relative shrink-0 rounded-full" style="width: ${artSize}px; height: ${artSize}px; box-shadow: 0 0 0 3px ${tr.color}99, 0 16px 38px rgba(0,0,0,.6), 0 0 46px ${tr.color}40">
          <div class="np-art w-full h-full rounded-full ${playing ? '' : 'np-paused'}" style="${tr.art ? `background: url('${esc(tr.art)}') center/cover` : `background: radial-gradient(circle at 30% 30%, #fff3 0, transparent 40%), conic-gradient(from 40deg, ${tr.color}, #111 35%, ${tr.color} 60%, #000 85%, ${tr.color})`}"></div>
          <div class="absolute inset-0 m-auto w-[14px] h-[14px] rounded-full" style="background: #0b0b0d; box-shadow: inset 0 0 0 2px rgba(255,255,255,.28)"></div>
        </div>

        <div class="flex-1 min-w-0 text-white">
          <div class="text-[11px] font-semibold tracking-[0.24em] text-white/55">NOW PLAYING</div>
          <div class="mt-1.5 text-[22px] leading-[1.15] font-bold line-clamp-2">${esc(tr.title)}</div>
          <div class="mt-1 text-sm text-white/70 truncate">${esc(tr.artist)}</div>
          <div class="mt-3.5">
            <div class="h-[4px] rounded-full bg-white/15 overflow-hidden">
              <div id="vinyl-bar" class="h-full rounded-full" style="width: ${tr.pct}%; background: ${tr.color}"></div>
            </div>
            <div class="mt-1 flex justify-between text-[11px] font-mono tabular text-white/50">
              <span id="np-pos">${tr.posLabel}</span><span>${tr.durLabel}</span>
            </div>
          </div>
          <div class="mt-2 flex items-center justify-center gap-8">
            <button data-action="nextTrack" data-step="-1" aria-label="Previous track" class="w-11 h-11 flex items-center justify-center text-white/85 active:scale-90 transition cursor-pointer"><svg class="w-6 h-6" viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h2v14H6zM20 5v14L9 12z"/></svg></button>
            <button data-action="toggleMedia" aria-label="${playing ? 'Pause' : 'Play'}" class="w-[54px] h-[54px] rounded-full bg-white text-[#0b0b0d] flex items-center justify-center shadow-lg active:scale-95 transition cursor-pointer">${playing ? '<svg class="w-6 h-6" viewBox="0 0 24 24" fill="currentColor"><path d="M6.5 4.5h4v15h-4zM13.5 4.5h4v15h-4z"/></svg>' : '<svg class="w-6 h-6 ml-0.5" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l13-7.5z"/></svg>'}</button>
            <button data-action="nextTrack" data-step="1" aria-label="Next track" class="w-11 h-11 flex items-center justify-center text-white/85 active:scale-90 transition cursor-pointer"><svg class="w-6 h-6" viewBox="0 0 24 24" fill="currentColor"><path d="M16 5h2v14h-2zM4 5l11 7-11 7z"/></svg></button>
          </div>
        </div>
      </div>
    `;
  }

  return topBar + bodyHtml;
}
