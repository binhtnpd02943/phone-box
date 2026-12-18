// The left rail's frame: collapse by tap or swipe, theme and mode switches.
import { state } from '../core/state.js';
import { MODE, THEME } from '../core/constants.js';
import { flashHud } from './hud.js';

// The rail redraws the rail content and the stage, which are screens; main hands them in rather than a widget importing upward.
let screens = null;
export function initRail(s) { screens = s; }
const renderConsole = () => screens.renderConsole();
const renderStage = animate => screens.renderStage(animate);

export function syncHostClasses() {
  const host = document.getElementById('device-host');
  host.className = `theme-${state.theme} ${state.collapsed ? 'is-collapsed' : ''} mx-auto w-[652px] h-[340px] relative py-[3px]`;
  document.getElementById('top-collapse-label').textContent = state.collapsed ? 'Rail: Compact' : 'Rail: Expanded';
}

function setSidebarCollapsed(nextCollapsed) {
  if (state.collapsed === nextCollapsed) return;
  state.collapsed = nextCollapsed;
  syncHostClasses();
  renderConsole();
  if (state.mode === MODE.STANDBY) renderStage(false);
  flashHud(state.collapsed ? 'Collapsed rail · More deck space' : 'Expanded full Console rail', '#f97316');
}

export function toggleSidebar() {
  setSidebarCollapsed(!state.collapsed);
}

// Tapping the clock header or empty rail toggles it; a horizontal swipe collapses (left) or expands (right).
let railGesture = null;
export function onRailDown(e) {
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

export function onRailUp(e) {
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

export function onRailCancel() {
  railGesture = null;
  document.getElementById('left-console').classList.remove('zone-pressing');
}

export function setTheme(t, evt) {
  if (evt) evt.stopPropagation();
  state.theme = t;
  syncHostClasses();
  const isDark = t === THEME.DARK;
  document.getElementById('top-dark').className = isDark
    ? 'px-2.5 py-1 rounded-md font-medium cursor-pointer transition-all bg-[var(--foreground)] text-[var(--background)]'
    : 'px-2.5 py-1 rounded-md font-medium cursor-pointer transition-all text-[var(--muted-foreground)] hover:text-[var(--foreground)]';
  document.getElementById('top-light').className = !isDark
    ? 'px-2.5 py-1 rounded-md font-medium cursor-pointer transition-all bg-[var(--foreground)] text-[var(--background)]'
    : 'px-2.5 py-1 rounded-md font-medium cursor-pointer transition-all text-[var(--muted-foreground)] hover:text-[var(--foreground)]';

  renderConsole();
  flashHud(isDark ? 'Obsidian Dark Mode' : 'Studio Light Mode', '#f97316', isDark ? 'nav_night' : 'nav_day');
}

export function setMode(m, evt) {
  if (evt) evt.stopPropagation();
  state.mode = m;
  state.cliPrompt = false;
  if (m !== MODE.STANDBY) {
    state.standbyNight = false;
    document.getElementById('glass-root').classList.remove('standby-night');
  }
  renderConsole();
  renderStage(true);
}
