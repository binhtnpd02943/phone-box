import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCockpit, parseCmd, tokenMatches, type DeckConfig } from '../src/server/index.ts';
import { MacBridge, type Runner } from '../src/server/mac.ts';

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
  const c = createCockpit({ cfg, token: TOKEN, mac, publicDir, pollMs: 60_000 });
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
