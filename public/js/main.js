// Entry module of the deck page: renders the rail and stages, and wires the page to the Mac daemon.
import { state, macTz } from './core/state.js';
import { esc, withAlpha } from './core/dom.js';
import { TOKEN, params, api, connect } from './core/api.js';
import { REAL_ICONS } from './assets/icons.js';
import { pushHist, renderBentoMini, renderBentoNp, paintLevel, refreshBento } from './widgets/bento.js';
import { renderClaudePace, renderDualPace, paceFit, tickPace } from './widgets/pace.js';
import { batteryGlyph, toggleBatteryPeek, pbBattery } from './widgets/battery.js';
import { trackDeadlines, renderPromptView, answerPrompt, qTab, qPick, qSubmit } from './screens/prompts.js';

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

function getClockParts() {
  // wall time in the Mac's zone (macTz), whatever zone the phone is set to
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: macTz.value, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date()).map(x => [x.type, x.value]));
  const h = Number(p.hour), m = Number(p.minute), s = Number(p.second);
  return {
    hh: String(h).padStart(2, '0'),
    mm: String(m).padStart(2, '0'),
    ss: String(s).padStart(2, '0'),
    hNum: h,
    mNum: m,
    sNum: s
  };
}

function tickLoop() {
  const c = getClockParts();
  const hmEl = document.getElementById('clock-hm');
  const sEl = document.getElementById('clock-s');
  if (hmEl) hmEl.textContent = `${c.hh}:${c.mm}`;
  if (sEl) sEl.textContent = `:${c.ss}`;
  tickPace();

  const fh = document.getElementById('flip-hh');
  const fm = document.getElementById('flip-mm');
  const fs = document.getElementById('flip-ss');
  if (fh) fh.textContent = c.hh;
  if (fm) fm.textContent = c.mm;
  if (fs) fs.textContent = c.ss;

  const secHand = document.getElementById('braun-sec');
  const minHand = document.getElementById('braun-min');
  const hrHand = document.getElementById('braun-hr');
  if (secHand && minHand && hrHand) {
    secHand.setAttribute('transform', `rotate(${c.sNum * 6} 90 90)`);
    minHand.setAttribute('transform', `rotate(${c.mNum * 6 + c.sNum * 0.1} 90 90)`);
    hrHand.setAttribute('transform', `rotate(${(c.hNum % 12) * 30 + c.mNum * 0.5} 90 90)`);
  }

  if (state.pomoRunning && state.pomoLeft > 0) {
    state.pomoLeft--;
    const pText = document.getElementById('pomo-time');
    const pArc = document.getElementById('pomo-arc');
    if (pText) {
      pText.textContent = `${String(Math.floor(state.pomoLeft / 60)).padStart(2, '0')}:${String(state.pomoLeft % 60).padStart(2, '0')}`;
    }
    if (pArc) {
      const circ = 2 * Math.PI * 46;
      pArc.style.strokeDashoffset = (circ * (1 - state.pomoLeft / state.pomoTotal)).toFixed(1);
    }
  }
}
setInterval(tickLoop, 1000);

function syncHostClasses() {
  const host = document.getElementById('device-host');
  host.className = `theme-${state.theme} ${state.collapsed ? 'is-collapsed' : ''} mx-auto w-[652px] h-[340px] relative py-[3px]`;
  document.getElementById('top-collapse-label').textContent = state.collapsed ? 'Rail: Compact' : 'Rail: Expanded';
}

function setSidebarCollapsed(nextCollapsed) {
  if (state.collapsed === nextCollapsed) return;
  state.collapsed = nextCollapsed;
  syncHostClasses();
  renderConsole();
  if (state.mode === 'standby') renderStage(false);
  flashHud(state.collapsed ? 'Collapsed rail · More deck space' : 'Expanded full Console rail', '#f97316');
}

function toggleSidebar() {
  setSidebarCollapsed(!state.collapsed);
}

/* ========================================================================
   DIRECT TOUCH-ZONE & SWIPE GESTURE HANDLER (NO CHEVRON ICON NEEDED)
   Touching clock header or empty sidebar surface toggles immediately;
   horizontal swipe left collapses, swipe right expands!
   ======================================================================== */
let railGesture = null;
function onRailDown(e) {
  const hitInteractive = e.target.closest('[data-stop-rail]');
  railGesture = {
    x: e.clientX,
    y: e.clientY,
    onControl: Boolean(hitInteractive)
  };
  if (!railGesture.onControl) {
    document.getElementById('left-console').classList.add('zone-pressing');
  }
}

function onRailUp(e) {
  const box = document.getElementById('left-console');
  box.classList.remove('zone-pressing');
  if (!railGesture) return;
  const dx = e.clientX - railGesture.x;
  const dy = e.clientY - railGesture.y;
  const wasOnControl = railGesture.onControl;
  railGesture = null;

  // Horizontal swipe works everywhere on the rail (even starting over an item!)
  if (Math.abs(dx) >= 18 && Math.abs(dx) > Math.abs(dy)) {
    if (dx < 0 && !state.collapsed) setSidebarCollapsed(true);
    else if (dx > 0 && state.collapsed) setSidebarCollapsed(false);
    return;
  }

  // Direct tap on clock/status zone or any empty rail area toggles collapse/expand!
  if (!wasOnControl && Math.hypot(dx, dy) < 10) {
    toggleSidebar();
  }
}

function onRailCancel() {
  railGesture = null;
  document.getElementById('left-console').classList.remove('zone-pressing');
}

function setTheme(t, evt) {
  if (evt) evt.stopPropagation();
  state.theme = t;
  syncHostClasses();
  const isDark = t === 'dark';
  document.getElementById('top-dark').className = isDark
    ? 'px-2.5 py-1 rounded-md font-medium cursor-pointer transition-all bg-[var(--foreground)] text-[var(--background)]'
    : 'px-2.5 py-1 rounded-md font-medium cursor-pointer transition-all text-[var(--muted-foreground)] hover:text-[var(--foreground)]';
  document.getElementById('top-light').className = !isDark
    ? 'px-2.5 py-1 rounded-md font-medium cursor-pointer transition-all bg-[var(--foreground)] text-[var(--background)]'
    : 'px-2.5 py-1 rounded-md font-medium cursor-pointer transition-all text-[var(--muted-foreground)] hover:text-[var(--foreground)]';

  renderConsole();
  flashHud(isDark ? 'Obsidian Dark Mode' : 'Studio Light Mode', '#f97316', isDark ? 'nav_night' : 'nav_day');
}

function setMode(m, evt) {
  if (evt) evt.stopPropagation();
  state.mode = m;
  state.cliPrompt = false;
  if (m !== 'standby') {
    state.standbyNight = false;
    document.getElementById('glass-root').classList.remove('standby-night');
  }
  renderConsole();
  renderStage(true);
}

function triggerDone() {
  state.cliDone = !state.cliDone;
  state.cliPrompt = false;
  renderConsole();
  renderStage(true);
  if (state.cliDone) flashHud('Claude Code finished · phone-box', '#10b981', 'claude');
}

function renderDoneView() {
  return `
    <div class="key-cascade flex-1 hw-card rounded-[15px] p-3.5 flex flex-col justify-between" style="border-color: #10b981">
      <div>
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <img src="${REAL_ICONS.claude}" class="w-[24px] h-[24px] rounded-[6px] shadow-sm" alt="" />
            <span class="text-sm font-semibold whitespace-nowrap">Claude Code finished</span>
          </div>
          <span class="text-xs font-mono text-[#10b981] whitespace-nowrap">4m 12s</span>
        </div>
        <div class="mt-2.5 hw-row rounded-[10px] p-2.5 text-xs space-y-1">
          <div class="font-semibold font-mono whitespace-nowrap">~/Projects/phone-box</div>
          <div class="truncate" style="color: var(--ink-2)">Added SSE state stream and token pairing; 12 tests passing.</div>
        </div>
      </div>
      <div class="grid grid-cols-2 gap-2.5 pt-2">
        <button onclick="state.cliDone=false;renderConsole();renderStage(false);" class="h-[48px] rounded-[12px] hw-row font-semibold text-sm cursor-pointer">
          Dismiss
        </button>
        <button onclick="state.cliDone=false;renderConsole();renderStage(false);flashHud('iTerm2 · Frontmost', '#22c55e', 'iterm');" class="h-[48px] rounded-[12px] bg-[#10b981] text-white font-semibold text-sm shadow cursor-pointer">
          Show on Mac
        </button>
      </div>
    </div>
  `;
}

function triggerPrompt() {
  state.cliDone = false;
  state.cliPrompt = !state.cliPrompt;
  if (state.cliPrompt) {
    document.getElementById('glass-root').classList.remove('standby-night');
  }
  renderConsole();
  renderStage(true);
  if (state.cliPrompt) flashHud('Claude Code CLI awaiting confirmation', '#f97316', 'claude');
}

/* ========================================================================
   REAL-LIFE 3D SIDEBAR CONSOLE (TOUCH-ZONE DRIVEN, ZERO CHEVRON ICON)
   ======================================================================== */
export function renderConsole() {
  const box = document.getElementById('left-console');
  const c = getClockParts();
  const isDark = state.theme === 'dark';
  const runningCount = state.macApps.filter(a => a.running).length;

  const items = [
    { id: 'apps',    label: 'Mac Apps', badge: String(runningCount), alert: false, iconKey: 'nav_apps' },
    { id: 'macros',  label: 'Actions',  badge: '8',                  alert: false, iconKey: 'nav_actions' },
    { id: 'quota',   label: 'AI Quota', badge: quotaBadge().text,    alert: quotaBadge().alert, iconKey: 'nav_quota' },
    { id: 'standby', label: 'StandBy',  badge: '3',                  alert: false, iconKey: 'nav_standby' }
  ];

  if (state.collapsed) {
    // COMPACT 58px RAIL: Touch-zone clock header + Real-Life 3D Icons + Corner Badges!
    const nextTheme = isDark ? 'light' : 'dark';
    const themeIcon = isDark ? REAL_ICONS.nav_day : REAL_ICONS.nav_night;

    box.innerHTML = `
      <div class="w-full py-1.5 px-1 rounded-[11px] flex flex-col items-center justify-center gap-1 hover:bg-[var(--nav-hover)] transition-colors">
        <span id="clock-hm" class="text-xs font-mono font-bold tabular leading-none tracking-tight" style="color: var(--ink-1)">${c.hh}:${c.mm}</span>
        ${batteryGlyph(state.battery, 'rail')}
      </div>

      <div class="flex flex-col items-center gap-2 my-auto">
        ${items.map(it => {
          const on = state.mode === it.id && !state.cliPrompt;
          const btnStyle = on
            ? `background: var(--nav-active-bg); border: 1px solid var(--nav-active-border); box-shadow: var(--nav-active-shadow)`
            : `background: transparent; border: 1px solid transparent`;
          const badgeCls = it.alert
            ? 'bg-[#f59e0b] text-white font-bold shadow-sm'
            : 'font-semibold shadow-sm';
          const badgeStyle = it.alert
            ? ''
            : `background: var(--badge-bg); color: var(--ink-1); border: 1px solid var(--divider)`;
          return `
            <button
              data-stop-rail="1"
              onclick="setMode('${it.id}', event)"
              title="${it.label}"
              style="${btnStyle}"
              class="nav-btn relative w-[44px] h-[44px] rounded-[13px] flex items-center justify-center cursor-pointer transition-all hover:bg-[var(--nav-hover)]">
              <div class="nav-3d-squircle w-[30px] h-[30px] shrink-0">
                <img src="${REAL_ICONS[it.iconKey]}" alt="${it.label}" class="w-full h-full object-cover block pointer-events-none" draggable="false" />
              </div>
              <span style="${badgeStyle}" class="absolute -top-1 -right-1 px-1 rounded-full text-xs leading-tight font-mono tabular z-10 ${badgeCls}">
                ${it.badge}
              </span>
            </button>
          `;
        }).join('')}
      </div>

      <div class="flex flex-col items-center pb-0.5">
        <button
          data-stop-rail="1"
          onclick="setTheme('${nextTheme}', event)"
          title="Switch Dark / Light"
          class="nav-btn w-[44px] h-[38px] rounded-[12px] hw-row flex items-center justify-center cursor-pointer hover:opacity-95 transition-all">
          <div class="nav-3d-squircle w-[26px] h-[26px] shrink-0">
            <img src="${themeIcon}" alt="Theme" class="w-full h-full object-cover block pointer-events-none" draggable="false" />
          </div>
        </button>
      </div>
    `;
  } else {
    // EXPANDED 154px CONSOLE: Full Clock/MacBook Touch Zone + Real-Life 3D Icons + Labels!
    box.innerHTML = `
      <div class="px-1.5 py-1 rounded-[11px] hover:bg-[var(--nav-hover)] transition-colors">
        <div class="flex items-center justify-between gap-1 whitespace-nowrap">
          <div class="flex items-baseline gap-1">
            <span id="clock-hm" class="text-[25px] leading-none font-semibold tracking-[-0.035em] tabular">${c.hh}:${c.mm}</span>
            <span id="clock-s" class="text-xs font-mono font-medium tabular text-[#f97316]">:${c.ss}</span>
          </div>
          ${state.battery ? batteryGlyph(state.battery, 'line') : ''}
        </div>
        <div class="flex items-center gap-1.5 text-xs font-mono mt-1 whitespace-nowrap" style="color: var(--ink-3)">
          <span class="w-1.5 h-1.5 rounded-full bg-[#10b981] shadow-[0_0_5px_rgba(16,185,129,0.7)] shrink-0"></span>
          <span>MacBook Pro</span>
        </div>
      </div>

      <div class="space-y-1 my-auto">
        ${items.map(it => {
          const on = state.mode === it.id && !state.cliPrompt;
          const st = on
            ? `background: var(--nav-active-bg); color: var(--ink-1); border: 1px solid var(--nav-active-border); box-shadow: var(--nav-active-shadow)`
            : `background: transparent; color: var(--ink-2); border: 1px solid transparent`;
          const badgeHtml = it.alert
            ? `<span class="px-1.5 py-0.5 rounded-full text-xs font-mono font-bold bg-[#f59e0b]/18 text-[#d97706]">${it.badge}</span>`
            : `<span class="font-mono text-xs tabular" style="color: var(--ink-3)">${it.badge}</span>`;
          return `
            <button
              data-stop-rail="1"
              onclick="setMode('${it.id}', event)"
              style="${st}"
              class="nav-btn w-full h-[35px] px-1.5 rounded-[10px] flex items-center justify-between text-xs font-medium cursor-pointer transition-all whitespace-nowrap hover:bg-[var(--nav-hover)]">
              <span class="flex items-center gap-2 min-w-0">
                <span class="nav-3d-squircle w-[22px] h-[22px] shrink-0 block">
                  <img src="${REAL_ICONS[it.iconKey]}" alt="" class="w-full h-full object-cover block pointer-events-none" draggable="false" />
                </span>
                <span>${it.label}</span>
              </span>
              ${badgeHtml}
            </button>
          `;
        }).join('')}
      </div>

      <div data-stop-rail="1" class="grid grid-cols-2 p-0.5 rounded-[10px] text-xs font-medium" style="background: var(--row-bg); border: 1px solid var(--divider)">
        <button onclick="setTheme('dark', event)" style="${isDark ? 'background:var(--nav-active-bg);color:var(--ink-1);box-shadow:var(--nav-active-shadow)' : 'color:var(--ink-3)'}" class="h-[27px] rounded-[8px] cursor-pointer transition-all flex items-center justify-center gap-1.5">
          <span class="nav-3d-squircle w-[15px] h-[15px] shrink-0 block">
            <img src="${REAL_ICONS.nav_night}" alt="" class="w-full h-full object-cover block" draggable="false" />
          </span>
          <span>Dark</span>
        </button>
        <button onclick="setTheme('light', event)" style="${!isDark ? 'background:var(--nav-active-bg);color:var(--ink-1);box-shadow:var(--nav-active-shadow)' : 'color:var(--ink-3)'}" class="h-[27px] rounded-[8px] cursor-pointer transition-all flex items-center justify-center gap-1.5">
          <span class="nav-3d-squircle w-[15px] h-[15px] shrink-0 block">
            <img src="${REAL_ICONS.nav_day}" alt="" class="w-full h-full object-cover block" draggable="false" />
          </span>
          <span>Light</span>
        </button>
      </div>
    `;
  }
}

function onKeyMove(e, el) {
  const rect = el.getBoundingClientRect();
  const px = (e.clientX - rect.left) / rect.width;
  const py = (e.clientY - rect.top) / rect.height;
  el.classList.add('is-hovering');
  el.style.setProperty('--rx', ((0.5 - py) * 14).toFixed(2) + 'deg');
  el.style.setProperty('--ry', ((px - 0.5) * 14).toFixed(2) + 'deg');
  el.style.setProperty('--gx', (px * 100).toFixed(1) + '%');
  el.style.setProperty('--gy', (py * 100).toFixed(1) + '%');
}

function onKeyLeave(el) {
  el.classList.remove('is-hovering', 'is-pressing');
  el.style.setProperty('--rx', '0deg');
  el.style.setProperty('--ry', '0deg');
  el.style.setProperty('--gx', '30%');
  el.style.setProperty('--gy', '22%');
}

function fireSheen(btnId) {
  const el = document.getElementById(btnId);
  if (!el) return;
  el.classList.remove('run-sheen');
  void el.offsetWidth;
  el.classList.add('run-sheen');
}

function tapApp(id) {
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

function tapAction(id) {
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

export let scrubbing = null;
function startScrub(e, kind, el) {
  scrubbing = { kind, el };
  el.setPointerCapture(e.pointerId);
  updateScrub(e);
}
function moveScrub(e) {
  if (scrubbing) updateScrub(e);
}
function endScrub() {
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

function renderSystemStrip() {
  return `
    <div class="system-strip h-[58px] rounded-[13px] grid grid-cols-4 overflow-hidden shrink-0">
      <button onclick="flashHud('LAN ${state.ip || 'unknown'}', '#10b981')" class="strip-cell px-2.5 py-1.5 flex flex-col justify-between text-left cursor-pointer" style="border-right: 1px solid var(--strip-divider)">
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

      <button onclick="flashHud('Apple Silicon Load: '+state.cpuLoad+'%', '#0ea5e9')" class="strip-cell px-2.5 py-1.5 flex flex-col justify-between text-left cursor-pointer" style="border-right: 1px solid var(--strip-divider)">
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

      <div onpointerdown="startScrub(event,'vol',this)" onpointermove="moveScrub(event)" onpointerup="endScrub()" onpointercancel="endScrub()"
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

      <div onpointerdown="startScrub(event,'bri',this)" onpointermove="moveScrub(event)" onpointerup="endScrub()" onpointercancel="endScrub()"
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
  return `<img src="${src}" alt="${esc(app.name)}" onerror="this.remove()" class="w-full h-full object-cover pointer-events-none block" draggable="false" />`;
}

function renderAppsView(animate) {
  return `
    <div class="bento"><div class="bento-left">
    ${renderPager('apps', state.macApps, (app, i) => {
          const isFront = state.frontApp === app.id && app.running;
          return `
            <button
              id="sock-${app.id}"
              onclick="tapApp('${app.id}')"
              onpointermove="onKeyMove(event, this)"
              onpointerleave="onKeyLeave(this)"
              onpointerdown="this.classList.add('is-pressing')"
              onpointerup="this.classList.remove('is-pressing')"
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

const SHORTCUTS_TILE = `
  <div class="w-full h-full flex items-center justify-center pointer-events-none" style="background: linear-gradient(135deg,#f472b6 0%,#a855f7 45%,#3b82f6 100%)">
    <svg viewBox="0 0 48 48" class="w-[52%] h-[52%] drop-shadow-lg">
      <path d="M14 8h14l-6 14h12L18 40l4-14H12z" fill="#fff" opacity=".95"/>
    </svg>
  </div>`;

const KEYS_PER_PAGE = 8;

function placeholderTile(app) {
  const [a, b, glyph] = app.tile;
  return `
    <div class="w-full h-full flex items-center justify-center pointer-events-none" style="background: linear-gradient(145deg, ${a}, ${b})">
      <span class="text-white font-bold text-[34px] drop-shadow-lg">${glyph}</span>
    </div>`;
}

function renderPager(kind, items, renderKey) {
  const pages = [];
  for (let i = 0; i < items.length; i += KEYS_PER_PAGE) pages.push(items.slice(i, i + KEYS_PER_PAGE));
  const cur = Math.min(state.page[kind] || 0, pages.length - 1);
  const blank = `<div class="lcd-socket opacity-40 pointer-events-none"><div class="lcd-lens lcd-dormant"></div></div>`;
  return `
    <div class="flex-1 min-h-0 flex flex-col">
      <div class="key-pager flex-1 min-h-0" data-kind="${kind}" onscroll="onPagerScroll(this)">
        ${pages.map(p => `
          <div class="key-page">
            <div class="grid grid-cols-4 grid-rows-2 gap-y-[9px] key-stage" style="column-gap: var(--key-gap-x)">
              ${p.map(renderKey).join('')}
              ${blank.repeat(KEYS_PER_PAGE - p.length)}
            </div>
          </div>`).join('')}
      </div>
      ${pages.length > 1 ? `
        <div class="flex items-center justify-center gap-1.5 h-[8px] pt-[3px]">
          ${pages.map((_, i) => `<button onclick="gotoPage('${kind}', ${i})" aria-label="Page ${i + 1}" class="page-dot ${i === cur ? 'page-dot-on' : ''} cursor-pointer"></button>`).join('')}
        </div>` : ''}
    </div>
  `;
}

function onPagerScroll(el) {
  const idx = Math.round(el.scrollLeft / el.clientWidth);
  const kind = el.dataset.kind;
  if (state.page[kind] === idx) return;
  state.page[kind] = idx;
  el.parentElement.querySelectorAll('.page-dot').forEach((d, i) => d.classList.toggle('page-dot-on', i === idx));
}

function gotoPage(kind, idx) {
  const el = document.querySelector(`.key-pager[data-kind="${kind}"]`);
  if (el) el.scrollTo({ left: idx * el.clientWidth, behavior: 'smooth' });
}

function restorePagers() {
  document.querySelectorAll('.key-pager').forEach(el => {
    el.scrollLeft = (state.page[el.dataset.kind] || 0) * el.clientWidth;
  });
}

function renderMacrosView(animate) {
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

function miniRing(pctLeft, gated) {
  const r = 8.5;
  const c = 2 * Math.PI * r;
  const offset = c - (pctLeft / 100) * c;
  const stroke = gated ? '#94a3b8' : pctLeft === 0 ? '#ef4444' : pctLeft <= 15 ? '#f59e0b' : '#10b981';
  return `
    <svg class="w-[20px] h-[20px] -rotate-90 shrink-0" viewBox="0 0 22 22">
      <circle cx="11" cy="11" r="${r}" fill="none" stroke="var(--track-bg)" stroke-width="2.5"/>
      ${pctLeft > 0
        ? `<circle cx="11" cy="11" r="${r}" fill="none" stroke="${stroke}" stroke-width="2.5" stroke-linecap="round" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}"/>`
        : `<circle cx="11" cy="11" r="2.2" fill="#ef4444"/>`}
    </svg>
  `;
}

function renderQuotaView(animate) {
  const cl = state.claudeAccounts[state.activeClaudeIdx];
  const anim = animate ? 'key-cascade' : '';

  const agCard = `
    <div class="${anim} hw-card rounded-[15px] p-2.5 flex flex-col justify-between min-w-0">
      <div class="flex items-center justify-between gap-1.5 pb-1.5" style="border-bottom: 1px solid var(--divider)">
        <div class="flex items-center gap-1.5 min-w-0">
          <img src="${REAL_ICONS.antigravity}" class="w-[20px] h-[20px] rounded-[5px] shadow-sm shrink-0" alt="" />
          <span class="text-xs font-semibold whitespace-nowrap">Antigravity</span>
        </div>
        <span class="px-1.5 py-0.5 rounded-full text-xs font-mono font-medium ${state.antigravity.running === false ? 'bg-zinc-500/12' : 'bg-[#10b981]/12 text-[#10b981]'} whitespace-nowrap shrink-0 flex items-center gap-1" style="${state.antigravity.running === false ? 'color: var(--ink-3)' : ''}">
          <span class="w-1.5 h-1.5 rounded-full ${state.antigravity.running === false ? 'bg-zinc-400' : 'bg-[#10b981]'}"></span>${state.antigravity.running === false ? 'Offline' : 'Live'}
        </span>
      </div>

      <div class="space-y-1.5 my-auto">
        ${state.antigravity.buckets.length ? '' : `<div class="text-xs text-center" style="color: var(--ink-3)">Open Antigravity on the Mac<br>to read its quota</div>`}
        ${state.antigravity.buckets.map(b => `
          <div class="space-y-1">
            <div class="text-xs font-semibold leading-none whitespace-nowrap" style="color: var(--ink-2)">${b.group}</div>
            <div class="space-y-1">
              ${b.rows.map(r => {
                const warn = !r.gated && r.left <= 10;
                return `
                  <div class="hw-row rounded-[8px] px-2 py-1 flex items-center justify-between gap-2">
                    <div class="leading-tight min-w-0">
                      <div class="text-xs font-medium whitespace-nowrap" style="color: var(--ink-1)">${r.label}</div>
                      <div class="text-xs font-mono whitespace-nowrap" style="color: var(--ink-3)">${r.resetsAt ? fmtCountdown(r.resetsAt) : r.reset}</div>
                    </div>
                    <div class="flex items-center gap-1.5 shrink-0 whitespace-nowrap">
                      <span class="text-xs font-mono font-bold tabular ${warn ? 'text-[#d97706]' : ''}" style="${!warn ? 'color:' + (r.gated ? 'var(--ink-3)' : 'var(--ink-1)') : ''}">${r.left}%</span>
                      ${miniRing(r.left, r.gated)}
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        `).join('')}
      </div>
    </div>
  `;

  const claudeCard = state.claudeInspect ? `
    <div class="${anim} hw-card rounded-[15px] p-2.5 flex flex-col justify-between min-w-0">
      <div class="flex items-center justify-between pb-1.5" style="border-bottom: 1px solid var(--divider)">
        <div class="flex items-center gap-1.5">
          <img src="${REAL_ICONS.claude}" class="w-[20px] h-[20px] rounded-[5px]" alt="" />
          <span class="text-xs font-semibold whitespace-nowrap">Account Details</span>
        </div>
        <button onclick="state.claudeInspect=false;renderStage(false);" class="px-2 py-0.5 rounded-[6px] hw-row text-xs font-medium cursor-pointer">
          Back
        </button>
      </div>

      <div class="space-y-2 text-xs my-auto">
        <div class="flex justify-between gap-2 whitespace-nowrap"><span style="color: var(--ink-3)">Sign-in</span><span class="font-medium">${cl.signIn}</span></div>
        <div class="flex justify-between gap-2 whitespace-nowrap"><span style="color: var(--ink-3)">Organization</span><span class="font-medium">${cl.org}</span></div>
        <div class="flex justify-between gap-2 whitespace-nowrap"><span style="color: var(--ink-3)">Plan</span><span class="font-semibold text-[#d96b45]">${cl.plan}</span></div>
        <div class="pt-1" style="border-top: 1px solid var(--divider)">
          <div style="color: var(--ink-3)">Email</div>
          <div class="font-mono font-medium mt-0.5 whitespace-nowrap">${cl.email}</div>
        </div>
      </div>

      <div class="pt-1.5 flex items-center justify-between text-xs whitespace-nowrap" style="border-top: 1px solid var(--divider)">
        <span class="font-mono" style="color: var(--ink-3)">Claude CLI</span>
        <span class="font-mono font-semibold text-[#10b981]">Active</span>
      </div>
    </div>
  ` : `
    <div class="${anim} hw-card rounded-[15px] p-2.5 flex flex-col justify-between min-w-0" style="animation-delay: 40ms">
      <div class="pb-1.5" style="border-bottom: 1px solid var(--divider)">
        <div class="flex items-center justify-between gap-1">
          <div class="flex items-center gap-1.5">
            <img src="${REAL_ICONS.claude}" class="w-[20px] h-[20px] rounded-[5px] shadow-sm shrink-0" alt="" />
            <span class="text-xs font-semibold whitespace-nowrap">${cl.plan}</span>
          </div>
          <div class="flex items-center gap-1 shrink-0">
            <button onclick="state.claudeInspect=true;renderStage(false);" class="px-1.5 py-0.5 rounded-[5px] hw-row text-xs font-medium cursor-pointer">
              Info
            </button>
            <button onclick="state.activeClaudeIdx=(state.activeClaudeIdx+1)%state.claudeAccounts.length;renderStage(false);flashHud('Switched Claude account', '#d96b45', 'claude');" class="px-1.5 py-0.5 rounded-[5px] hw-row text-xs font-mono cursor-pointer">
              ${state.activeClaudeIdx + 1}/${state.claudeAccounts.length}
            </button>
          </div>
        </div>
        <div class="text-xs font-mono mt-0.5 whitespace-nowrap" style="color: var(--ink-3)">${cl.email}</div>
      </div>

      <div class="space-y-2 my-auto">
        <div>
          <div class="flex items-center justify-between text-xs mb-0.5 whitespace-nowrap">
            <span class="font-medium">5-hour limit</span>
            <span class="font-mono font-bold tabular">${cl.sessionUsed}%</span>
          </div>
          <div class="h-[5px] rounded-full overflow-hidden" style="background: var(--track-bg)">
            <div class="bar-tween h-full rounded-full bg-[#e07a5f]" style="width: ${cl.sessionUsed}%"></div>
          </div>
          <div class="text-xs font-mono mt-0.5 leading-none whitespace-nowrap" style="color: var(--ink-3)">${cl.sessionReset}</div>
        </div>

        <div>
          <div class="flex items-center justify-between text-xs mb-0.5 whitespace-nowrap">
            <span class="font-medium">Weekly limit</span>
            <span class="font-mono font-bold tabular">${cl.weeklyUsed}%</span>
          </div>
          <div class="h-[5px] rounded-full overflow-hidden" style="background: var(--track-bg)">
            <div class="bar-tween h-full rounded-full bg-[#e07a5f]" style="width: ${cl.weeklyUsed}%"></div>
          </div>
          <div class="text-xs font-mono mt-0.5 leading-none whitespace-nowrap" style="color: var(--ink-3)">${cl.weeklyReset}</div>
        </div>

        <div class="${cl.scopedLabel === null ? 'hidden' : ''}">
          <div class="flex items-center justify-between text-xs mb-0.5 whitespace-nowrap">
            <span class="font-medium">${cl.scopedLabel ?? 'Weekly Fable'}</span>
            <span class="font-mono font-bold tabular">${cl.fableUsed}%</span>
          </div>
          <div class="h-[5px] rounded-full overflow-hidden" style="background: var(--track-bg)">
            <div class="bar-tween h-full rounded-full bg-[#e07a5f]" style="width: ${cl.fableUsed}%"></div>
          </div>
          <div class="text-xs font-mono mt-0.5 leading-none whitespace-nowrap" style="color: var(--ink-3)">${cl.fableReset}</div>
        </div>
      </div>

      <div class="pt-1 flex items-center justify-between text-xs font-mono whitespace-nowrap" style="border-top: 1px solid var(--divider); color: var(--ink-3)">
        <span>${cl.signIn}</span>
        ${cl.error ? `<span class="text-[#f59e0b] font-semibold truncate ml-2">${esc(cl.error)}</span>` : `<span class="text-[#10b981] font-semibold">CLI Active</span>`}
      </div>
    </div>
  `;

  // Antigravity's quota is only readable while it runs; when it is closed Claude takes the whole screen.
  const agOn = state.antigravity.running !== false;
  if (!agOn && !state.claudeInspect) return renderClaudePace(cl, state.claudeAccounts.length, anim);
  if (agOn && !state.claudeInspect) return renderDualPace(state.antigravity, cl, state.claudeAccounts.length, anim);
  return `
    <div class="flex-1 grid ${agOn ? 'grid-cols-2' : 'grid-cols-1'} gap-2 min-h-0">
      ${agOn ? agCard : ''}
      ${claudeCard}
    </div>
  `;
}

function toggleStandbyNight() {
  state.standbyNight = !state.standbyNight;
  document.getElementById('glass-root').classList.toggle('standby-night', state.standbyNight);
  renderStage(false);
  flashHud(state.standbyNight ? '620nm Night OLED Red Active' : 'Daylight StandBy Palette', '#ef4444');
}

function setStandbyFace(f) {
  state.standbyFace = f;
  renderStage(true);
}

function togglePomodoro() {
  state.pomoRunning = !state.pomoRunning;
  renderStage(false);
  flashHud(state.pomoRunning ? 'Focus Sprint Started' : 'Focus Sprint Paused', '#f97316');
}

function setPomoPreset(mins) {
  state.pomoRunning = false;
  state.pomoTotal = mins * 60;
  state.pomoLeft = mins * 60;
  renderStage(false);
}

export const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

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

function toggleMedia() {
  if (TOKEN && !state.media) { flashHud('Play something in Spotify or Music first', '#f59e0b', 'spotify'); return; }
  state.vinylPlaying = !state.vinylPlaying;
  renderStage(false);
  if (TOKEN) api({ type: 'media', cmd: 'toggle' }).then(r => { if (!r.ok) flashHud(r.message, '#f59e0b', 'spotify'); });
  else flashHud(state.vinylPlaying ? 'Turntable Playing' : 'Turntable Paused', '#1ed760', 'spotify');
}

function nextTrack(dir) {
  if (TOKEN) {
    api({ type: 'media', cmd: dir > 0 ? 'next' : 'prev' }).then(r => { if (!r.ok) flashHud(r.message, '#f59e0b', 'spotify'); });
    return;
  }
  state.trackIdx = (state.trackIdx + dir + state.tracks.length) % state.tracks.length;
  state.vinylPlaying = true;
  renderStage(false);
  flashHud(`Playing: ${state.tracks[state.trackIdx].title}`, '#1ed760', 'spotify');
}

function renderStandbyStage(animate) {
  const c = getClockParts();
  const anim = animate ? 'key-cascade' : '';
  const compact = !state.collapsed;

  const topBar = `
    <div class="flex items-center justify-between gap-2 shrink-0 pb-1">
      <div class="inline-flex p-0.5 rounded-full hw-card text-xs font-medium">
        <button onclick="setStandbyFace('flip')" class="px-2.5 py-0.5 rounded-full cursor-pointer transition-all whitespace-nowrap ${state.standbyFace==='flip' ? 'bg-[#f97316] text-white' : ''}" style="${state.standbyFace!=='flip'?'color:var(--ink-2)':''}">
          Flip Clock
        </button>
        <button onclick="setStandbyFace('chrono')" class="px-2.5 py-0.5 rounded-full cursor-pointer transition-all whitespace-nowrap ${state.standbyFace==='chrono' ? 'bg-[#f97316] text-white' : ''}" style="${state.standbyFace!=='chrono'?'color:var(--ink-2)':''}">
          Braun + Focus
        </button>
        <button onclick="setStandbyFace('vinyl')" class="px-2.5 py-0.5 rounded-full cursor-pointer transition-all whitespace-nowrap ${state.standbyFace==='vinyl' ? 'bg-[#f97316] text-white' : ''}" style="${state.standbyFace!=='vinyl'?'color:var(--ink-2)':''}">
          Vinyl
        </button>
      </div>

      <button onclick="toggleStandbyNight()" class="px-2.5 py-0.5 rounded-full hw-card text-xs font-mono cursor-pointer flex items-center gap-1.5 whitespace-nowrap">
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
                <button onclick="setPomoPreset(25)" class="px-2 py-0.5 rounded-[6px] hw-row text-xs font-mono cursor-pointer ${state.pomoTotal===1500?'font-bold text-[#f97316]':''}">25m</button>
                <button onclick="setPomoPreset(50)" class="px-2 py-0.5 rounded-[6px] hw-row text-xs font-mono cursor-pointer ${state.pomoTotal===3000?'font-bold text-[#f97316]':''}">50m</button>
              </div>
            </div>

            <div class="space-y-1.5">
              <button onclick="togglePomodoro()" class="w-full h-[32px] rounded-[9px] bg-[#f97316] text-white text-xs font-semibold cursor-pointer shadow-sm active:scale-[0.98]">
                ${state.pomoRunning ? 'Pause' : 'Start'}
              </button>
              <button onclick="setPomoPreset(state.pomoTotal/60)" class="w-full h-[26px] rounded-[8px] hw-row text-xs font-medium cursor-pointer">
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
            <button onclick="nextTrack(-1)" aria-label="Previous track" class="w-11 h-11 flex items-center justify-center text-white/85 active:scale-90 transition cursor-pointer"><svg class="w-6 h-6" viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h2v14H6zM20 5v14L9 12z"/></svg></button>
            <button onclick="toggleMedia()" aria-label="${playing ? 'Pause' : 'Play'}" class="w-[54px] h-[54px] rounded-full bg-white text-[#0b0b0d] flex items-center justify-center shadow-lg active:scale-95 transition cursor-pointer">${playing ? '<svg class="w-6 h-6" viewBox="0 0 24 24" fill="currentColor"><path d="M6.5 4.5h4v15h-4zM13.5 4.5h4v15h-4z"/></svg>' : '<svg class="w-6 h-6 ml-0.5" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l13-7.5z"/></svg>'}</button>
            <button onclick="nextTrack(1)" aria-label="Next track" class="w-11 h-11 flex items-center justify-center text-white/85 active:scale-90 transition cursor-pointer"><svg class="w-6 h-6" viewBox="0 0 24 24" fill="currentColor"><path d="M16 5h2v14h-2zM4 5l11 7-11 7z"/></svg></button>
          </div>
        </div>
      </div>
    `;
  }

  return topBar + bodyHtml;
}

export function renderStage(animate = false) {
  const stage = document.getElementById('deck-stage');
  if (state.cliPrompt) {
    stage.innerHTML = renderPromptView();
    return;
  }
  if (state.cliDone) {
    stage.innerHTML = renderDoneView();
    return;
  }
  if (state.mode === 'apps') stage.innerHTML = renderAppsView(animate);
  else if (state.mode === 'macros') stage.innerHTML = renderMacrosView(animate);
  else if (state.mode === 'quota') { stage.innerHTML = renderQuotaView(animate); paceFit(); reportQuota(); }
  else if (state.mode === 'standby') stage.innerHTML = renderStandbyStage(animate);
  restorePagers();
}

export const THERMAL = [['Cool', '#10b981'], ['Warm', '#f59e0b'], ['Hot', '#f97316'], ['Critical', '#ef4444']];
Object.assign(state, { ip: '', ms: null, thermal: 0, outName: 'Audio', macBri: null, prompts: [], media: null, tempC: null,
  agenda: [{ title: 'Sprint Sync', time: '10:00', accent: true }, { title: 'Techzen Review', time: '14:30' }] });

function fmtCountdown(iso) {
  const ms = Date.parse(iso) - Date.now();
  if (!(ms > 0)) return 'Resetting soon';
  const m = Math.floor(ms / 60000), d = Math.floor(m / 1440), hh = Math.floor(m % 1440 / 60);
  return d ? `Resets in ${d}d ${hh}h` : `Resets in ${hh}h ${m % 60}m`;
}
function fmtResetAt(iso, withDay) {
  if (!iso) return '';
  const t = new Date(iso);
  const time = t.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: macTz.value });
  return withDay ? `${t.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: macTz.value })} · ${time}` : `Resets at ${time}`;
}
function agLeft(re) {
  const rows = state.antigravity.buckets.filter(b => re.test(b.group)).flatMap(b => b.rows).filter(r => !r.gated);
  return rows.length ? Math.min(...rows.map(r => r.left)) : null;
}
function quotaBadge() {
  const cl = state.claudeAccounts[state.activeClaudeIdx] || {};
  const lefts = (state.antigravity.running === false ? [] : state.antigravity.buckets).flatMap(b => b.rows).filter(r => !r.gated).map(r => r.left)
    .concat([cl.sessionUsed, cl.weeklyUsed].filter(v => typeof v === 'number').map(v => 100 - v));
  // shown as used, the way Claude reports it
  const used = 100 - (lefts.length ? Math.min(...lefts) : 100);
  return { text: used + '%', alert: used >= 85 };
}

function applyQuota(q) {
  const c = q.claude;
  state.claudeAccounts = [{
    signIn: 'Claude AI', email: c.email || '—', org: c.org || '—', plan: c.plan, error: c.error,
    sessionUsed: c.session?.used ?? 0, sessionReset: fmtResetAt(c.session?.resetsAt, false), sessionAt: c.session?.resetsAt,
    weeklyUsed: c.weekly?.used ?? 0, weeklyReset: fmtResetAt(c.weekly?.resetsAt, true), weeklyAt: c.weekly?.resetsAt,
    scopedLabel: c.scoped?.label ?? null, fableUsed: c.scoped?.used ?? 0, fableReset: fmtResetAt(c.scoped?.resetsAt, true), fableAt: c.scoped?.resetsAt,
  }];
  state.activeClaudeIdx = 0;
  const a = q.antigravity;
  state.antigravity = {
    model: a.plan, running: a.running,
    buckets: a.groups.map(g => ({ group: g.group, rows: g.rows.map(r => ({ ...r, reset: r.gated ? 'Locked by weekly' : '' })) })),
  };
  renderConsole();
  if (state.mode === 'quota' && !state.cliPrompt && !state.cliDone) renderStage(false);
}

function applyPrompts(list) {
  trackDeadlines(list);
  const isNew = list.length && !list.some(c => state.prompts.some(o => o.id === c.id)) || list.length > state.prompts.length;
  state.prompts = list;
  state.cliPrompt = list.length > 0;
  if (state.cliPrompt) {
    state.cliDone = false;
    document.getElementById('glass-root').classList.remove('standby-night');
  }
  renderConsole();
  renderStage(!!isNew);
  if (isNew) flashHud('Claude Code needs your approval', '#f97316', 'claude');
}

export function ipShort() { return state.ip ? '.' + state.ip.split('.').slice(-2).join('.') : '–'; }
export function outShort() {
  const n = state.outName || 'Audio';
  if (/airpods/i.test(n)) return 'AirPods';
  if (/speaker/i.test(n)) return 'Speakers';
  // device names come from CoreAudio and land in innerHTML
  return n.split(' ')[0].replace(/[<>&"']/g, '');
}

// screen facts for the daemon log, so layout bugs on the real phone can be read from the Mac
function viewportFacts() {
  const probe = getComputedStyle(document.getElementById('safe-probe'));
  const vv = window.visualViewport;
  return `${innerWidth}x${innerHeight}@${devicePixelRatio} ${navigator.standalone ? 'app' : 'safari'}`
    + ` safe:${['Top', 'Right', 'Bottom', 'Left'].map(k => parseFloat(probe['padding' + k]) || 0).join(',')}`
    + ` screen:${screen.width}x${screen.height} client:${document.documentElement.clientWidth}x${document.documentElement.clientHeight}`
    + ` bg:${getComputedStyle(document.body).backgroundColor} host:${Math.round(document.getElementById('device-host').getBoundingClientRect().left)}-${Math.round(document.getElementById('device-host').getBoundingClientRect().right)}`
    + ` doc:${document.documentElement.scrollWidth} vv:${vv ? `${Math.round(vv.width)}x${Math.round(vv.height)}x${vv.scale.toFixed(2)}` : '-'} o:${window.orientation ?? '-'} a:${screen.orientation?.angle ?? '-'}`;
}
let vpTimer;
let pageBuild = null;
// Page errors and what the quota screen drew go to the Mac log: the phone screen cannot be seen over Wi-Fi.
addEventListener('error', e => TOKEN && api({ type: 'vp', value: `err ${e.message} @${e.lineno}` }));
let quotaSeen = '';
function reportQuota() {
  const cols = [...document.querySelectorAll('.pace-col, .pace-sess')].map(c => c.querySelector('b')?.textContent + ':' + c.querySelectorAll('.pace-row, .pace-row-lock, .pace-group, .pace-inst').length);
  const v = `quota b:${pageBuild} say:${document.querySelector(".pace-say")?.textContent.trim().split(" ")[0]} ag:${state.antigravity.running} groups:${state.antigravity.buckets.length} drawn:${cols.join(',') || 'none'}`;
  if (TOKEN && v !== quotaSeen) { quotaSeen = v; api({ type: 'vp', value: v }); }
}
addEventListener('resize', () => { clearTimeout(vpTimer); vpTimer = setTimeout(() => TOKEN && api({ type: 'vp', value: viewportFacts() }), 800); });

const SCRUB_GAP_MS = 80;
let lastScrubSent = 0;
function sendScrub(kind, final = false) {
  const now = Date.now();
  if (!final && now - lastScrubSent < SCRUB_GAP_MS) return;
  lastScrubSent = now;
  api(kind === 'vol' ? { type: 'volume', value: state.macVol } : { type: 'brightness', value: state.macBri })
    .then(r => { if (final && !r.ok) flashHud(r.message, '#ef4444'); });
}

function syncAppLeds() {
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

function applyMac(s) {
  if (s.running) state.macApps.forEach(a => { a.running = s.running.includes(a.id); });
  if ('front' in s) state.frontApp = s.front;
  if (s.running || 'front' in s) syncAppLeds();
  if (s.running) renderConsole(); // rail badge counts running apps
  if ('vol' in s && !scrubbing) state.macVol = s.vol;
  if ('bri' in s && !scrubbing) state.macBri = s.bri;
  if ('cpu' in s) { state.cpuLoad = s.cpu; pushHist('cpu', s.cpu); }
  if ('ip' in s) state.ip = s.ip;
  if ('ms' in s) { state.ms = s.ms; pushHist('ms', s.ms); }
  if ('thermal' in s) state.thermal = s.thermal;
  if ('out' in s) state.outName = s.out;
  if ('micMuted' in s && s.micMuted !== state.micMuted) {
    state.micMuted = s.micMuted;
    if (state.mode === 'macros') renderStage(false);
  }
  if (!scrubbing) document.querySelectorAll('.strip-slot').forEach(el => { el.innerHTML = renderSystemStrip(); });
  if (state.mode === 'apps' && !state.cliPrompt) refreshBento(s);
  const onStandby = state.mode === 'standby' && !state.cliPrompt && !state.cliDone;
  if ('media' in s) {
    const prev = state.media, m = s.media;
    state.media = m;
    state.vinylPlaying = !!m?.playing;
    const sameTrack = prev && m && prev.title === m.title && prev.playing === m.playing && prev.art === m.art;
    // progress-only updates touch the bar, so the spinning record doesn't restart every 2s
    if (onStandby && state.standbyFace === 'vinyl') {
      const bar = document.getElementById('vinyl-bar');
      if (sameTrack && bar) {
        const t = currentTrack();
        bar.style.width = t.pct + '%';
        document.getElementById('np-pos').textContent = t.posLabel;
      } else renderStage(false);
    }
  }
  if ('tempC' in s) {
    state.tempC = s.tempC;
    if (onStandby && state.standbyFace === 'flip') renderStage(false);
  }
}

function startLink() {
  let wasDown = false;
  const es = connect({
    build: b => {
      if (pageBuild && pageBuild !== b) location.reload();
      pageBuild = b;
    },
    state: applyMac,
    prompts: applyPrompts,
    quota: applyQuota,
    battery: raw => window.pbBattery(raw),
    toast: t => flashHud(t.message, t.ok ? '#10b981' : '#ef4444'),
  }, viewportFacts());
  es.onopen = () => { if (wasDown) flashHud('Mac connected', '#10b981'); wasDown = false; };
  es.onerror = () => { if (!wasDown) flashHud('Reconnecting to Mac…', '#f59e0b'); wasDown = true; };
}

async function loadDeck() {
  if (!TOKEN) return false;
  try {
    const r = await fetch('/api/config', { headers: { 'X-PB-Token': TOKEN } });
    if (!r.ok) return false;
    const cfg = await r.json();
    state.macApps = cfg.apps.map(a => ({
      ...a, running: false, glowSoft: withAlpha(a.glow, 0.4),
      tile: a.tile,
    }));
    state.actionKeys = cfg.actions.map(a => ({
      id: a.id, iconKey: a.icon || null, name: a.name, glow: a.glow, glowSoft: withAlpha(a.glow, 0.4), msg: a.name,
    }));
    state.frontApp = null;
    state.agenda = cfg.agenda;
    if (cfg.tz) macTz.value = cfg.tz;
    return true;
  } catch {
    return false;
  }
}

// Scale the 316px-tall V.11 screen to fill the real display between the notch and the home bar.
const DESIGN_H = 316;
// iOS reserves 44px on both long sides and 21px for the home bar, but only one side has the notch.
// Keep the notch side as given; elsewhere leave just enough to clear the rounded display corners.
const SIDE_CLEAR = 8;     // clears the 39pt rounded display corners
const HOME_BAR_CLEAR = 6; // the home indicator floats over content; only keep it off the cards' edge
const NOTCH_KEY = 'pb-notch-side';
// window.orientation is the device turn (90 = notch on the left); screen.orientation.angle counts the other way on iOS.
// A landscape launch on iOS 16 reports 0, so the last side seen is remembered (left when never seen).
function notchSide() {
  const side = window.orientation === 90 ? 'left' : window.orientation === -90 ? 'right' : null;
  try {
    if (side) localStorage.setItem(NOTCH_KEY, side);
    return side || localStorage.getItem(NOTCH_KEY) || 'left';
  } catch {
    return side || 'left';
  }
}
function screenInsets(px) {
  let left = px('paddingLeft'), right = px('paddingRight');
  if (left || right) {
    if (notchSide() === 'left') right = Math.min(right, SIDE_CLEAR);
    else left = Math.min(left, SIDE_CLEAR);
  }
  return { left, right, top: px('paddingTop'), bottom: Math.min(px('paddingBottom'), HOME_BAR_CLEAR) };
}

function fitKiosk() {
  const probe = getComputedStyle(document.getElementById('safe-probe'));
  const px = k => parseFloat(probe[k]) || 0;
  // iOS 16 home-screen apps can report a bogus innerWidth/innerHeight (980x865); the root element's client box is the real viewport
  const root = document.documentElement;
  const vw = root.clientWidth, vh = root.clientHeight;
  const { left, right, top } = screenInsets(px);
  // A landscape home-screen launch on iOS 16 gives the web view only 812x331 (checked on the device: nothing paints below,
  // even unclipped) until the phone is rotated. The home bar sits in that lost strip, so its margin is not taken twice.
  const shortSide = Math.min(screen.width, screen.height);
  const bottom = vh < shortSide - 20 ? 0 : screenInsets(px).bottom;
  const availW = vw - left - right;
  const availH = vh - top - bottom;
  const s = availH / DESIGN_H;
  const host = document.getElementById('device-host');
  host.style.width = (availW / s) + 'px';
  host.style.height = DESIGN_H + 'px';
  host.style.transform = `translate(${left}px, ${top}px) scale(${s})`;
  restorePagers();
}

(async () => {
  const kiosk = params.get('frame') !== '1';
  if (kiosk) {
    const DRIFT = [[0, 0], [1, 1], [2, 0], [1, -1], [0, -2], [-1, -1], [-2, 0], [-1, 1]];
    const OLED_SHIFT_MS = 60_000;
    let drift = 0;
    setInterval(() => {
      const [dx, dy] = DRIFT[++drift % DRIFT.length];
      document.getElementById('glass-inner').style.transform = `translate(${dx}px, ${dy}px)`;
    }, OLED_SHIFT_MS);
    document.documentElement.classList.add('kiosk');
    addEventListener('resize', fitKiosk);
    addEventListener('orientationchange', fitKiosk);
    window.visualViewport?.addEventListener('resize', fitKiosk);
    // a home-screen launch on iOS 16 settles the real size (and safe-area insets) late without a resize event
    [300, 1000, 2500].forEach(ms => setTimeout(fitKiosk, ms));
    setTimeout(() => TOKEN && api({ type: 'vp', value: 'settled ' + viewportFacts() }), 3000);
    addEventListener('pageshow', fitKiosk);
    fitKiosk();
  }
  const live = await loadDeck();
  syncHostClasses();
  renderConsole();
  renderStage(true);
  tickLoop();
  if (live) startLink();
  else flashHud(TOKEN ? 'Mac refused the pairing token' : 'Demo mode · open the link from the Mac terminal', '#f59e0b');
})();

// the iOS app calls this after load with each battery report (ios/PhoneBox/App.swift)
window.pbBattery = raw => pbBattery(raw, { flashHud, renderConsole });

// shortcut: inline handlers still call globals; removed when handlers move to data-action (Task 7)
Object.assign(window, {
  state, flashHud, renderConsole, renderStage, setTheme, toggleSidebar, setMode, triggerPrompt, triggerDone,
  onRailDown, onRailUp, onRailCancel, onKeyMove, onKeyLeave, startScrub, moveScrub, endScrub, onPagerScroll, gotoPage,
  tapApp, tapAction, toggleMedia, nextTrack, toggleStandbyNight, togglePomodoro, setPomoPreset, setStandbyFace,
  toggleBatteryPeek, answerPrompt, qTab, qPick, qSubmit,
});
