// Demo 'Claude Code finished' card and the switcher buttons that toggle the done and prompt screens.
import { state } from '../core/state.js';
import { REAL_ICONS } from '../assets/icons.js';
import { flashHud } from '../widgets/hud.js';
import { renderConsole } from './console.js';
import { renderStage } from './stage.js';

export function triggerDone() {
  state.cliDone = !state.cliDone;
  state.cliPrompt = false;
  renderConsole();
  renderStage(true);
  if (state.cliDone) flashHud('Claude Code finished · phone-box', '#10b981', 'claude');
}

export function dismissDone() {
  state.cliDone = false;
  renderConsole();
  renderStage(false);
}

export function showDoneOnMac() {
  dismissDone();
  flashHud('iTerm2 · Frontmost', '#22c55e', 'iterm');
}

export function renderDoneView() {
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
        <button data-action="dismissDone" class="h-[48px] rounded-[12px] hw-row font-semibold text-sm cursor-pointer">
          Dismiss
        </button>
        <button data-action="showDoneOnMac" class="h-[48px] rounded-[12px] bg-[#10b981] text-white font-semibold text-sm shadow cursor-pointer">
          Show on Mac
        </button>
      </div>
    </div>
  `;
}

export function triggerPrompt() {
  state.cliDone = false;
  state.cliPrompt = !state.cliPrompt;
  if (state.cliPrompt) {
    document.getElementById('glass-root').classList.remove('standby-night');
  }
  renderConsole();
  renderStage(true);
  if (state.cliPrompt) flashHud('Claude Code CLI awaiting confirmation', '#f97316', 'claude');
}
