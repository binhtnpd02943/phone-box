// The left rail's content: clock, battery, mode buttons with badges and the theme switch, compact or expanded.
import { state } from '../core/state.js';
import { MODE, THEME } from '../core/constants.js';
import { getClockParts } from '../core/time.js';
import { REAL_ICONS } from '../assets/icons.js';
import { batteryGlyph } from '../widgets/battery.js';
import { quotaBadge } from './quota.js';

export function renderConsole() {
  const box = document.getElementById('left-console');
  const c = getClockParts();
  const isDark = state.theme === THEME.DARK;
  const runningCount = state.macApps.filter(a => a.running).length;

  const items = [
    { id: MODE.APPS,    label: 'Mac Apps', badge: String(runningCount), alert: false, iconKey: 'nav_apps' },
    { id: MODE.MACROS,  label: 'Actions',  badge: '8',                  alert: false, iconKey: 'nav_actions' },
    { id: MODE.QUOTA,   label: 'AI Quota', badge: quotaBadge().text,    alert: quotaBadge().alert, iconKey: 'nav_quota' },
    { id: MODE.STANDBY, label: 'StandBy',  badge: '3',                  alert: false, iconKey: 'nav_standby' }
  ];

  if (state.collapsed) {
    // COMPACT 58px RAIL: Touch-zone clock header + Real-Life 3D Icons + Corner Badges!
    const nextTheme = isDark ? THEME.LIGHT : THEME.DARK;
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
              data-action="setMode" data-mode="${it.id}"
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
          data-action="setTheme" data-theme="${nextTheme}"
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
              data-action="setMode" data-mode="${it.id}"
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
        <button data-action="setTheme" data-theme="${THEME.DARK}" style="${isDark ? 'background:var(--nav-active-bg);color:var(--ink-1);box-shadow:var(--nav-active-shadow)' : 'color:var(--ink-3)'}" class="h-[27px] rounded-[8px] cursor-pointer transition-all flex items-center justify-center gap-1.5">
          <span class="nav-3d-squircle w-[15px] h-[15px] shrink-0 block">
            <img src="${REAL_ICONS.nav_night}" alt="" class="w-full h-full object-cover block" draggable="false" />
          </span>
          <span>Dark</span>
        </button>
        <button data-action="setTheme" data-theme="${THEME.LIGHT}" style="${!isDark ? 'background:var(--nav-active-bg);color:var(--ink-1);box-shadow:var(--nav-active-shadow)' : 'color:var(--ink-3)'}" class="h-[27px] rounded-[8px] cursor-pointer transition-all flex items-center justify-center gap-1.5">
          <span class="nav-3d-squircle w-[15px] h-[15px] shrink-0 block">
            <img src="${REAL_ICONS.nav_day}" alt="" class="w-full h-full object-cover block" draggable="false" />
          </span>
          <span>Light</span>
        </button>
      </div>
    `;
  }
}
