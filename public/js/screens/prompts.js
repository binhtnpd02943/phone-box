// Claude Code prompt screens in the CLI's own look: permission (Bash / edit / other tools) and AskUserQuestion.
import { state } from '../core/state.js';
import { esc } from '../core/dom.js';
import { TOKEN, api } from '../core/api.js';
import { REAL_ICONS } from '../assets/icons.js';
import { RISK_LABEL } from '../core/constants.js';
import { mmss } from '../core/time.js';
import { flashHud } from '../widgets/hud.js';
import { renderStage } from './stage.js';
import { renderConsole } from './console.js';

const DEMO_CARD = {
  id: 'demo', kind: 'bash', tool: 'Bash', detail: 'npm test -- --test-name-pattern "approvals"', description: 'Run the approval queue tests',
  project: 'phone-box', cwd: '~/Projects/phone-box', risk: 'read', diff: [], questions: [], always: 'Yes, and don’t ask again for npm test:*', msLeft: 120000,
};
const claudeUI = { deadline: new Map(), total: new Map(), q: { id: null, tab: 0, picks: {} } };

/** Remembers each card's deadline on this phone's clock (the Mac sends msLeft, not a timestamp). */
export function trackDeadlines(list) {
  const now = Date.now();
  list.forEach(c => {
    if (!claudeUI.deadline.has(c.id)) {
      claudeUI.deadline.set(c.id, now + c.msLeft);
      claudeUI.total.set(c.id, Math.max(1, c.expiresAt - c.createdAt || c.msLeft));
    }
  });
  [...claudeUI.deadline.keys()].filter(id => !list.some(c => c.id === id)).forEach(id => { claudeUI.deadline.delete(id); claudeUI.total.delete(id); });
}

function msLeftOf(c) {
  const d = claudeUI.deadline.get(c.id);
  return d ? Math.max(0, d - Date.now()) : c.msLeft;
}

const ORB_R = 49, ORB_C = 2 * Math.PI * ORB_R;
function orbDash(c) {
  const frac = msLeftOf(c) / (claudeUI.total.get(c.id) || c.msLeft || 1);
  return `${(ORB_C * Math.min(1, frac)).toFixed(1)} ${ORB_C.toFixed(1)}`;
}

function promptPresence(c, count) {
  const asking = c.kind === 'question';
  return `
    <div class="ap-pres">
      <div class="ap-orb"><div class="ap-halo"></div>
        <svg viewBox="0 0 104 104"><circle cx="52" cy="52" r="${ORB_R}" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="3"/>
          <circle id="ap-ring" cx="52" cy="52" r="${ORB_R}" fill="none" stroke="var(--clay)" stroke-width="3" stroke-linecap="round" stroke-dasharray="${orbDash(c)}"/></svg>
        <div class="ap-core"><img src="${REAL_ICONS.claude}" alt=""></div></div>
      <div id="ap-tl" class="ap-tl">${mmss(msLeftOf(c) / 1000)}<small>to answer</small></div>
      <div class="ap-who"><b>${asking ? 'Claude is asking' : 'Claude Code'}</b>
        <span>${esc(c.project || 'Claude Code')}${count > 1 ? ` · 1 of ${count}` : ''}</span></div>
    </div>`;
}

/** Colors a shell command the way a terminal theme would. Input is escaped first. */
function shellHtml(cmd, danger) {
  let h = esc(cmd)
    .replace(/(&quot;.*?&quot;|&#39;.*?&#39;)/g, '<span class="s">$1</span>')
    .replace(/(^|\s)(--?[a-zA-Z][\w-]*)/g, '$1<span class="f">$2</span>');
  if (danger) h = h.replace(/\b(rm|sudo|mkfs|dd|shutdown|reboot)\b/g, '<span class="x">$1</span>');
  return h;
}

const baseName = p => String(p).split('/').filter(Boolean).pop() || p;
// a long path keeps its end, where the file name is
const tailCut = (s, n) => (s.length > n ? '…' + s.slice(-(n - 1)) : s);

function permissionPane(c) {
  const danger = c.risk === 'danger';
  const isWrite = c.tool === 'Write';
  const title = c.kind === 'bash' ? 'Bash command' : c.kind === 'edit' ? (isWrite ? 'Create file' : 'Edit file') : esc(c.tool);
  const body = c.kind === 'bash'
    ? `<div class="cmd">${shellHtml(c.detail, danger)}</div>${c.description ? `<div class="why">${esc(c.description)}</div>` : ''}`
    : c.kind === 'edit'
      ? `<div class="why">${esc(tailCut(c.cwd && c.detail.startsWith(c.cwd + '/') ? c.detail.slice(c.cwd.length + 1) : c.detail, 34))}</div><div class="tm-diff">${c.diff.map(l => `<div class="${l.op === '-' ? 'm' : 'p'}">${l.op} ${esc(l.text)}</div>`).join('')}</div>`
      : `<div class="cmd">${esc(c.detail)}</div>${c.description ? `<div class="why">${esc(c.description)}</div>` : ''}`;
  const ask = c.kind === 'edit'
    ? `Do you want to ${isWrite ? 'create' : 'make this edit to'} <b>${esc(baseName(c.detail))}</b>?`
    : 'Do you want to proceed?';
  const opts = [
    { n: 1, label: 'Yes', decision: 'allow' },
    ...(c.always ? [{ n: 2, label: esc(c.always), decision: 'allow', always: true }] : []),
    { label: 'No', decision: 'deny', no: true },
  ].map((o, i) => ({ ...o, n: i + 1 }));
  // a destructive command starts on "No", like a careful default
  const selected = danger ? opts.length - 1 : 0;
  return `
    <div class="tm">
      <div class="tm-box"><div class="tm-head"><b>${title}</b><span class="tm-tag ${c.risk}">${RISK_LABEL[c.risk] || ''}</span></div>${body}</div>
      <div class="tm-ask">${ask}</div>
      <div class="tm-list">${opts.map((o, i) => `
        <button class="tm-it ${i === selected ? 'sel' : ''} ${o.no ? 'no' : ''}" data-action="answerPrompt" data-decision="${o.decision}"${o.always ? ' data-always="1"' : ''}>
          <span class="c">${i === selected ? '❯' : ''}</span><span class="n">${o.n}.</span><span class="t">${o.label}</span></button>`).join('')}
      </div>
      <div class="tm-foot"><span>Tap to choose</span><button data-action="answerPrompt" data-decision="mac">Answer on Mac ↗</button></div>
    </div>`;
}

/* ---------- AskUserQuestion ---------- */

function questionState(c) {
  if (claudeUI.q.id !== c.id) claudeUI.q = { id: c.id, tab: 0, picks: {} };
  return claudeUI.q;
}

const answerText = (q, picks) => (picks[q.question] || []).join(', ');

function questionPane(c) {
  const qs = questionState(c);
  const n = c.questions.length;
  const tabs = c.questions.map((q, i) =>
    `<span class="tab ${i === qs.tab ? 'cur' : ''}" data-action="qTab" data-tab="${i}">${answerText(q, qs.picks) ? '☒' : '☐'} ${esc(q.header || `Q${i + 1}`)}</span>`).join('');
  const head = `<div class="tm-tabs"><span class="ar" data-action="qTab" data-tab="${Math.max(0, qs.tab - 1)}">←</span>${tabs}
    <span class="tab ${qs.tab === n ? 'cur' : 'dim'}" data-action="qTab" data-tab="${n}">✔ Submit</span><span class="ar" data-action="qTab" data-tab="${Math.min(n, qs.tab + 1)}">→</span></div>`;
  const foot = next => `<div class="tm-foot"><span>Tap to choose${next ? ` · <button class="go" data-action="qTab" data-tab="${qs.tab + 1}">Next →</button>` : ''}</span><button data-action="answerPrompt" data-decision="mac">Answer on Mac ↗</button></div>`;

  if (qs.tab >= n) {
    const answered = c.questions.filter(q => answerText(q, qs.picks));
    return `<div class="tm">${head}
      <h4>Review your answers</h4>
      ${answered.map(q => `<div style="color:var(--dim);margin-top:3px">● ${esc(q.header || q.question)} → <span style="color:var(--fg)">${esc(answerText(q, qs.picks))}</span></div>`).join('')}
      ${answered.length < n ? '<div class="tm-warn">⚠ You have not answered all questions</div>' : ''}
      <div class="tm-ask" style="color:var(--dim)">Ready to submit your answers?</div>
      <div class="tm-list">
        <button class="tm-it ${answered.length ? 'sel' : 'off'}" ${answered.length ? 'data-action="qSubmit"' : ''}><span class="c">${answered.length ? '❯' : ''}</span><span class="n">1.</span><span class="t">Submit answers</span></button>
        <button class="tm-it" data-action="answerPrompt" data-decision="deny"><span class="c"></span><span class="n">2.</span><span class="t">Cancel</span></button>
      </div>${foot(false)}</div>`;
  }
  const q = c.questions[qs.tab];
  const picked = qs.picks[q.question] || [];
  const rows = q.options.map((o, i) => {
    const on = picked.includes(o.label);
    return `<button class="tm-it ${on ? 'sel' : ''}" data-action="qPick" data-pick="${i}"><span class="c">${on ? '❯' : ''}</span><span class="n">${i + 1}.</span>
      <span class="t">${q.multiSelect ? (on ? '[✔] ' : '[ ] ') : ''}${esc(o.label)}</span>${o.description ? `<span class="d">${esc(o.description)}</span>` : ''}</button>`;
  }).join('');
  return `<div class="tm">${head}<h4>${esc(q.question)}</h4>
    <div class="tm-list" style="margin-top:5px">${rows}
      <div class="tm-it off"><span class="c"></span><span class="n">${q.options.length + 1}.</span><span class="t">Type something… (on the Mac)</span></div></div>
    ${foot(q.multiSelect || picked.length > 0)}</div>`;
}

function currentCard() { return state.prompts[0] || DEMO_CARD; }

export function qTab(i) {
  const c = currentCard();
  questionState(c).tab = Math.max(0, Math.min(c.questions.length, i));
  renderStage(false);
}

export function qPick(i) {
  const c = currentCard();
  const qs = questionState(c);
  const q = c.questions[qs.tab];
  const label = q.options[i].label;
  const now = qs.picks[q.question] || [];
  const next = q.multiSelect ? (now.includes(label) ? now.filter(l => l !== label) : [...now, label]) : [label];
  qs.picks = { ...qs.picks, [q.question]: next };
  if (!q.multiSelect) qs.tab += 1; // single choice moves on, like the CLI
  renderStage(false);
}

export function qSubmit() {
  const c = currentCard();
  const qs = questionState(c);
  const answers = Object.fromEntries(c.questions.filter(q => answerText(q, qs.picks)).map(q => [q.question, answerText(q, qs.picks)]));
  sendPromptAnswer(c, { decision: 'allow', answers });
}

/* ---------- shared ---------- */

export function renderPromptView() {
  const list = state.prompts.length ? state.prompts : [DEMO_CARD];
  const c = list[0];
  const tone = c.kind === 'question' ? 'ask' : c.risk === 'danger' ? 'danger' : '';
  return `<div class="ap ${tone}"><div class="ap-amb"></div>${promptPresence(c, list.length)}${c.kind === 'question' ? questionPane(c) : permissionPane(c)}</div>`;
}

function sendPromptAnswer(c, answer) {
  if (!TOKEN || c.id === 'demo') {
    state.cliPrompt = false; renderConsole(); renderStage(false);
    flashHud(answer.decision === 'deny' ? 'Command denied' : answer.decision === 'mac' ? 'Answer it on the Mac' : 'Approved', answer.decision === 'deny' ? '#ef4444' : '#10b981', 'claude');
    return;
  }
  api({ type: 'prompt', id: c.id, ...answer }).then(r =>
    flashHud(r.message, !r.ok ? '#f59e0b' : answer.decision === 'deny' ? '#ef4444' : '#10b981', 'claude'));
}

export function answerPrompt(decision, always = false) {
  sendPromptAnswer(currentCard(), { decision, ...(always ? { always: true } : {}) });
}

// countdown: touch only the ring and the clock, once a second
setInterval(() => {
  if (!state.cliPrompt) return;
  const c = currentCard();
  const ring = document.getElementById('ap-ring');
  const tl = document.getElementById('ap-tl');
  if (ring) ring.setAttribute('stroke-dasharray', orbDash(c));
  if (tl) tl.firstChild.textContent = mmss(msLeftOf(c) / 1000);
}, 1000);
