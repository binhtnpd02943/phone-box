// Antigravity quota reader, ported from ersinkoc/phonebox (MIT): asks its local language server.
import https from 'node:https';
import { ANTIGRAVITY_REQUEST_TIMEOUT_MS } from '../constants.ts';
import { num, obj, str } from '../lib/guards.ts';
import { run, type Runner } from '../mac/bridge.ts';
import type { AgGroup, AgRow, AntigravityQuota } from './types.ts';

const flag = (cmd: string, name: string) => cmd.match(new RegExp(`--${name}[= ]("[^"]*"|'[^']*'|\\S+)`))?.[1]?.replace(/^["']|["']$/g, '') ?? null;

// shortcut: HTTPS server only; very old servers answered plain HTTP on --extension_server_port, add that if one shows up.
export interface AgProcess { pid: number; httpsPort: number | null; csrf: string | null }

/** `ps -ax -ww -o pid=,args=` -> Antigravity language servers and the flags that locate their RPC. */
export function parseAntigravityProcesses(ps: string): AgProcess[] {
  const out: AgProcess[] = [];
  for (const line of ps.split('\n')) {
    const m = line.match(/^\s*(\d+)\s+(.*)$/);
    if (!m || !/language[_-]server/i.test(m[2]) || !/antigravity/i.test(m[2])) continue;
    const cmd = m[2];
    const n = (v: string | null) => (v != null && /^\d+$/.test(v) ? Number(v) : null);
    out.push({
      pid: Number(m[1]), httpsPort: n(flag(cmd, 'https_server_port')), csrf: flag(cmd, 'csrf_token'),
    });
  }
  return out;
}

export function parseAntigravity(body: unknown): AgGroup[] {
  const root = obj(body);
  const resp = Object.keys(obj(root.response)).length ? obj(root.response) : root;
  const groups = Array.isArray(resp.groups) ? resp.groups.map(obj) : [];
  return groups.map(g => {
    const rows: AgRow[] = [];
    for (const b of (Array.isArray(g.buckets) ? g.buckets.map(obj) : [])) {
      const id = `${str(b.window) ?? ''} ${str(b.bucketId) ?? ''}`.toLowerCase();
      const label = /5h/.test(id) ? '5h limit' : /weekly/.test(id) ? 'Weekly limit' : str(b.displayName) ?? 'Limit';
      // a paused 5h bucket (weekly cap reached) is "locked", neither full nor empty
      if (b.disabled === true) { rows.push({ label, left: 100, resetsAt: null, gated: true }); continue; }
      const frac = num(obj(b.remaining).remainingFraction) ?? num(b.remainingFraction);
      if (frac == null || frac < 0 || frac > 1) continue; // unknown usage must not look healthy
      rows.push({ label, left: Math.round(frac * 100), resetsAt: str(b.resetTime), gated: false });
    }
    return { group: str(g.displayName) ?? str(g.name) ?? 'Models', rows };
  }).filter(g => g.rows.length);
}

function postLoopback(url: string, csrf: string): Promise<unknown> {
  return new Promise(resolve => {
    const req = https.request(url, {
      method: 'POST', timeout: ANTIGRAVITY_REQUEST_TIMEOUT_MS,
      // the language server uses a self-signed certificate; only ever sent to 127.0.0.1
      rejectUnauthorized: false,
      headers: { 'Content-Type': 'application/json', 'X-Codeium-Csrf-Token': csrf, 'Connect-Protocol-Version': '1' },
    }, res => {
      let data = '';
      res.on('data', c => (data += c));
      res.on('end', () => { try { resolve(res.statusCode === 200 ? JSON.parse(data) : null); } catch { resolve(null); } });
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
    req.end('{}');
  });
}

export class AntigravityReader {
  private runner: Runner;
  last: AntigravityQuota = { plan: 'Antigravity', groups: [], running: false, error: null, updatedAt: null };

  constructor(runner: Runner = run) {
    this.runner = runner;
  }

  /** Antigravity 2.4x passes the CSRF token in the environment instead of on the command line. */
  private async envCsrf(pid: number): Promise<string | null> {
    const r = await this.runner('/bin/ps', ['eww', '-o', 'command=', '-p', String(pid)]);
    return r.stdout.match(/ANTIGRAVITY_SERVER_CSRF_TOKEN=(\S+)/)?.[1] ?? null;
  }

  private async endpoints(procs: AgProcess[]): Promise<Array<{ port: number; csrf: string }>> {
    const eps: Array<{ port: number; csrf: string }> = [];
    for (const p of procs) {
      const csrf = p.csrf ?? await this.envCsrf(p.pid);
      if (!csrf) continue;
      if (p.httpsPort) eps.push({ port: p.httpsPort, csrf });
      if (p.httpsPort === 0) {
        // port chosen at start-up: try what the process listens on
        const l = await this.runner('/usr/sbin/lsof', ['-nP', '-a', '-p', String(p.pid), '-iTCP', '-sTCP:LISTEN', '-Fn']);
        for (const m of l.stdout.matchAll(/:(\d+)$/gm)) eps.push({ port: Number(m[1]), csrf });
      }
    }
    return eps.slice(0, 8);
  }

  async refresh(): Promise<AntigravityQuota> {
    const ps = await this.runner('/bin/ps', ['-ax', '-ww', '-o', 'pid=,args=']);
    const procs = parseAntigravityProcesses(ps.stdout);
    if (!procs.length) return (this.last = { ...this.last, running: false, error: null });
    const eps = await this.endpoints(procs);
    for (const ep of eps) {
      const base = `https://127.0.0.1:${ep.port}/exa.language_server_pb.LanguageServerService`;
      const groups = parseAntigravity(await postLoopback(`${base}/RetrieveUserQuotaSummary`, ep.csrf));
      if (!groups.length) continue;
      const status = obj(await postLoopback(`${base}/GetUserStatus`, ep.csrf));
      const user = Object.keys(obj(status.userStatus)).length ? obj(status.userStatus) : status;
      const plan = str(obj(obj(user.planStatus).planInfo).planName) ?? str(obj(user.userTier).name) ?? 'Antigravity';
      return (this.last = { plan, groups, running: true, error: null, updatedAt: Date.now() });
    }
    return (this.last = { ...this.last, running: true, error: 'Antigravity is running but did not report quota' });
  }
}
