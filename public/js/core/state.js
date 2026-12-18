// The page's one mutable state object, its derived labels, plus the Mac's time zone and daemon build once the Mac has said them.
export const state = {
  theme: 'light',
  collapsed: true,
  mode: 'apps',
  standbyFace: 'flip',
  standbyNight: false,
  frontApp: 'antigravity',
  cliPrompt: false,
  battery: null,          // { level, state, at } from iOS Shortcuts via the daemon; null until the first report
  batterySamples: [],
  batteryArmed: { 20: true, 10: true },
  cliDone: false,
  page: { apps: 0, macros: 0 },
  claudeInspect: false,
  activeClaudeIdx: 0,
  cpuLoad: 14,
  macVol: 72,
  macBri: 80,
  micMuted: false,
  camOn: true,

  pomoTotal: 25 * 60,
  pomoLeft: 25 * 60,
  pomoRunning: false,

  vinylPlaying: true,
  trackIdx: 0,
  tracks: [
    { title: 'Midnight City', artist: 'M83 · Hurry Up, We\'re Dreaming', time: '02:18 / 04:03', pct: 56, color: '#e11d48' },
    { title: 'Veridis Quo', artist: 'Daft Punk · Discovery', time: '01:44 / 05:45', pct: 32, color: '#2563eb' },
    { title: 'Everything In Its Right Place', artist: 'Radiohead · Kid A', time: '03:05 / 04:11', pct: 74, color: '#d97706' }
  ],

  macApps: [
    { id: 'antigravity', name: 'Antigravity', running: true, glow: '#3b82f6', glowSoft: 'rgba(59, 130, 246, 0.38)' },
    { id: 'claude', name: 'Claude', running: true, glow: '#d96b45', glowSoft: 'rgba(217, 107, 69, 0.42)' },
    { id: 'vscode', name: 'VS Code', running: true, glow: '#0284c7', glowSoft: 'rgba(2, 132, 199, 0.38)' },
    { id: 'iterm', name: 'iTerm2', running: true, glow: '#22c55e', glowSoft: 'rgba(34, 197, 94, 0.38)' },
    { id: 'chrome', name: 'Google Chrome', running: true, glow: '#eab308', glowSoft: 'rgba(234, 179, 8, 0.36)' },
    { id: 'docker', name: 'Docker Desktop', running: false, glow: '#0ea5e9', glowSoft: 'rgba(14, 165, 233, 0.40)' },
    { id: 'spotify', name: 'Spotify', running: true, glow: '#1ed760', glowSoft: 'rgba(30, 215, 96, 0.38)' },
    { id: 'tableplus', name: 'TablePlus', running: false, glow: '#f59e0b', glowSoft: 'rgba(245, 158, 11, 0.40)' },
    { id: 'cursor', name: 'Cursor', running: true, glow: '#a1a1aa', glowSoft: 'rgba(161, 161, 170, 0.40)', tile: ['#27272a', '#09090b', '▲'] },
    { id: 'figma', name: 'Figma', running: false, glow: '#a259ff', glowSoft: 'rgba(162, 89, 255, 0.40)', tile: ['#f24e1e', '#a259ff', 'F'] },
    { id: 'postman', name: 'Postman', running: false, glow: '#ff6c37', glowSoft: 'rgba(255, 108, 55, 0.40)', tile: ['#ff8a5c', '#ff6c37', 'P'] },
    { id: 'xcode', name: 'Xcode', running: false, glow: '#1e90ff', glowSoft: 'rgba(30, 144, 255, 0.40)', tile: ['#4fb3ff', '#1565c0', 'X'] },
    { id: 'slack', name: 'Slack', running: true, glow: '#e01e5a', glowSoft: 'rgba(224, 30, 90, 0.40)', tile: ['#4a154b', '#2b0a2c', '#'] }
  ],

  actionKeys: [
    {
      id: 'act-lock', iconKey: 'act_passwords', name: 'Lock Mac', glow: '#eab308',
      glowSoft: 'rgba(234, 179, 8, 0.38)',
      msg: 'Mac locked · display asleep'
    },
    {
      id: 'act-test', iconKey: 'act_automator', name: 'Run Test Suite', glow: '#38bdf8',
      glowSoft: 'rgba(56, 189, 248, 0.38)',
      msg: 'Started bun test --watch on Mac'
    },
    {
      id: 'act-wave', iconKey: 'act_audio', name: 'Route Studio Audio', glow: '#a855f7',
      glowSoft: 'rgba(168, 85, 247, 0.38)',
      msg: 'Output → AirPods Pro'
    },
    {
      id: 'act-kill', iconKey: 'act_activity', name: 'Kill Port :3000', glow: '#10b981',
      glowSoft: 'rgba(16, 185, 129, 0.38)',
      msg: 'Freed stuck port :3000 (PID 48291)'
    },
    {
      id: 'act-space', iconKey: 'act_mission', name: 'Split Coding Workspace', glow: '#64748b',
      glowSoft: 'rgba(100, 116, 139, 0.38)',
      msg: 'Arranged IDE + Terminal 60/40 Split'
    },
    {
      id: 'act-shot', iconKey: 'act_screenshot', name: 'Capture Area to Clipboard', glow: '#f59e0b',
      glowSoft: 'rgba(245, 158, 11, 0.38)',
      msg: 'Captured Retina region to Mac Clipboard'
    },
    {
      id: 'act-mic', iconKey: 'act_mic', name: 'Toggle Microphone', glow: '#a855f7',
      glowSoft: 'rgba(168, 85, 247, 0.40)',
      msg: 'Toggled macOS CoreAudio microphone'
    },
    {
      id: 'act-shortcut', iconKey: 'shortcuts', name: 'Apple Shortcut', glow: '#ec4899',
      glowSoft: 'rgba(236, 72, 153, 0.40)',
      msg: 'Ran Shortcut “Start Coding Day”'
    },
    {
      id: 'act-gh', iconKey: null, name: 'Open Repo on GitHub', glow: '#6366f1',
      glowSoft: 'rgba(99, 102, 241, 0.40)',
      msg: 'Opened github.com/techzen/phone-box'
    },
    {
      id: 'act-night', iconKey: null, name: 'Night Shift', glow: '#f97316',
      glowSoft: 'rgba(249, 115, 22, 0.40)',
      msg: 'Ran Shortcut “Night Shift Toggle”'
    }
  ],

  antigravity: {
    model: 'Gemini 4 Carbon',
    buckets: [
      {
        group: 'Gemini Models',
        rows: [
          { label: 'Weekly limit', reset: 'Resets in 1d 5h', left: 10, gated: false, resetsAt: new Date(Date.now() + 29 * 36e5).toISOString() },
          { label: '5h limit', reset: 'Resets in 3h 24m', left: 99, gated: false, resetsAt: new Date(Date.now() + 3.4 * 36e5).toISOString() }
        ]
      },
      {
        group: 'Claude & GPT models',
        rows: [
          { label: 'Weekly limit', reset: 'Resets in 1d 10h', left: 0, gated: false, resetsAt: new Date(Date.now() + 34 * 36e5).toISOString() },
          { label: '5h limit', reset: 'Locked by weekly', left: 100, gated: true }
        ]
      }
    ]
  },

  claudeAccounts: [
    {
      signIn: 'Claude AI',
      email: 'backoffice@techzen.vn',
      org: 'Techzen',
      plan: 'Claude Team',
      sessionUsed: 8,
      sessionReset: 'Resets at 9:59 AM', sessionAt: new Date(Date.now() + 166 * 60e3).toISOString(),
      weeklyAt: new Date(Date.now() + 2.86 * 864e5).toISOString(), fableAt: new Date(Date.now() + 2.86 * 864e5).toISOString(),
      weeklyUsed: 23,
      weeklyReset: 'Sat, Dec 19 · 5:59 PM',
      fableUsed: 0,
      fableReset: 'Sat, Dec 19 · 5:59 PM'
    },
    {
      signIn: 'Claude AI',
      email: 'personal@studio.vn',
      org: 'Personal',
      plan: 'Claude Pro',
      sessionUsed: 64,
      sessionReset: 'Resets at 11:30 AM', sessionAt: new Date(Date.now() + 166 * 60e3).toISOString(),
      weeklyAt: new Date(Date.now() + 3.5 * 864e5).toISOString(), fableAt: new Date(Date.now() + 3.5 * 864e5).toISOString(),
      weeklyUsed: 72,
      weeklyReset: 'Mon, Dec 21 · 9:00 AM',
      fableUsed: 15,
      fableReset: 'Mon, Dec 21 · 9:00 AM'
    }
  ]
};

// the Mac's IANA zone from /api/config; undefined (the phone's own zone) until then
export const macTz = { value: undefined };
// the daemon build this page was served by, from the SSE `build` event; a different one means reload
export const pageBuild = { value: null };

Object.assign(state, { ip: '', ms: null, thermal: 0, outName: 'Audio', macBri: null, prompts: [], media: null, tempC: null,
  agenda: [{ title: 'Sprint Sync', time: '10:00', accent: true }, { title: 'Techzen Review', time: '14:30' }] });

export function ipShort() { return state.ip ? '.' + state.ip.split('.').slice(-2).join('.') : '–'; }
export function outShort() {
  const n = state.outName || 'Audio';
  if (/airpods/i.test(n)) return 'AirPods';
  if (/speaker/i.test(n)) return 'Speakers';
  // device names come from CoreAudio and land in innerHTML
  return n.split(' ')[0].replace(/[<>&"']/g, '');
}
