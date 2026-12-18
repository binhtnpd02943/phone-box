// Claude quota reader, ported from ersinkoc/phonebox (MIT): the OAuth usage endpoint behind Claude Code's /usage.
// The token is only read, never refreshed or logged.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CLAUDE_FETCH_TIMEOUT_MS, CLAUDE_RETRY_AFTER_FALLBACK_S, CLAUDE_USAGE_URL } from '../constants.ts';
import { num, obj, str, type Obj } from '../lib/guards.ts';
import { run, type Runner } from '../mac/bridge.ts';
import type { ClaudeQuota, Limit } from './types.ts';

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
        signal: AbortSignal.timeout(CLAUDE_FETCH_TIMEOUT_MS),
      });
      if (res.status === 429 || res.status === 503) {
        // asking again before Retry-After only keeps the limit in place
        this.retryAt = Date.now() + (Number(res.headers.get('retry-after')) || CLAUDE_RETRY_AFTER_FALLBACK_S) * 1000;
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
