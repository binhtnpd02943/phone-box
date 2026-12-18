// AI Quota, Claude solo: each window shows time elapsed above budget used on one scale, plus a verdict.
import { state, macTz } from '../core/state.js';
import { esc } from '../core/dom.js';
import { REAL_ICONS } from '../assets/icons.js';

const PACE_H = 3600e3, PACE_D = 24 * PACE_H;
const PACE_WINDOWS = { session: 5 * PACE_H, week: 7 * PACE_D };

/** Straight-line pace from the start of the window to now, projected to the reset. Null when the window is idle. */
export function pacePlan(used, resetsAt, len, now) {
  const end = Date.parse(resetsAt);
  if (!(end > now)) return null; // no reset ahead: the window starts on the next prompt
  const start = end - len, elapsed = Math.min(1, Math.max(0.02, (now - start) / len));
  const projected = used / elapsed;
  const runsOutAt = used > 0 ? start + (now - start) * 100 / used : Infinity;
  const tone = projected <= 85 ? 'calm' : runsOutAt >= end ? 'warm' : 'hot';
  return { start, end, elapsed, projected, runsOutAt, tone };
}

// times follow the Mac's zone (macTz from /api/config), not the phone's clock setting
const paceTime = t => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: macTz.value });
// "Sat 19/12 18:00": a weekly reset needs its date, not just a weekday
const paceDay = t => new Date(t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'numeric', timeZone: macTz.value }).replace(',', '');
const paceDate = t => paceDay(t) + ' ' + paceTime(t);
/** "in 1d 8h", "in 3h 58m", "in 12m" */
export function paceIn(ms) {
  const m = Math.max(0, Math.round(ms / 6e4)), d = Math.floor(m / 1440), h = Math.floor(m % 1440 / 60);
  return d ? `in ${d}d ${h}h` : h ? `in ${h}h${m % 60 ? ` ${m % 60}m` : ''}` : `in ${m % 60}m`;
}
function paceCountdown(ms) {
  const s = Math.max(0, Math.floor(ms / 1e3));
  return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function paceTicks(n, onFrac, projFrac, cls) {
  let html = '';
  for (let i = 0; i < n; i++) {
    const f = (i + .5) / n, on = f <= onFrac, proj = !on && f <= projFrac;
    html += `<i class="${on ? 'on' : proj ? 'proj' : ''}" style="--n:${i}"></i>`;
  }
  return `<div class="pace-ticks ${cls}">${html}</div>`;
}

function paceRails(used, p, n, labelled) {
  const lbl = k => labelled ? `<span class="pace-k">${k}</span>` : '';
  const needle = p ? `<span class="pace-needle" style="left:calc(${p.elapsed * 100}% - 1px)"></span>` : '';
  const tone = p && p.tone !== 'calm' ? p.tone : '';
  return `
    <div class="pace-track">${lbl('Time')}<div class="pace-rel">${paceTicks(n, p ? p.elapsed : 0, 0, 'time')}${needle}</div></div>
    <div class="pace-track">${lbl('Used')}<div class="pace-rel">${paceTicks(n, used / 100, p ? Math.min(1, p.projected / 100) : 0, 'used ' + tone)}${needle}</div></div>`;
}

export function paceVerdict(p, used, short) {
  if (!p) return { tone: 'calm', html: `Not started${short ? '' : ' <em>· begins on your next prompt</em>'}` };
  const weekly = p.end - p.start > PACE_D, when = t => weekly ? paceDate(t) : paceTime(t);
  if (used >= 100) return { tone: 'hot', html: `Out <em>· back ${when(p.end)}</em>` };
  if (p.tone === 'hot') {
    const m = Math.round((p.end - p.runsOutAt) / 6e4);
    return { tone: 'hot', html: `Runs out ${when(p.runsOutAt)}${short ? '' : ` <em>· ${Math.floor(m / 60)}h ${m % 60}m early</em>`}` };
  }
  if (short) {
    // marked parts drop out in order (pr, then pt beside a date, then the whole note) when a narrow row overflows: paceFit
    const at = weekly ? `<span class="pd">${paceDay(p.end)}</span><span class="pt"> ${paceTime(p.end)}</span>` : `<span class="pt">${paceTime(p.end)}</span>`;
    return { tone: p.tone, html: `${used === 0 ? 'Unused' : p.tone === 'warm' ? 'Tight' : 'On pace'} <em>· <span class="pr">resets </span>${at}</em>` };
  }
  if (p.tone === 'warm') return { tone: 'warm', html: `Tight <em>· ~${Math.round(p.projected)}% at reset</em>` };
  return { tone: 'calm', html: `Plenty of room <em>· ~${Math.round(p.projected)}% at reset</em>` };
}

function paceWeek(used, resetsAt, name, now, anim, delay) {
  const p = pacePlan(used, resetsAt, PACE_WINDOWS.week, now), v = paceVerdict(p, used, true);
  return `
    <section class="${anim} bento-tile pace-wk" style="animation-delay:${delay}ms">
      <div class="b-cap pace-cap">${esc(name)}<span>${p ? paceIn(p.end - now) : ''}</span></div>
      <div class="b-thin pace-wk-num">${used}<small>%</small></div>
      <div class="pace-inst">${paceRails(used, p, 28, false)}</div>
      <div class="pace-say" style="--tone:var(--pace-${v.tone})">${v.html}</div>
    </section>`;
}

/** The whole Claude stage when Antigravity is closed. `cl` is a state.claudeAccounts entry. */
export function renderClaudePace(cl, accounts, anim) {
  const now = Date.now();
  const p = pacePlan(cl.sessionUsed, cl.sessionAt, PACE_WINDOWS.session, now), v = paceVerdict(p, cl.sessionUsed, false);
  const scale = p ? `
    <div class="pace-scale"><i></i><div>
      <span>${paceTime(p.start)}</span><span class="now" style="left:${p.elapsed * 100}%">now</span><span style="left:100%">${paceTime(p.end)}</span>
    </div></div>` : '';
  const status = cl.error
    ? `<span class="pace-live err" title="${esc(cl.error)}">${esc(cl.error)}</span>`
    : `<span class="pace-live">CLI</span>`;
  const switcher = accounts > 1
    ? `<button class="pace-chip" onclick="state.activeClaudeIdx=(state.activeClaudeIdx+1)%state.claudeAccounts.length;renderStage(false);">${state.activeClaudeIdx + 1}/${accounts}</button>` : '';
  return `
    <div class="pace">
      <section class="${anim} bento-tile pace-sess">
        <div class="pace-who">
          <img src="${REAL_ICONS.claude}" alt="" />
          <b>${esc(cl.plan)}</b><span>${esc(cl.email)}</span>
          <div class="pace-end">${status}${switcher}</div>
        </div>
        <div class="pace-readout">
          <div class="b-cap">5-hour limit</div>
          <div class="b-thin pace-big">${cl.sessionUsed}<small>%</small></div>
          <div class="pace-sub">used of this window</div>
        </div>
        <div class="pace-inst">
          ${paceRails(cl.sessionUsed, p, 48, true)}${scale}
          <div class="pace-verdict"><span class="pace-say" style="--tone:var(--pace-${v.tone})">${v.html}</span>
            ${p ? `<span class="pace-cd">refills in<b id="pace-cd" data-end="${p.end}">${paceCountdown(p.end - now)}</b></span>` : ''}</div>
        </div>
      </section>
      <div class="pace-pair">
        ${paceWeek(cl.weeklyUsed, cl.weeklyAt, 'Weekly limit', now, anim, 40)}
        ${cl.scopedLabel === null ? '' : paceWeek(cl.fableUsed, cl.fableAt, cl.scopedLabel ?? 'Fable', now, anim, 80)}
      </div>
    </div>`;
}

/** Keeps the scale's three labels apart: near either end "now" wins and the start or end time steps aside,
 *  and "now" itself never pokes past the track. Measured, so it holds at any width, rail state or font. */
function paceFitScale() {
  const box = document.querySelector('.pace-scale div');
  if (!box) return;
  const [start, now, end] = box.children, gap = 6;
  if (!now?.classList.contains('now')) return;
  now.style.transform = '';
  start.style.visibility = end.style.visibility = '';
  const b = box.getBoundingClientRect();
  let n = now.getBoundingClientRect();
  if (n.left < b.left) now.style.transform = 'none';
  else if (n.right > b.right) now.style.transform = 'translateX(-100%)';
  n = now.getBoundingClientRect();
  if (start.getBoundingClientRect().right + gap > n.left) start.style.visibility = 'hidden';
  if (end.getBoundingClientRect().left - gap < n.right) end.style.visibility = 'hidden';
}

/** Short verdicts that overflow their row shed words instead of being cut with "…": first "resets",
 *  then the time when a date is shown, then the whole note. */
function paceFitVerdicts() {
  for (const say of document.querySelectorAll('.pace-say')) {
    const em = say.querySelector('em');
    if (!em) continue;
    for (const el of em.querySelectorAll('span')) el.style.display = '';
    em.style.display = '';
    const steps = [em.querySelector('.pr'), em.querySelector('.pd') && em.querySelector('.pt'), em];
    for (const el of steps) {
      // em ellipsises inside the flex row, so its own scrollWidth is what shows the cut
      if (em.scrollWidth <= em.clientWidth + 0.5 && say.scrollWidth <= say.clientWidth + 0.5) break;
      if (el) el.style.display = 'none';
    }
  }
}

/** A header subtitle (model name, email) that cannot fit whole is left out rather than shown cut. */
function paceFitWho() {
  for (const sub of document.querySelectorAll('.pace-who > span')) {
    sub.style.display = '';
    if (sub.scrollWidth > sub.clientWidth + 0.5) sub.style.display = 'none';
  }
}

export function paceFit() { paceFitScale(); paceFitVerdicts(); paceFitWho(); }

/** Called every second by the page clock. */
export function tickPace() {
  const el = document.getElementById('pace-cd');
  if (el) el.textContent = paceCountdown(Number(el.dataset.end) - Date.now());
  paceFit();
}

// ---- Both apps live: two columns of compact rows, the same time-vs-used rails ----

const paceWindowOf = label => /week/i.test(label) ? PACE_WINDOWS.week : PACE_WINDOWS.session;

/** One limit as a compact row. `shown` is the number in the source app's own terms ('used' for Claude, 'left' for Antigravity). */
function paceRow({ label, used, resetsAt, gated, shown }, now) {
  if (gated) return `<div class="pace-row-lock">${esc(label)}<span>Locked by weekly</span></div>`;
  const p = pacePlan(used, resetsAt, paceWindowOf(label), now), v = paceVerdict(p, used, true);
  const num = shown === 'left' ? 100 - used : used;
  return `
    <div class="pace-row">
      <div class="pace-row-lbl">${esc(label)}${p ? `<span>${paceIn(p.end - now)}</span>` : ''}</div>
      <div class="b-thin pace-row-num">${num}<small>%</small><span>${shown}</span></div>
      <div class="pace-inst">${paceRails(used, p, 30, false)}</div>
      <div class="pace-say" style="--tone:var(--pace-${v.tone})">${v.html}</div>
    </div>`;
}

function paceCol(head, body, anim, delay) {
  return `<section class="${anim} bento-tile pace-col" style="animation-delay:${delay}ms"><div class="pace-who">${head}</div><div class="pace-rows">${body}</div></section>`;
}

/** The AI Quota stage while Antigravity runs: Antigravity left, Claude right. */
export function renderDualPace(ag, cl, accounts, anim) {
  const now = Date.now();
  const agBody = ag.buckets.length
    ? ag.buckets.map(b => `<div class="pace-group">${esc(b.group)}</div>` + b.rows.map(r =>
        paceRow({ label: r.label, used: 100 - r.left, resetsAt: r.resetsAt, gated: r.gated, shown: 'left' }, now)).join('')).join('')
    : `<div class="pace-empty">Reading Antigravity quota…</div>`;
  const agHead = `<img src="${REAL_ICONS.antigravity}" alt="" /><b>Antigravity</b><span>${esc(ag.model || '')}</span>
    <div class="pace-end"><span class="pace-live">Live</span></div>`;

  const switcher = accounts > 1
    ? `<button class="pace-chip" onclick="state.activeClaudeIdx=(state.activeClaudeIdx+1)%state.claudeAccounts.length;renderStage(false);">${state.activeClaudeIdx + 1}/${accounts}</button>` : '';
  const status = cl.error ? `<span class="pace-live err" title="${esc(cl.error)}">${esc(cl.error)}</span>` : `<span class="pace-live">CLI</span>`;
  const clHead = `<img src="${REAL_ICONS.claude}" alt="" /><b>${esc(cl.plan)}</b><div class="pace-end">${status}${switcher}</div>`;
  const clRows = [
    { label: '5-hour limit', used: cl.sessionUsed, resetsAt: cl.sessionAt },
    { label: 'Weekly limit', used: cl.weeklyUsed, resetsAt: cl.weeklyAt },
    ...(cl.scopedLabel === null ? [] : [{ label: cl.scopedLabel ?? 'Weekly Fable', used: cl.fableUsed, resetsAt: cl.fableAt }]),
  ].map(r => paceRow({ ...r, gated: false, shown: 'used' }, now)).join('');

  return `<div class="pace pace-dual">${paceCol(agHead, agBody, anim, 0)}${paceCol(clHead, clRows, anim, 40)}</div>`;
}
