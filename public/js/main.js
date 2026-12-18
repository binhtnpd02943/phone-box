// Entry module of the deck page: boots the deck, applies the Mac's live state, reports page facts to the Mac log.
import { state, macTz, pageBuild } from './core/state.js';
import { withAlpha } from './core/dom.js';
import { TOKEN, params, api, connect } from './core/api.js';
import { MODE } from './core/constants.js';
import { getClockParts, fmtResetAt } from './core/time.js';
import { registerActions, installDelegation } from './core/actions.js';
import { flashHud } from './widgets/hud.js';
import { syncHostClasses, toggleSidebar, onRailDown, onRailUp, onRailCancel, setTheme, setMode, initRail } from './widgets/rail.js';
import { scrubbing, startScrub, moveScrub, endScrub } from './widgets/scrub.js';
import { onPagerScroll, gotoPage } from './widgets/pager.js';
import { fitKiosk, startOledDrift } from './widgets/kiosk.js';
import { pushHist, refreshBento, currentTrack } from './widgets/bento.js';
import { tickPace } from './widgets/pace.js';
import { toggleBatteryPeek, pbBattery } from './widgets/battery.js';
import { renderStage } from './screens/stage.js';
import { renderConsole } from './screens/console.js';
import { onKeyMove, onKeyLeave, tapApp, flashCpuLoad, renderSystemStrip, syncAppLeds } from './screens/apps.js';
import { tapAction } from './screens/macros.js';
import { toggleStandbyNight, setStandbyFace, togglePomodoro, setPomoPreset, toggleMedia, nextTrack } from './screens/standby.js';
import { triggerDone, triggerPrompt, dismissDone, showDoneOnMac } from './screens/done.js';
import { inspectClaude, cycleClaudeAccount, switchClaudeAccount } from './screens/quota.js';
import { trackDeadlines, answerPrompt, qTab, qPick, qSubmit } from './screens/prompts.js';

initRail({ renderConsole, renderStage });

// every data-action / data-on-* name in the markup; arguments come from the element's data-*
registerActions({
  setTheme: (el, ev) => setTheme(el.dataset.theme, ev),
  setMode: (el, ev) => setMode(el.dataset.mode, ev),
  toggleSidebar, triggerPrompt, triggerDone, dismissDone, showDoneOnMac,
  onRailDown: (el, ev) => onRailDown(ev),
  onRailUp: (el, ev) => onRailUp(ev),
  onRailCancel, toggleBatteryPeek, flashCpuLoad,
  flashHud: el => flashHud(el.dataset.msg, el.dataset.color),
  tapApp: el => tapApp(el.dataset.id),
  tapAction: el => tapAction(el.dataset.id),
  onKeyMove: (el, ev) => onKeyMove(ev, el),
  onKeyLeave,
  pressKey: el => el.classList.add('is-pressing'),
  releaseKey: el => el.classList.remove('is-pressing'),
  removeSelf: el => el.remove(),
  startScrub: (el, ev) => startScrub(ev, el.dataset.scrub, el),
  moveScrub: (el, ev) => moveScrub(ev),
  endScrub, onPagerScroll,
  gotoPage: el => gotoPage(el.dataset.kind, Number(el.dataset.page)),
  setStandbyFace: el => setStandbyFace(el.dataset.face),
  toggleStandbyNight, togglePomodoro, toggleMedia,
  setPomoPreset: el => setPomoPreset(Number(el.dataset.min)),
  resetPomo: () => setPomoPreset(state.pomoTotal / 60),
  nextTrack: el => nextTrack(Number(el.dataset.step)),
  answerPrompt: el => answerPrompt(el.dataset.decision, 'always' in el.dataset),
  qTab: el => qTab(Number(el.dataset.tab)),
  qPick: el => qPick(Number(el.dataset.pick)),
  qSubmit, cycleClaudeAccount, switchClaudeAccount,
  inspectClaude: el => inspectClaude('inspect' in el.dataset),
});
installDelegation();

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
  if (state.mode === MODE.QUOTA && !state.cliPrompt && !state.cliDone) renderStage(false);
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
// Page errors go to the Mac log (as does what the quota screen drew, from quota.js): the phone screen cannot be seen over Wi-Fi.
addEventListener('error', e => TOKEN && api({ type: 'vp', value: `err ${e.message} @${e.lineno}` }));
addEventListener('resize', () => { clearTimeout(vpTimer); vpTimer = setTimeout(() => TOKEN && api({ type: 'vp', value: viewportFacts() }), 800); });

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
    if (state.mode === MODE.MACROS) renderStage(false);
  }
  if (!scrubbing) document.querySelectorAll('.strip-slot').forEach(el => { el.innerHTML = renderSystemStrip(); });
  if (state.mode === MODE.APPS && !state.cliPrompt) refreshBento(s);
  const onStandby = state.mode === MODE.STANDBY && !state.cliPrompt && !state.cliDone;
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
      if (pageBuild.value && pageBuild.value !== b) location.reload();
      pageBuild.value = b;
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

(async () => {
  const kiosk = params.get('frame') !== '1';
  if (kiosk) {
    startOledDrift();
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
