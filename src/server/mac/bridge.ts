// The Mac side of the deck: runs macOS tools (lsappinfo, osascript, the Swift helper) and reports what they say.
import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {
  DEFAULT_KILL_PORT, HELPER_BIN, HELPER_SRC, ICON_PX, ICON_TIMEOUT_MS, LATENCY_TIMEOUT_MS, RUN_TIMEOUT_MS,
  SCREENCAPTURE_TIMEOUT_MS, SHORTCUT_TIMEOUT_MS, SWIFTC_TIMEOUT_MS,
} from '../constants.ts';
import { MEDIA_CMD, PLAYERS, clampPct, parseLsappinfo, parseMedia, parsePids, parseVolumeSettings, type Media, type MediaCmd } from './parse.ts';

export type ExecResult = { ok: boolean; stdout: string; stderr: string };
export type Runner = (cmd: string, args: string[], timeoutMs?: number) => Promise<ExecResult>;

export const run: Runner = (cmd, args, timeoutMs = RUN_TIMEOUT_MS) =>
  new Promise(resolve => {
    execFile(cmd, args, { timeout: timeoutMs }, (err, stdout, stderr) =>
      resolve({ ok: !err, stdout: String(stdout), stderr: String(stderr || err?.message || '') }));
  });

export interface AppConfig { id: string; name: string; bundleId: string }
export interface ActionConfig {
  id: string; name: string;
  kind: 'lock' | 'shell' | 'sound-settings' | 'kill-port' | 'shortcut' | 'screenshot' | 'mic' | 'open';
  command?: string; cwd?: string; port?: number; shortcut?: string; target?: string;
}

export interface MacState {
  running: string[]; front: string | null;
  vol: number; micMuted: boolean;
  bri: number | null; thermal: number; out: string;
  cpu: number; ip: string; ms: number | null;
  media: Media | null; tempC: number | null;
}

export class MacBridge {
  private lastMic = 80;
  private cpuPrev = os.cpus();

  private runner: Runner;

  // No parameter properties: Node's type stripping only supports erasable syntax.
  constructor(runner: Runner = run) {
    this.runner = runner;
  }

  async ensureHelper() {
    // rebuilt when the Swift source is newer than the binary (a new helper command was added)
    if (existsSync(HELPER_BIN) && statSync(HELPER_BIN).mtimeMs >= statSync(HELPER_SRC).mtimeMs) return true;
    mkdirSync(path.dirname(HELPER_BIN), { recursive: true }); // bin/ is git-ignored, so a fresh clone lacks it
    const r = await this.runner('/usr/bin/swiftc', ['-O', HELPER_SRC, '-o', HELPER_BIN], SWIFTC_TIMEOUT_MS);
    if (!r.ok) console.error('[mac-helper] compile failed:', r.stderr);
    return r.ok;
  }

  async apps() {
    const [list, front] = await Promise.all([
      this.runner('/usr/bin/lsappinfo', ['list']),
      this.runner('/usr/bin/lsappinfo', ['front']),
    ]);
    return parseLsappinfo(list.stdout, front.stdout);
  }

  async volume() {
    const r = await this.runner('/usr/bin/osascript', ['-e', 'get volume settings']);
    return parseVolumeSettings(r.stdout);
  }

  async helperStatus(): Promise<{ bri: number | null; thermal: number; out: string }> {
    const r = await this.runner(HELPER_BIN, ['status']);
    try {
      const j = JSON.parse(r.stdout);
      return { bri: typeof j.bri === 'number' ? Math.round(j.bri * 100) : null, thermal: j.thermal ?? 0, out: j.out ?? 'Audio' };
    } catch {
      return { bri: null, thermal: 0, out: 'Audio' };
    }
  }

  cpu() {
    const now = os.cpus();
    let idle = 0, total = 0;
    now.forEach((c, i) => {
      const p = this.cpuPrev[i]?.times ?? c.times;
      const d = (k: keyof typeof c.times) => c.times[k] - p[k];
      const t = d('user') + d('nice') + d('sys') + d('idle') + d('irq');
      idle += d('idle'); total += t;
    });
    this.cpuPrev = now;
    return total > 0 ? Math.round((1 - idle / total) * 100) : 0;
  }

  lanIp() {
    for (const addrs of Object.values(os.networkInterfaces()))
      for (const a of addrs ?? []) if (a.family === 'IPv4' && !a.internal) return a.address;
    return '';
  }

  /** TCP connect time to a public anycast host; null when offline. */
  latency(host = '1.1.1.1', port = 443, timeoutMs = LATENCY_TIMEOUT_MS): Promise<number | null> {
    return new Promise(resolve => {
      const t0 = performance.now();
      const s = net.connect({ host, port, timeout: timeoutMs }, () => { s.destroy(); resolve(Math.round(performance.now() - t0)); });
      s.on('timeout', () => { s.destroy(); resolve(null); });
      s.on('error', () => resolve(null));
    });
  }

  /** Asks only a player that is already running: `tell application` would launch it. */
  async media(runningBundleIds: string[]): Promise<Media | null> {
    const id = Object.keys(PLAYERS).find(b => runningBundleIds.includes(b));
    if (!id) return null;
    const p = PLAYERS[id];
    const script = `tell application "${p.name}"
  if player state is stopped then return "${p.name}" & tab & "stopped"
  set t to current track
  return "${p.name}" & tab & (player state as text) & tab & (name of t) & tab & (artist of t) & tab & (album of t) & tab & (round (get player position)) & tab & (round ((duration of t) / ${p.durDivisor})) & tab & ${p.art}
end tell`;
    const r = await this.runner('/usr/bin/osascript', ['-e', script]);
    return r.ok ? parseMedia(r.stdout) : null;
  }

  async mediaControl(player: string, cmd: MediaCmd) {
    if (!Object.values(PLAYERS).some(p => p.name === player)) return false;
    const verb = { [MEDIA_CMD.TOGGLE]: 'playpause', [MEDIA_CMD.NEXT]: 'next track', [MEDIA_CMD.PREV]: 'previous track' }[cmd];
    return (await this.runner('/usr/bin/osascript', ['-e', `tell application "${player}" to ${verb}`])).ok;
  }

  /** Writes the app's own icon as a square PNG; false when the app is not installed. */
  async appIcon(bundleId: string, outFile: string): Promise<boolean> {
    if (!(await this.ensureHelper())) return false;
    return (await this.runner(HELPER_BIN, ['icon', bundleId, String(ICON_PX), outFile], ICON_TIMEOUT_MS)).ok;
  }

  async launch(app: AppConfig) {
    const r = await this.runner('/usr/bin/open', ['-b', app.bundleId]);
    return { ok: r.ok, message: r.ok ? `${app.name} · Frontmost` : `${app.name} chưa được cài trên Mac` };
  }

  async setVolume(pct: number) {
    await this.runner('/usr/bin/osascript', ['-e', `set volume output volume ${clampPct(pct)}`]);
  }

  async setBrightness(pct: number) {
    const r = await this.runner(HELPER_BIN, ['bri', String(clampPct(pct, 5) / 100)]);
    return r.ok;
  }

  /** Mute sets input volume to 0; unmute restores the last non-zero level. */
  async toggleMic() {
    const { input } = await this.volume();
    const muting = input > 0;
    if (muting) this.lastMic = input;
    await this.runner('/usr/bin/osascript', ['-e', `set volume input volume ${muting ? 0 : this.lastMic}`]);
    return muting;
  }

  async killPort(port: number) {
    const r = await this.runner('/usr/sbin/lsof', ['-nP', '-ti', `tcp:${port}`, '-sTCP:LISTEN']);
    const pids = parsePids(r.stdout);
    for (const pid of pids) {
      try { process.kill(pid, 'SIGTERM'); } catch { /* exited meanwhile or not ours */ }
    }
    return pids;
  }

  async action(a: ActionConfig, notify: (ok: boolean, msg: string) => void): Promise<{ ok: boolean; message: string; micMuted?: boolean }> {
    switch (a.kind) {
      case 'lock': {
        const r = await this.runner('/usr/bin/pmset', ['displaysleepnow']);
        return { ok: r.ok, message: 'Mac locked · display asleep' };
      }
      case 'mic': {
        const micMuted = await this.toggleMic();
        return { ok: true, message: micMuted ? 'Microphone Muted' : 'Microphone Live', micMuted };
      }
      case 'kill-port': {
        const pids = await this.killPort(a.port ?? DEFAULT_KILL_PORT);
        return { ok: true, message: pids.length ? `Freed :${a.port} (PID ${pids.join(', ')})` : `Nothing listening on :${a.port}` };
      }
      case 'screenshot':
        // Interactive: the user drags a region on the Mac, so don't wait for it.
        this.runner('/usr/sbin/screencapture', ['-ic'], SCREENCAPTURE_TIMEOUT_MS);
        return { ok: true, message: 'Drag a region on your Mac' };
      case 'sound-settings': {
        // shortcut: opens Sound settings instead of cycling devices; upgrade with a CoreAudio setter in mac-helper.
        const r = await this.runner('/usr/bin/open', ['x-apple.systempreferences:com.apple.Sound-Settings.extension']);
        return { ok: r.ok, message: 'Opened Sound output on Mac' };
      }
      case 'open': {
        const r = await this.runner('/usr/bin/open', [a.target ?? '']);
        return { ok: r.ok, message: r.ok ? `Opened ${a.name}` : `Could not open ${a.target}` };
      }
      case 'shortcut': {
        const r = await this.runner('/usr/bin/shortcuts', ['run', a.shortcut ?? a.name], SHORTCUT_TIMEOUT_MS);
        return { ok: r.ok, message: r.ok ? `Ran Shortcut “${a.shortcut}”` : `Create Shortcut “${a.shortcut}” in the Shortcuts app` };
      }
      case 'shell': {
        const cwd = (a.cwd ?? '~').replace(/^~/, os.homedir());
        const child = spawn('/bin/zsh', ['-lc', a.command ?? ''], { cwd, stdio: 'ignore' });
        child.on('error', e => notify(false, `${a.name}: ${e.message}`));
        child.on('exit', code => notify(code === 0, code === 0 ? `${a.name} passed` : `${a.name} failed (exit ${code})`));
        return { ok: true, message: `Started ${a.command}` };
      }
    }
  }
}
