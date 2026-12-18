// AI Quota screen: the pace layouts or the account details card, the rail's quota badge, and what the screen drew for the Mac log.
import { state, pageBuild } from '../core/state.js';
import { esc } from '../core/dom.js';
import { TOKEN, api } from '../core/api.js';
import { fmtCountdown } from '../core/time.js';
import { REAL_ICONS } from '../assets/icons.js';
import { renderClaudePace, renderDualPace } from '../widgets/pace.js';
import { flashHud } from '../widgets/hud.js';
import { renderStage } from './stage.js';

export function inspectClaude(on) {
  state.claudeInspect = on;
  renderStage(false);
}

export function cycleClaudeAccount() {
  state.activeClaudeIdx = (state.activeClaudeIdx + 1) % state.claudeAccounts.length;
  renderStage(false);
}

export function switchClaudeAccount() {
  cycleClaudeAccount();
  flashHud('Switched Claude account', '#d96b45', 'claude');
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

export function renderQuotaView(animate) {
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
        <button data-action="inspectClaude" class="px-2 py-0.5 rounded-[6px] hw-row text-xs font-medium cursor-pointer">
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
            <button data-action="inspectClaude" data-inspect="1" class="px-1.5 py-0.5 rounded-[5px] hw-row text-xs font-medium cursor-pointer">
              Info
            </button>
            <button data-action="switchClaudeAccount" class="px-1.5 py-0.5 rounded-[5px] hw-row text-xs font-mono cursor-pointer">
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

export function agLeft(re) {
  const rows = state.antigravity.buckets.filter(b => re.test(b.group)).flatMap(b => b.rows).filter(r => !r.gated);
  return rows.length ? Math.min(...rows.map(r => r.left)) : null;
}
export function quotaBadge() {
  const cl = state.claudeAccounts[state.activeClaudeIdx] || {};
  const lefts = (state.antigravity.running === false ? [] : state.antigravity.buckets).flatMap(b => b.rows).filter(r => !r.gated).map(r => r.left)
    .concat([cl.sessionUsed, cl.weeklyUsed].filter(v => typeof v === 'number').map(v => 100 - v));
  // shown as used, the way Claude reports it
  const used = 100 - (lefts.length ? Math.min(...lefts) : 100);
  return { text: used + '%', alert: used >= 85 };
}

let quotaSeen = '';
export function reportQuota() {
  const cols = [...document.querySelectorAll('.pace-col, .pace-sess')].map(c => c.querySelector('b')?.textContent + ':' + c.querySelectorAll('.pace-row, .pace-row-lock, .pace-group, .pace-inst').length);
  const v = `quota b:${pageBuild.value} say:${document.querySelector(".pace-say")?.textContent.trim().split(" ")[0]} ag:${state.antigravity.running} groups:${state.antigravity.buckets.length} drawn:${cols.join(',') || 'none'}`;
  if (TOKEN && v !== quotaSeen) { quotaSeen = v; api({ type: 'vp', value: v }); }
}
