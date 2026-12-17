import { execFile, spawn } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const ICON_PX = 192;
const ICON_TIMEOUT_MS = 15_000;
// NSWorkspace knows every icon format (icns and asset catalogs), which sips alone does not
const ICON_JXA = `function run(a) {
  ObjC.import('AppKit');
  const ws = $.NSWorkspace.sharedWorkspace;
  const url = ws.URLForApplicationWithBundleIdentifier(a[0]);
  if (!url || url.isNil()) return 'missing';
  const img = ws.iconForFile(url.path);
  img.size = $.NSMakeSize(1024, 1024);
  const png = $.NSBitmapImageRep.imageRepWithData(img.TIFFRepresentation).representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $());
  return png.writeToFileAtomically(a[1], true) ? 'ok' : 'write failed';
}`;

export type ExecResult = { ok: boolean; stdout: string; stderr: string };
export type Runner = (cmd: string, args: string[], timeoutMs?: number) => Promise<ExecResult>;

export const run: Runner = (cmd, args, timeoutMs = 5000) =>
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

// ---------- parsers (pure, tested) ----------

/** `lsappinfo list` + `lsappinfo front` -> running bundle ids and the frontmost one. */
export function parseLsappinfo(list: string, front: string) {
  const running: string[] = [];
  let frontId: string | null = null;
  const frontAsn = front.match(/ASN:[0-9a-fx-]+/i)?.[0];
  for (const block of list.split(/\n\s*\d+\) /)) {
    const id = block.match(/bundleID="([^"]+)"/)?.[1];
    if (!id) continue;
    running.push(id);
    if (frontAsn && block.includes(frontAsn + ':')) frontId = id;
  }
  return { running, frontId };
}

/** `get volume settings` -> "output volume:72, input volume:100, alert volume:100, output muted:false" */
export function parseVolumeSettings(s: string) {
  const num = (k: string) => Number(s.match(new RegExp(k + ':(\\d+)'))?.[1] ?? NaN);
  return { output: num('output volume'), input: num('input volume'), muted: /output muted:true/.test(s) };
}

export const parsePids = (s: string) =>
  [...new Set(s.split(/\s+/).filter(x => /^\d+$/.test(x)).map(Number))];

export interface Media {
  player: string; playing: boolean; title: string; artist: string; album: string; pos: number; dur: number; art: string | null;
}

/** "Spotify<TAB>playing<TAB>title<TAB>artist<TAB>album<TAB>pos<TAB>dur<TAB>artUrl" -> Media, null when idle. */
export function parseMedia(line: string): Media | null {
  const [player, st, title, artist, album, pos, dur, art] = line.trim().split('\t');
  if (!title || (st !== 'playing' && st !== 'paused')) return null;
  return { player, playing: st === 'playing', title, artist: artist ?? '', album: album ?? '', pos: Number(pos) || 0, dur: Number(dur) || 0, art: art || null };
}

const PLAYERS: Record<string, { name: string; durDivisor: number; art: string }> = {
  'com.spotify.client': { name: 'Spotify', durDivisor: 1000, art: 'artwork url of t' },
  'com.apple.Music': { name: 'Music', durDivisor: 1, art: '""' },
};

export const clampPct = (v: unknown, min = 0, max = 100) =>
  Math.round(Math.min(max, Math.max(min, Number(v))));

// ---------- bridge ----------

export interface MacState {
  running: string[]; front: string | null;
  vol: number; micMuted: boolean;
  bri: number | null; thermal: number; out: string;
  cpu: number; ip: string; ms: number | null;
  media: Media | null; tempC: number | null;
}

const HELPER = path.resolve('bin/mac-helper');
const HELPER_SRC = path.resolve('src/server/mac-helper.swift');

export class MacBridge {
  private lastMic = 80;
  private cpuPrev = os.cpus();

  private runner: Runner;

  // No parameter properties: Node's type stripping only supports erasable syntax.
  constructor(runner: Runner = run) {
    this.runner = runner;
  }

  async ensureHelper() {
    if (existsSync(HELPER)) return true;
    const r = await this.runner('/usr/bin/swiftc', ['-O', HELPER_SRC, '-o', HELPER], 120_000);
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
    const r = await this.runner(HELPER, ['status']);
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
  latency(host = '1.1.1.1', port = 443, timeoutMs = 2000): Promise<number | null> {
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

  async mediaControl(player: string, cmd: 'toggle' | 'next' | 'prev') {
    if (!Object.values(PLAYERS).some(p => p.name === player)) return false;
    const verb = { toggle: 'playpause', next: 'next track', prev: 'previous track' }[cmd];
    return (await this.runner('/usr/bin/osascript', ['-e', `tell application "${player}" to ${verb}`])).ok;
  }

  /** Writes the app's Dock icon as a square PNG; false when the app is not installed. */
  async appIcon(bundleId: string, outFile: string): Promise<boolean> {
    const full = outFile + '.full.png';
    const r = await this.runner('/usr/bin/osascript', ['-l', 'JavaScript', '-e', ICON_JXA, bundleId, full], ICON_TIMEOUT_MS);
    if (!r.ok || r.stdout.trim() !== 'ok') return false;
    // the macOS icon grid draws the shape in the middle 824 of 1024 px; crop to it so it fills a deck key like the others
    const c = await this.runner('/usr/bin/sips', ['-c', '824', '824', full, '--resampleWidth', String(ICON_PX), '--out', outFile], ICON_TIMEOUT_MS);
    rmSync(full, { force: true });
    return c.ok;
  }

  async launch(app: AppConfig) {
    const r = await this.runner('/usr/bin/open', ['-b', app.bundleId]);
    return { ok: r.ok, message: r.ok ? `${app.name} · Frontmost` : `${app.name} chưa được cài trên Mac` };
  }

  async setVolume(pct: number) {
    await this.runner('/usr/bin/osascript', ['-e', `set volume output volume ${clampPct(pct)}`]);
  }

  async setBrightness(pct: number) {
    const r = await this.runner(HELPER, ['bri', String(clampPct(pct, 5) / 100)]);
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
        const pids = await this.killPort(a.port ?? 3000);
        return { ok: true, message: pids.length ? `Freed :${a.port} (PID ${pids.join(', ')})` : `Nothing listening on :${a.port}` };
      }
      case 'screenshot':
        // Interactive: the user drags a region on the Mac, so don't wait for it.
        this.runner('/usr/sbin/screencapture', ['-ic'], 120_000);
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
        const r = await this.runner('/usr/bin/shortcuts', ['run', a.shortcut ?? a.name], 60_000);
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
