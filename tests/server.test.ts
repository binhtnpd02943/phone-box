// The cockpit server end to end (HTTP, SSE, commands, battery reports, hooks) plus token and command validation.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCockpit } from '../src/server/app.ts';
import { parseBattery, parseCmd } from '../src/server/commands.ts';
import { tokenMatches, type DeckConfig } from '../src/server/config.ts';
import { MacBridge, type Runner } from '../src/server/mac/bridge.ts';
import type { AntigravityReader } from '../src/server/quota/antigravity.ts';
import type { ClaudeReader } from '../src/server/quota/claude.ts';

const cfg: DeckConfig = {
  port: 0,
  apps: [{ id: 'chrome', name: 'Google Chrome', bundleId: 'com.google.Chrome', glow: '#eab308' }],
  actions: [{ id: 'act-mic', name: 'Mic', kind: 'mic', glow: '#a855f7' }],
};
const TOKEN = 'a'.repeat(32);

async function start(runner: Runner) {
  const publicDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pb-public-'));
  fs.writeFileSync(path.join(publicDir, 'index.html'), '<h1>deck</h1>');
  const calls: string[][] = [];
  const mac = new MacBridge(async (cmd, args, t) => { calls.push([cmd, ...args]); return runner(cmd, args, t); });
  // quota readers stubbed: tests must not hit Anthropic or read the Keychain
  const claude = { last: { email: '', org: '', plan: 'Claude', session: null, weekly: null, scoped: null, error: null, updatedAt: Date.now() }, refresh: async () => claude.last } as unknown as ClaudeReader;
  const antigravity = { last: { plan: 'Antigravity', groups: [], running: false, error: null, updatedAt: null }, refresh: async () => antigravity.last } as unknown as AntigravityReader;
  const iconDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pb-icons-'));
  const c = createCockpit({ cfg, token: TOKEN, mac, publicDir, iconDir, pollMs: 60_000, claude, antigravity });
  await new Promise<void>(r => c.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(c.server.address() as { port: number }).port}`;
  return { ...c, base, calls };
}

const okRunner: Runner = async () => ({ ok: true, stdout: 'output volume:50, input volume:60, alert volume:100, output muted:false', stderr: '' });

test('tokenMatches rejects missing, short and wrong tokens', () => {
  assert.equal(tokenMatches(TOKEN, TOKEN), true);
  assert.equal(tokenMatches(TOKEN, null), false);
  assert.equal(tokenMatches(TOKEN, 'a'), false);
  assert.equal(tokenMatches(TOKEN, 'b'.repeat(32)), false);
});

test('parseCmd only accepts configured ids and clamps values', () => {
  assert.deepEqual(parseCmd({ type: 'app', id: 'chrome' }, cfg), { type: 'app', id: 'chrome' });
  assert.equal(parseCmd({ type: 'app', id: 'rm -rf' }, cfg), null);
  assert.equal(parseCmd({ type: 'shell', command: 'x' }, cfg), null);
  assert.deepEqual(parseCmd({ type: 'volume', value: 140 }, cfg), { type: 'volume', value: 100 });
  assert.equal(parseCmd({ type: 'volume', value: 'loud' }, cfg), null);
});

test('parseCmd reads prompt answers: decision, always, answers map', () => {
  assert.deepEqual(parseCmd({ type: 'prompt', id: 'x', decision: 'allow', always: true }, cfg),
    { type: 'prompt', id: 'x', answer: { decision: 'allow', always: true } });
  assert.deepEqual(parseCmd({ type: 'prompt', id: 'x', decision: 'mac' }, cfg), { type: 'prompt', id: 'x', answer: { decision: 'mac' } });
  assert.deepEqual(parseCmd({ type: 'prompt', id: 'x', decision: 'allow', answers: { 'Which?': 'A' } }, cfg),
    { type: 'prompt', id: 'x', answer: { decision: 'allow', answers: { 'Which?': 'A' } } });
  assert.equal(parseCmd({ type: 'prompt', id: 'x', decision: 'allow', answers: { q: 1 } }, cfg), null);
  assert.equal(parseCmd({ type: 'prompt', id: 'x', decision: 'maybe' }, cfg), null);
});

test('API refuses requests without the pairing token', async () => {
  const c = await start(okRunner);
  try {
    const r = await fetch(`${c.base}/api/cmd`, { method: 'POST', body: JSON.stringify({ type: 'app', id: 'chrome' }) });
    assert.equal(r.status, 401);
    assert.equal(c.calls.length, 0);
  } finally { await c.close(); }
});

test('tapping an app opens it by bundle id', async () => {
  const c = await start(okRunner);
  try {
    const r = await fetch(`${c.base}/api/cmd`, {
      method: 'POST', headers: { 'X-PB-Token': TOKEN }, body: JSON.stringify({ type: 'app', id: 'chrome' }),
    });
    assert.deepEqual(await r.json(), { ok: true, message: 'Google Chrome · Frontmost' });
    assert.deepEqual(c.calls[0], ['/usr/bin/open', '-b', 'com.google.Chrome']);
  } finally { await c.close(); }
});

test('static files cannot escape the public dir', async () => {
  const c = await start(okRunner);
  try {
    assert.equal((await fetch(`${c.base}/`)).status, 200);
    assert.equal((await fetch(`${c.base}/..%2f..%2fetc%2fpasswd`)).status, 404);
  } finally { await c.close(); }
});

test('static files are gzipped and revalidate to 304 when unchanged (the phone is on slow Wi-Fi)', async () => {
  const c = await start(okRunner);
  try {
    const first = await fetch(`${c.base}/`, { headers: { 'Accept-Encoding': 'gzip' } });
    assert.equal(first.status, 200);
    assert.equal(first.headers.get('content-encoding'), 'gzip');
    assert.ok((await first.text()).length > 0); // fetch inflates it
    const since = first.headers.get('last-modified');
    assert.ok(since);
    const again = await fetch(`${c.base}/`, { headers: { 'If-Modified-Since': since! } });
    assert.equal(again.status, 304);
  } finally { await c.close(); }
});

test('event stream sends the initial state to a paired phone', async () => {
  const c = await start(okRunner);
  try {
    const ctrl = new AbortController();
    const r = await fetch(`${c.base}/api/events?t=${TOKEN}`, { signal: ctrl.signal });
    const reader = r.body!.getReader();
    let text = '';
    while (!text.includes('event: state')) text += new TextDecoder().decode((await reader.read()).value);
    assert.match(text, /"running":\[\]/);
    ctrl.abort();
  } finally { await c.close(); }
});

const HOOK_INPUT = { session_id: 's1', cwd: '/Users/mac/Projects/phone-box', tool_name: 'Bash', tool_input: { command: 'git push' } };
const postHook = (base: string, kind = 'permission') =>
  fetch(`${base}/api/hooks/claude/${kind}`, { method: 'POST', body: JSON.stringify(HOOK_INPUT) });

test('permission hook answers at once with no decision when no phone is connected', async () => {
  const c = await start(okRunner);
  try {
    const t0 = Date.now();
    const r = await postHook(c.base);
    assert.equal(r.status, 200);
    assert.equal(await r.text(), '');
    assert.ok(Date.now() - t0 < 500);
  } finally { await c.close(); }
});

test('a Claude Code prompt reaches the phone and its Approve goes back as the hook output', async () => {
  const c = await start(okRunner);
  const ctrl = new AbortController();
  try {
    const sse = (await fetch(`${c.base}/api/events?t=${TOKEN}`, { signal: ctrl.signal })).body!.getReader();
    const hook = postHook(c.base);
    let buf = '', card: { id: string; detail: string } | undefined;
    while (!card) {
      buf += new TextDecoder().decode((await sse.read()).value);
      const m = [...buf.matchAll(/event: prompts\ndata: (.*)\n/g)].map(x => JSON.parse(x[1])).find(l => l.length);
      card = m?.[0];
    }
    assert.equal(card.detail, 'git push');
    const r = await fetch(`${c.base}/api/cmd`, {
      method: 'POST', headers: { 'X-PB-Token': TOKEN }, body: JSON.stringify({ type: 'prompt', id: card.id, decision: 'allow' }),
    });
    assert.equal((await r.json()).ok, true);
    assert.deepEqual(await (await hook).json(),
      { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow' } } });
  } finally { ctrl.abort(); await c.close(); }
});

test('icons: a configured app gets its icon once, anything else is 404', async () => {
  const png = Buffer.from('89504e470d0a1a0a', 'hex');
  const c = await start(async (cmd, args) => {
    if (cmd.endsWith('mac-helper') && args[0] === 'icon') fs.writeFileSync(args[3], png);
    return okRunner(cmd, args);
  });
  const iconCalls = () => c.calls.filter(x => x[0].endsWith('mac-helper') && x[1] === 'icon');
  try {
    const first = await fetch(`${c.base}/icons/chrome.png`);
    assert.equal(first.status, 200);
    assert.equal(first.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await first.arrayBuffer()), png);
    assert.equal((await fetch(`${c.base}/icons/chrome.png`)).status, 200);
    assert.deepEqual(iconCalls().map(x => x[2]), ['com.google.Chrome'], 'cached after the first extraction');
    assert.equal((await fetch(`${c.base}/icons/unknown.png`)).status, 404);
    assert.equal((await fetch(`${c.base}/icons/..%2Fsecret.png`)).status, 404);
  } finally { await c.close(); }
});

test('parseBattery: takes a Shortcuts report, rounds the level, and refuses anything else', () => {
  const q = (s: string) => parseBattery(new URLSearchParams(s));
  assert.deepEqual(q('level=78&state=unplugged'), { level: 78, state: 'unplugged' });
  assert.deepEqual(q('level=64,5&state=charging'), { level: 65, state: 'charging' }); // a Vietnamese-locale decimal comma
  assert.deepEqual(q('level=1&state=unplugged'), { level: 1, state: 'unplugged' }); // 0-100 only, never a fraction
  assert.deepEqual(q('level=100&state=full'), { level: 100, state: 'full' });
  assert.equal(q('level=78'), null);
  assert.equal(q('level=abc&state=charging'), null);
  assert.equal(q('level=140&state=charging'), null);
  assert.equal(q('level=50&state=<script>'), null);
});
