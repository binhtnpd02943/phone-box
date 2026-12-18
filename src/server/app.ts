// The cockpit HTTP server: SSE state, polling, phone commands, battery reports and Claude Code hooks.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {
  ANTIGRAVITY_POLL_MS, APPROVAL_TIMEOUT_MS, BATTERY_FILE, CLAUDE_POLL_MS, DEFAULT_POLL_MS, ICON_DIR, LOOPBACK,
  MAX_BODY, MAX_HOOK_BODY, PUBLIC_DIR, SSE_PING_MS, SSE_RETRY_MS, WEATHER_POLL_MS, WEATHER_TIMEOUT_MS, WEATHER_URL,
} from './constants.ts';
import { ApprovalQueue, hookOutput } from './approvals/queue.ts';
import { DECISION } from './approvals/types.ts';
import { AntigravityReader } from './quota/antigravity.ts';
import { ClaudeReader } from './quota/claude.ts';
import { MacBridge, type MacState } from './mac/bridge.ts';
import { COMMAND, parseBattery, parseCmd, type Battery, type Cmd } from './commands.ts';
import { tokenMatches, type DeckConfig } from './config.ts';
import { createStaticServer } from './static.ts';

// changes on every daemon start; a phone that sees a new one reloads, so page edits reach it without touching the phone
const BUILD = Date.now().toString(36);

export function createCockpit(opts: {
  cfg: DeckConfig; token: string; mac?: MacBridge; publicDir?: string; iconDir?: string; pollMs?: number;
  claude?: ClaudeReader; antigravity?: AntigravityReader;
}) {
  const { cfg, token } = opts;
  const mac = opts.mac ?? new MacBridge();
  const serveStatic = createStaticServer(opts.publicDir ?? PUBLIC_DIR);
  const iconDir = path.resolve(opts.iconDir ?? ICON_DIR);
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
  const batteryFile = path.resolve(BATTERY_FILE);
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

  // polling runs only while a phone is listening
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
    const r = await fetch(`${WEATHER_URL}?latitude=${lat}&longitude=${lon}&current=temperature_2m`, { signal: AbortSignal.timeout(WEATHER_TIMEOUT_MS) });
    const t = (await r.json())?.current?.temperature_2m;
    if (typeof t === 'number') patch({ tempC: Math.round(t) });
  }
  async function pollNet() {
    patch({ ip: mac.lanIp(), ms: await mac.latency() });
  }
  const safe = (fn: () => Promise<void>) => () => { if (clients.size) fn().catch(e => console.error('[poll]', e.message)); };
  const base = opts.pollMs ?? DEFAULT_POLL_MS;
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

  async function runCmd(cmd: Cmd): Promise<{ ok: boolean; message: string }> {
    switch (cmd.type) {
      case COMMAND.APP: {
        const r = await mac.launch(cfg.apps.find(a => a.id === cmd.id)!);
        pollApps().catch(() => {});
        return r;
      }
      case COMMAND.ACTION: {
        const r = await mac.action(cfg.actions.find(a => a.id === cmd.id)!, toast);
        if (r.micMuted !== undefined) patch({ micMuted: r.micMuted });
        return r;
      }
      case COMMAND.VOLUME:
        await mac.setVolume(cmd.value);
        patch({ vol: cmd.value });
        return { ok: true, message: `Volume ${cmd.value}%` };
      case COMMAND.PROMPT: {
        const ok = approvals.resolve(cmd.id, cmd.answer);
        const done = { [DECISION.ALLOW]: 'Approved · Claude Code continues', [DECISION.DENY]: 'Denied', [DECISION.MAC]: 'Answer it on the Mac' }[cmd.answer.decision];
        return { ok, message: ok ? done : 'Already answered' };
      }
      case COMMAND.VP:
        console.log(`[vp] ${cmd.value}`);
        return { ok: true, message: '' };
      case COMMAND.MEDIA: {
        const ok = !!state.media && await mac.mediaControl(state.media.player, cmd.cmd);
        await pollMedia();
        return { ok, message: ok ? '' : 'Nothing is playing on the Mac' };
      }
      case COMMAND.BRIGHTNESS: {
        const ok = await mac.setBrightness(cmd.value);
        if (ok) patch({ bri: Math.max(5, cmd.value) });
        return { ok, message: ok ? `Brightness ${cmd.value}%` : 'Brightness works on the built-in display only' };
      }
    }
  }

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
        res.write(`retry: ${SSE_RETRY_MS}\n\n`);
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

  const ping = setInterval(() => clients.forEach(c => c.write(': ping\n\n')), SSE_PING_MS);

  function close() {
    [...timers, ping].forEach(clearInterval);
    clients.forEach(c => c.end());
    return new Promise<void>(r => server.close(() => r()));
  }

  return { server, close };
}
