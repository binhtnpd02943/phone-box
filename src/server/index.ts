import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { ApprovalQueue, hookOutput, type Answer } from './approvals.ts';
import { AntigravityReader, ClaudeReader } from './quota.ts';
import { MacBridge, clampPct, type ActionConfig, type AppConfig, type MacState } from './mac.ts';

export interface DeckConfig {
  port: number;
  apps: Array<AppConfig & { glow: string; tile?: string[]; icon?: string }>;
  actions: Array<ActionConfig & { glow: string; icon?: string }>;
  agenda?: Array<{ title: string; time: string; accent?: boolean }>;
  weather?: { lat: number; lon: number };
}

type Cmd =
  | { type: 'app'; id: string }
  | { type: 'action'; id: string }
  | { type: 'volume'; value: number }
  | { type: 'brightness'; value: number }
  | { type: 'prompt'; id: string; answer: Answer }
  | { type: 'media'; cmd: 'toggle' | 'next' | 'prev' }
  | { type: 'vp'; value: string };

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml',
};
const MAX_BODY = 8192;
// hook input carries the whole tool_input (a Write can hold a large file)
const MAX_HOOK_BODY = 8 * 1024 * 1024;
const APPROVAL_TIMEOUT_MS = 120_000;
// changes on every daemon start; a phone that sees a new one reloads, so page edits reach it without touching the phone
const BUILD = Date.now().toString(36);
// the usage endpoint is the one behind Claude Code's /usage: poll it gently
const CLAUDE_POLL_MS = 3 * 60_000;
const ANTIGRAVITY_POLL_MS = 60_000;
const WEATHER_POLL_MS = 15 * 60_000;
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

export function loadToken(file = path.resolve('data/token')): string {
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  const token = crypto.randomBytes(16).toString('hex');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, token, { mode: 0o600 });
  return token;
}

export function tokenMatches(expected: string, given: string | null | undefined): boolean {
  if (!given) return false;
  const a = Buffer.from(expected), b = Buffer.from(given);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Validates an untrusted command body against the deck config. */
/** A small object of string → string (question → answer), or null if it is anything else. */
function stringMap(v: unknown): Record<string, string> | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const entries = Object.entries(v);
  if (entries.length > 8 || entries.some(([k, x]) => typeof x !== 'string' || k.length > 400 || x.length > 600)) return null;
  return Object.fromEntries(entries) as Record<string, string>;
}

export interface Battery { level: number; state: 'unplugged' | 'charging' | 'full' }
const BATTERY_STATES = ['unplugged', 'charging', 'full'];

/** An iOS Shortcuts report (`?level=78&state=charging`), level 0–100. A Vietnamese-locale phone may write "64,5". */
export function parseBattery(q: URLSearchParams): Battery | null {
  const raw = Number((q.get('level') ?? '').replace(',', '.')), state = q.get('state') ?? '';
  if (q.get('level') === '' || !Number.isFinite(raw) || !BATTERY_STATES.includes(state)) return null;
  const level = Math.round(raw);
  return level >= 0 && level <= 100 ? { level, state: state as Battery['state'] } : null;
}

export function parseCmd(raw: unknown, cfg: DeckConfig): Cmd | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Record<string, unknown>;
  if (c.type === 'app' && cfg.apps.some(a => a.id === c.id)) return { type: 'app', id: c.id as string };
  if (c.type === 'action' && cfg.actions.some(a => a.id === c.id)) return { type: 'action', id: c.id as string };
  if ((c.type === 'volume' || c.type === 'brightness') && Number.isFinite(c.value))
    return { type: c.type, value: clampPct(c.value) };
  if (c.type === 'prompt' && typeof c.id === 'string' && (c.decision === 'allow' || c.decision === 'deny' || c.decision === 'mac')) {
    const answers = c.answers === undefined ? undefined : stringMap(c.answers);
    if (answers === null) return null;
    return { type: 'prompt', id: c.id, answer: { decision: c.decision, ...(c.always === true ? { always: true } : {}), ...(answers ? { answers } : {}) } };
  }
  if (c.type === 'media' && (c.cmd === 'toggle' || c.cmd === 'next' || c.cmd === 'prev')) return { type: 'media', cmd: c.cmd };
  if (c.type === 'vp' && typeof c.value === 'string') return { type: 'vp', value: c.value.replace(/[^\w@.,:\- x]/g, '').slice(0, 200) };
  return null;
}

export function createCockpit(opts: {
  cfg: DeckConfig; token: string; mac?: MacBridge; publicDir?: string; iconDir?: string; pollMs?: number;
  claude?: ClaudeReader; antigravity?: AntigravityReader;
}) {
  const { cfg, token } = opts;
  const mac = opts.mac ?? new MacBridge();
  const publicDir = path.resolve(opts.publicDir ?? 'public');
  const iconDir = path.resolve(opts.iconDir ?? 'data/icons');
  const iconJobs = new Map<string, Promise<boolean>>();
  const clients = new Set<http.ServerResponse>();
  const appByBundle = new Map(cfg.apps.map(a => [a.bundleId, a.id]));

  let state: MacState = {
    running: [], front: null, vol: 0, micMuted: false,
    bri: null, thermal: 0, out: 'Audio', cpu: 0, ip: mac.lanIp(), ms: null, media: null, tempC: null,
  };
  let runningIds: string[] = [];

  const send = (res: http.ServerResponse, event: string, data: unknown) =>
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  const broadcast = (event: string, data: unknown) => clients.forEach(c => send(c, event, data));
  // the iPhone's last Shortcuts report, replayed to each new page; `at` lets the page tell a replay from a new report
  // kept on disk so a daemon restart (every deploy) does not blank the deck until the next plug or unplug
  const batteryFile = path.resolve('data/battery.json');
  let battery: (Battery & { at: number }) | null = null;
  try {
    const saved = JSON.parse(fs.readFileSync(batteryFile, 'utf8'));
    const b = parseBattery(new URLSearchParams({ level: String(saved.level), state: String(saved.state) }));
    if (b && Number.isFinite(saved.at)) battery = { ...b, at: saved.at };
  } catch { /* no report yet */ }

  function patch(next: Partial<MacState>) {
    const changed = Object.fromEntries(
      Object.entries(next).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(state[k as keyof MacState])));
    if (!Object.keys(changed).length) return;
    state = { ...state, ...changed };
    broadcast('state', changed);
  }

  const toast = (ok: boolean, message: string) => broadcast('toast', { ok, message });
  const approvals = new ApprovalQueue(cards => broadcast('prompts', cards));
  const claude = opts.claude ?? new ClaudeReader();
  const antigravity = opts.antigravity ?? new AntigravityReader();
  const quota = () => ({ claude: claude.last, antigravity: antigravity.last });
  let quotaSent = '';
  function sendQuota() {
    const q = JSON.stringify(quota());
    if (q !== quotaSent) { quotaSent = q; broadcast('quota', quota()); }
  }
  const pollClaude = () => claude.refresh().then(sendQuota);
  const pollAntigravity = () => antigravity.refresh().then(sendQuota);

  // ---------- polling (only while a phone is listening) ----------
  async function pollApps() {
    const { running, frontId } = await mac.apps();
    runningIds = running;
    patch({
      running: running.map(b => appByBundle.get(b)).filter((x): x is string => !!x),
      front: (frontId && appByBundle.get(frontId)) || null,
    });
  }
  async function pollSystem() {
    const [v, h] = await Promise.all([mac.volume(), mac.helperStatus()]);
    patch({ vol: v.output, micMuted: v.input === 0, bri: h.bri, thermal: h.thermal, out: h.out, cpu: mac.cpu() });
  }
  async function pollMedia() {
    patch({ media: await mac.media(runningIds) });
  }
  async function pollWeather() {
    if (!cfg.weather) return;
    const { lat, lon } = cfg.weather;
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m`, { signal: AbortSignal.timeout(10_000) });
    const t = (await r.json())?.current?.temperature_2m;
    if (typeof t === 'number') patch({ tempC: Math.round(t) });
  }
  async function pollNet() {
    patch({ ip: mac.lanIp(), ms: await mac.latency() });
  }
  const safe = (fn: () => Promise<void>) => () => { if (clients.size) fn().catch(e => console.error('[poll]', e.message)); };
  const base = opts.pollMs ?? 1000;
  const timers = [
    setInterval(safe(pollApps), base),
    setInterval(safe(pollSystem), base * 2),
    setInterval(safe(pollNet), base * 5),
    setInterval(safe(pollMedia), base * 2),
    setInterval(safe(pollWeather), WEATHER_POLL_MS),
    setInterval(safe(pollClaude), CLAUDE_POLL_MS),
    setInterval(safe(pollAntigravity), ANTIGRAVITY_POLL_MS),
  ];
  const refreshAll = () => Promise.allSettled([pollApps().then(pollMedia), pollSystem(), pollNet(), pollWeather()]);

  // ---------- commands ----------
  async function runCmd(cmd: Cmd): Promise<{ ok: boolean; message: string }> {
    switch (cmd.type) {
      case 'app': {
        const r = await mac.launch(cfg.apps.find(a => a.id === cmd.id)!);
        pollApps().catch(() => {});
        return r;
      }
      case 'action': {
        const r = await mac.action(cfg.actions.find(a => a.id === cmd.id)!, toast);
        if (r.micMuted !== undefined) patch({ micMuted: r.micMuted });
        return r;
      }
      case 'volume':
        await mac.setVolume(cmd.value);
        patch({ vol: cmd.value });
        return { ok: true, message: `Volume ${cmd.value}%` };
      case 'prompt': {
        const ok = approvals.resolve(cmd.id, cmd.answer);
        const done = { allow: 'Approved · Claude Code continues', deny: 'Denied', mac: 'Answer it on the Mac' }[cmd.answer.decision];
        return { ok, message: ok ? done : 'Already answered' };
      }
      case 'vp':
        console.log(`[vp] ${cmd.value}`);
        return { ok: true, message: '' };
      case 'media': {
        const ok = !!state.media && await mac.mediaControl(state.media.player, cmd.cmd);
        await pollMedia();
        return { ok, message: ok ? '' : 'Nothing is playing on the Mac' };
      }
      case 'brightness': {
        const ok = await mac.setBrightness(cmd.value);
        if (ok) patch({ bri: Math.max(5, cmd.value) });
        return { ok, message: ok ? `Brightness ${cmd.value}%` : 'Brightness works on the built-in display only' };
      }
    }
  }

  // ---------- http ----------
  const json = (res: http.ServerResponse, code: number, body: unknown) => {
    res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  };

  function readBody(req: http.IncomingMessage, limit = MAX_BODY): Promise<unknown> {
    return new Promise((resolve, reject) => {
      let size = 0; const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => {
        size += c.length;
        if (size > limit) { reject(new Error('body too large')); req.destroy(); return; }
        chunks.push(c);
      });
      req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { resolve(null); } });
      req.on('error', reject);
    });
  }

  // the phone sits on slow, lossy Wi-Fi: every load revalidates (304 when unchanged) and text goes gzipped
  const gzipped = new Map<string, { mtime: number; body: Buffer }>();
  function serveStatic(pathname: string, req: http.IncomingMessage, res: http.ServerResponse) {
    const file = path.resolve(publicDir, '.' + (pathname === '/' ? '/index.html' : decodeURIComponent(pathname)));
    if (!file.startsWith(publicDir + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404).end('Not found');
      return;
    }
    const stat = fs.statSync(file), modified = stat.mtime.toUTCString();
    const headers: http.OutgoingHttpHeaders = { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache', 'Last-Modified': modified };
    if (req.headers['if-modified-since'] === modified) return res.writeHead(304, headers).end();
    if (!/\bgzip\b/.test(String(req.headers['accept-encoding'] ?? '')) || !/\.(html|js|css|json|svg)$/.test(file)) {
      res.writeHead(200, headers);
      return fs.createReadStream(file).pipe(res);
    }
    let z = gzipped.get(file);
    if (!z || z.mtime !== stat.mtimeMs) gzipped.set(file, z = { mtime: stat.mtimeMs, body: zlib.gzipSync(fs.readFileSync(file)) });
    res.writeHead(200, { ...headers, 'Content-Encoding': 'gzip', 'Content-Length': z.body.length, Vary: 'Accept-Encoding' }).end(z.body);
  }

  /** A configured app's real Mac icon, extracted once and cached. Not secret, so no token. */
  async function serveIcon(id: string, req: http.IncomingMessage, res: http.ServerResponse) {
    const app = cfg.apps.find(a => a.id === id);
    if (!app) return res.writeHead(404).end('Not found');
    const key = app.id;
    const file = path.join(iconDir, `${key}.png`);
    if (!fs.existsSync(file)) {
      fs.mkdirSync(iconDir, { recursive: true });
      if (!iconJobs.has(key)) iconJobs.set(key, mac.appIcon(app.bundleId, file).finally(() => iconJobs.delete(key)));
      if (!(await iconJobs.get(key)) || !fs.existsSync(file)) return res.writeHead(404).end('No icon');
    }
    // revalidated each load (304 when unchanged), so a re-extracted icon reaches the phone without a stale day-long cache
    const modified = fs.statSync(file).mtime.toUTCString();
    if (req.headers['if-modified-since'] === modified) return res.writeHead(304).end();
    res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-cache', 'Last-Modified': modified });
    fs.createReadStream(file).pipe(res);
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (process.env.PB_DEBUG) console.log(`[req] ${req.socket.remoteAddress} ${req.method} ${url.pathname}`);
    const icon = url.pathname.match(/^\/icons\/([\w-]+)\.png$/);
    if (icon) return serveIcon(icon[1], req, res);
    if (!url.pathname.startsWith('/api/')) return serveStatic(url.pathname, req, res);
    if (url.pathname.startsWith('/api/hooks/claude/')) return handleHook(url.pathname, req, res);

    const given = (req.headers['x-pb-token'] as string | undefined) ?? url.searchParams.get('t');
    if (!tokenMatches(token, given)) return json(res, 401, { ok: false, message: 'Not paired: open the link printed in the Mac terminal' });

    try {
      if (req.method === 'GET' && url.pathname === '/api/config') {
        return json(res, 200, {
          apps: cfg.apps.map(({ id, name, glow, tile, icon }) => ({ id, name, glow, tile, icon })),
          actions: cfg.actions.map(({ id, name, glow, icon, kind }) => ({ id, name, glow, icon, kind })),
          agenda: cfg.agenda ?? [],
          // the phone's own clock may be set to another zone; times on the deck follow the Mac
          tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
        });
      }
      if (req.method === 'GET' && url.pathname === '/api/events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
        res.write('retry: 1500\n\n');
        clients.add(res);
        const vp = (url.searchParams.get('vp') ?? '').replace(/[^\w@.,:\- x]/g, '').slice(0, 200);
        const who = `${req.socket.remoteAddress} ${/iPhone/.test(req.headers['user-agent'] ?? '') ? '(iPhone)' : ''}${vp ? ` [${vp}]` : ''}`;
        console.log(`[link] connected ${who}`);
        req.on('close', () => { clients.delete(res); console.log(`[link] disconnected ${who}`); });
        send(res, 'build', BUILD);
        send(res, 'state', state);
        send(res, 'prompts', approvals.list());
        send(res, 'quota', quota());
        if (battery) send(res, 'battery', battery);
        refreshAll();
        // first phone of the day: read quota now instead of waiting for the next tick
        if (Date.now() - (claude.last.updatedAt ?? 0) > CLAUDE_POLL_MS) pollClaude().catch(() => {});
        pollAntigravity().catch(() => {});
        return;
      }
      // GET so an iOS Shortcuts "Get Contents of URL" action can report with a plain link
      if (req.method === 'GET' && url.pathname === '/api/battery') {
        const b = parseBattery(url.searchParams);
        if (!b) return json(res, 400, { ok: false, message: 'Need level (0-100) and state (unplugged, charging or full)' });
        battery = { ...b, at: Date.now() };
        fs.writeFile(batteryFile, JSON.stringify(battery), e => e && console.error('[battery] could not save', e.message));
        console.log(`[battery] ${b.level}% ${b.state} from ${req.socket.remoteAddress}`);
        broadcast('battery', battery);
        return json(res, 200, { ok: true });
      }
      // the signed battery shortcuts (made on the Mac, they carry the token), for the setup page's "add" buttons
      const sc = url.pathname.match(/^\/api\/shortcut\/(charging|unplugged)$/);
      if (req.method === 'GET' && sc) {
        const file = path.resolve('data/shortcuts', `${sc[1]}.shortcut`);
        if (!fs.existsSync(file)) return json(res, 404, { ok: false, message: 'Shortcut not built yet' });
        const name = sc[1] === 'charging' ? 'PhoneBox sac' : 'PhoneBox rut sac';
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${name}.shortcut"`, 'Cache-Control': 'no-store' });
        console.log(`[battery] shortcut ${sc[1]} sent to ${req.socket.remoteAddress}`);
        return res.end(fs.readFileSync(file));
      }
      if (req.method === 'POST' && url.pathname === '/api/cmd') {
        const cmd = parseCmd(await readBody(req), cfg);
        if (!cmd) return json(res, 400, { ok: false, message: 'Invalid command' });
        return json(res, 200, await runCmd(cmd));
      }
      json(res, 404, { ok: false, message: 'Not found' });
    } catch (e) {
      console.error('[api]', url.pathname, e);
      json(res, 500, { ok: false, message: 'Mac could not do that' });
    }
  });

  /**
   * Claude Code hooks (installed by `npm run hook:install`). Loopback only: the token never leaves the phone.
   * Any failure answers with an empty body, which Claude Code treats as "no decision" and asks in the terminal.
   */
  async function handleHook(pathname: string, req: http.IncomingMessage, res: http.ServerResponse) {
    const noDecision = () => { if (!res.writableEnded) res.writeHead(200).end(); };
    if (!LOOPBACK.has(req.socket.remoteAddress ?? '') || req.method !== 'POST') return res.writeHead(403).end();
    try {
      const input = (await readBody(req, MAX_HOOK_BODY)) ?? {};
      if (pathname === '/api/hooks/claude/continued') {
        approvals.withdraw(input as object);
        return noDecision();
      }
      if (pathname !== '/api/hooks/claude/permission' || !clients.size) return noDecision();
      const gone = new AbortController();
      res.on('close', () => gone.abort());
      const reply = await approvals.request(input as object, APPROVAL_TIMEOUT_MS, gone.signal);
      console.log(`[approval] ${reply ? reply.answer.decision + (reply.answer.always ? ' always' : '') : 'no decision (terminal)'}`);
      if (!reply) return noDecision();
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(hookOutput(reply)));
    } catch (e) {
      console.error('[hook]', (e as Error).message);
      noDecision();
    }
  }

  // keep SSE connections alive through Wi-Fi power saving
  const ping = setInterval(() => clients.forEach(c => c.write(': ping\n\n')), 15_000);

  function close() {
    [...timers, ping].forEach(clearInterval);
    clients.forEach(c => c.end());
    return new Promise<void>(r => server.close(() => r()));
  }

  return { server, close };
}

if (import.meta.main) {
  const cfg: DeckConfig = JSON.parse(fs.readFileSync(path.resolve('config/deck.json'), 'utf8'));
  const token = loadToken();
  const mac = new MacBridge();
  await mac.ensureHelper();
  const port = Number(process.env.PORT) || cfg.port || 8788;
  const { server } = createCockpit({ cfg, token, mac });
  server.listen(port, '0.0.0.0', () => {
    console.log(`\n  PhoneBox Mac is running\n`);
    console.log(`  Open this on the iPhone (same Wi-Fi), then Share → Add to Home Screen:`);
    console.log(`  http://${mac.lanIp() || 'localhost'}:${port}/?t=${token}\n`);
    console.log(`  Desktop preview: http://localhost:${port}/?frame=1&t=${token}\n`);
  });
}
