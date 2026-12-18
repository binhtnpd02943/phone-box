// Adds (or with --uninstall removes) the PhoneBox hooks in ~/.claude/settings.json, keeping a backup.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { APPROVAL_TIMEOUT_MS, DECK_CONFIG_FILE, DEFAULT_PORT } from '../constants.ts';

const MARK = '/api/hooks/claude/';
const CONTINUED_EVENTS = ['PostToolUse', 'Stop', 'UserPromptSubmit'];
// the daemon waits for a tap; give curl and Claude Code a margin past that
const PERMISSION_TIMEOUT_S = APPROVAL_TIMEOUT_MS / 1000 + 15;

type HookEntry = { type: string; command: string; timeout?: number };
type Group = { matcher?: string; hooks?: HookEntry[] };
type Settings = { hooks?: Record<string, Group[]>; [k: string]: unknown };

// --noproxy: the request carries commands and paths, it must never go through a proxy.
// "|| exit 0": with the daemon stopped, curl fails and Claude Code just asks in the terminal.
const curl = (port: number, endpoint: string, maxTime: number) =>
  `curl -s --noproxy 127.0.0.1 --max-time ${maxTime} -X POST http://127.0.0.1:${port}${MARK}${endpoint} -H "Content-Type: application/json" --data-binary @- || exit 0`;

const isOurs = (h: HookEntry) => typeof h?.command === 'string' && h.command.includes(MARK);

/** Returns new settings with our hooks removed, then (when install) added again. Never mutates the input. */
export function applyHooks(settings: Settings, port: number, install: boolean): Settings {
  if (settings.hooks !== undefined && (typeof settings.hooks !== 'object' || Array.isArray(settings.hooks)))
    throw new Error('"hooks" in settings.json is not an object; fix it by hand first');
  const hooks: Record<string, Group[]> = {};
  for (const [event, groups] of Object.entries(settings.hooks ?? {})) {
    if (!Array.isArray(groups)) { hooks[event] = groups; continue; }
    const kept = groups
      .map(g => ({ ...g, hooks: (g.hooks ?? []).filter(h => !isOurs(h)) }))
      .filter(g => g.hooks.length);
    if (kept.length) hooks[event] = kept;
  }
  if (install) {
    const add = (event: string, entry: HookEntry) =>
      (hooks[event] = [...(hooks[event] ?? []), { matcher: '*', hooks: [entry] }]);
    add('PermissionRequest', { type: 'command', command: curl(port, 'permission', PERMISSION_TIMEOUT_S - 5), timeout: PERMISSION_TIMEOUT_S });
    for (const ev of CONTINUED_EVENTS) add(ev, { type: 'command', command: curl(port, 'continued', 3), timeout: 10 });
  }
  const { hooks: _old, ...rest } = settings;
  return Object.keys(hooks).length ? { ...rest, hooks } : rest;
}

if (import.meta.main) {
  const install = !process.argv.includes('--uninstall');
  const file = path.join(os.homedir(), '.claude', 'settings.json');
  const port = JSON.parse(fs.readFileSync(path.resolve(DECK_CONFIG_FILE), 'utf8')).port ?? DEFAULT_PORT;
  const current: Settings = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  const next = applyHooks(current, port, install);
  if (fs.existsSync(file)) fs.copyFileSync(file, file + '.phonebox.bak');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(next, null, 2) + '\n');
  console.log(`${install ? 'Installed' : 'Removed'} PhoneBox hooks in ${file} (backup: settings.json.phonebox.bak)`);
  if (install) console.log('Restart running Claude Code sessions (or review them in /hooks) to pick up the change.');
}
