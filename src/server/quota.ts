// AI quota readers, ported from ersinkoc/phonebox (MIT): Claude via the OAuth usage endpoint behind Claude Code's
// /usage, Antigravity via its local language server. Tokens are only read, never refreshed or logged.
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { run, type Runner } from './mac.ts';

export interface Limit { used: number; resetsAt: string | null }
export interface ClaudeQuota {
  email: string; org: string; plan: string;
  session: Limit | null; weekly: Limit | null; scoped: (Limit & { label: string }) | null;
  error: string | null; updatedAt: number | null;
}
export interface AgRow { label: string; left: number; resetsAt: string | null; gated: boolean }
export interface AgGroup { group: string; rows: AgRow[] }
export interface AntigravityQuota { plan: string; groups: AgGroup[]; running: boolean; error: string | null; updatedAt: number | null }

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : {});
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown) => (typeof v === 'string' ? v : null);

// ---------------- Claude ----------------

export function planName(subscriptionType: unknown): string {
  const t = str(subscriptionType);
  return t ? `Claude ${t[0].toUpperCase()}${t.slice(1)}` : 'Claude';
}

export function parseClaudeUsage(body: unknown): Pick<ClaudeQuota, 'session' | 'weekly' | 'scoped'> {
  const root = obj(body);
  const limits = Array.isArray(root.limits) ? root.limits.map(obj) : [];
  const byKind = (k: string) => limits.find(l => l.kind === k);
  const lim = (l: Obj | undefined): Limit | null =>
    l && num(l.percent) != null ? { used: Math.floor(num(l.percent)!), resetsAt: str(l.resets_at) } : null;
  const legacy = (k: string): Limit | null => {
    const o = obj(root[k]);
    return num(o.utilization) != null ? { used: Math.floor(num(o.utilization)!), resetsAt: str(o.resets_at) } : null;
  };
  const scopedRaw = byKind('weekly_scoped');
  const scoped = lim(scopedRaw);
  const model = str(obj(obj(obj(scopedRaw).scope).model).display_name) ?? 'model';
  return {
    session: lim(byKind('session')) ?? legacy('five_hour'),
    weekly: lim(byKind('weekly_all')) ?? legacy('seven_day'),
    scoped: scoped ? { label: `Weekly ${model}`, ...scoped } : null,
  };
}

const CLAUDE_USAGE_URL = 'https://api.anthropic.com/api/oauth/usage';

export class ClaudeReader {
  private runner: Runner;
  private retryAt = 0;
  last: ClaudeQuota = { email: '', org: '', plan: 'Claude', session: null, weekly: null, scoped: null, error: null, updatedAt: null };

  constructor(runner: Runner = run) {
    this.runner = runner;
  }

  /** Claude Code keeps its sign-in in the login Keychain on macOS (a file on other systems). */
  private async credentials(): Promise<Obj | null> {
    const file = path.join(os.homedir(), '.claude', '.credentials.json');
    if (fs.existsSync(file)) {
      try { return obj(JSON.parse(fs.readFileSync(file, 'utf8')).claudeAiOauth); } catch { /* fall through to Keychain */ }
    }
    const r = await this.runner('/usr/bin/security', ['find-generic-password', '-s', 'Claude Code-credentials', '-w']);
    if (!r.ok) return null;
    try { return obj(JSON.parse(r.stdout).claudeAiOauth); } catch { return null; }
  }

  private account() {
    try {
      const a = obj(JSON.parse(fs.readFileSync(path.join(os.homedir(), '.claude.json'), 'utf8')).oauthAccount);
      return { email: str(a.emailAddress) ?? '', org: str(a.organizationName) ?? '' };
    } catch {
      return { email: '', org: '' };
    }
  }

  async refresh(): Promise<ClaudeQuota> {
    if (Date.now() < this.retryAt) return this.last;
    const keep = (error: string) => (this.last = { ...this.last, error });
    const cred = await this.credentials();
    const token = str(cred?.accessToken);
    const base = { ...this.account(), plan: planName(cred?.subscriptionType) };
    this.last = { ...this.last, ...base };
    if (!token) return keep('Sign in to Claude Code on this Mac');
    try {
      const res = await fetch(CLAUDE_USAGE_URL, {
        headers: { Authorization: `Bearer ${token}`, 'anthropic-beta': 'oauth-2025-04-20' },
        signal: AbortSignal.timeout(10_000),
      });
      if (res.status === 429 || res.status === 503) {
        // asking again before Retry-After only keeps the limit in place
        this.retryAt = Date.now() + (Number(res.headers.get('retry-after')) || 300) * 1000;
        return keep('Rate limited, retrying later');
      }
      if (res.status === 401) return keep('Sign-in expired: open Claude Code to refresh it');
      if (!res.ok) return keep(`Could not fetch quota (HTTP ${res.status})`);
      this.last = { ...this.last, ...parseClaudeUsage(await res.json()), error: null, updatedAt: Date.now() };
      return this.last;
    } catch (e) {
      return keep(`Offline: ${(e as Error).message}`);
    }
  }
}

// ---------------- Antigravity ----------------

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
      // floored: 99.6% left has been used, so it must not read as an untouched 100
      rows.push({ label, left: Math.floor(frac * 100 + 1e-9), resetsAt: str(b.resetTime), gated: false });
    }
    return { group: str(g.displayName) ?? str(g.name) ?? 'Models', rows };
  }).filter(g => g.rows.length);
}

function postLoopback(url: string, csrf: string): Promise<unknown> {
  return new Promise(resolve => {
    const req = https.request(url, {
      method: 'POST', timeout: 3000,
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
