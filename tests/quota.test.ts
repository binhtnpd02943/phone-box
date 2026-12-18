import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAntigravity, parseAntigravityProcesses, parseClaudeUsage, planName } from '../src/server/quota.ts';

test('parseClaudeUsage reads session, weekly and a model-scoped weekly limit', () => {
  const q = parseClaudeUsage({
    limits: [
      { kind: 'session', percent: 17.6, resets_at: '2026-12-16T18:30:00Z' },
      { kind: 'weekly_all', percent: 43, resets_at: '2026-12-19T11:00:00Z' },
      { kind: 'weekly_scoped', percent: 5, resets_at: '2026-12-19T11:00:00Z', scope: { model: { display_name: 'Fable' } } },
    ],
  });
  assert.deepEqual(q.session, { used: 17, resetsAt: '2026-12-16T18:30:00Z' });
  assert.deepEqual(q.weekly, { used: 43, resetsAt: '2026-12-19T11:00:00Z' });
  assert.deepEqual(q.scoped, { label: 'Weekly Fable', used: 5, resetsAt: '2026-12-19T11:00:00Z' });
});

test('parseClaudeUsage falls back to five_hour / seven_day when limits lacks them', () => {
  const q = parseClaudeUsage({
    five_hour: { utilization: 17, resets_at: 'a' },
    seven_day: { utilization: 43, resets_at: 'b' },
    limits: [{ kind: 'session', percent: 17, resets_at: 'a' }],
  });
  assert.deepEqual(q.weekly, { used: 43, resetsAt: 'b' });
  assert.equal(q.scoped, null);
});

test('planName turns the subscription type into a label', () => {
  assert.equal(planName('team'), 'Claude Team');
  assert.equal(planName('max'), 'Claude Max');
  assert.equal(planName(undefined), 'Claude');
});

test('parseAntigravityProcesses finds https/extension endpoints only on Antigravity servers', () => {
  const ps = [
    '  412 /Applications/Antigravity.app/Contents/Resources/bin/language_server_macos_arm --https_server_port 0 --csrf_token abc --extension_server_port 52100 --extension_server_csrf_token ext',
    '  500 /usr/local/bin/language_server --csrf_token zzz --https_server_port 9000',
    '  600 /bin/zsh',
  ].join('\n');
  assert.deepEqual(parseAntigravityProcesses(ps), [
    { pid: 412, httpsPort: 0, csrf: 'abc' },
  ]);
});

test('parseAntigravity turns buckets into remaining % and marks paused buckets gated', () => {
  const g = parseAntigravity({
    response: {
      groups: [
        { displayName: 'Gemini Models', buckets: [
          { window: 'weekly', remaining: { remainingFraction: 0.1 }, resetTime: '2026-12-17T10:00:00Z' },
          { window: '5h', remaining: { remainingFraction: 0.99 }, resetTime: '2026-12-16T08:24:00Z' },
        ] },
        { displayName: 'Claude & GPT models', buckets: [
          { bucketId: 'weekly-x', remainingFraction: 0 },
          { window: '5h', disabled: true },
        ] },
      ],
    },
  });
  assert.deepEqual(g, [
    { group: 'Gemini Models', rows: [
      { label: 'Weekly limit', left: 10, resetsAt: '2026-12-17T10:00:00Z', gated: false },
      { label: '5h limit', left: 99, resetsAt: '2026-12-16T08:24:00Z', gated: false },
    ] },
    { group: 'Claude & GPT models', rows: [
      { label: 'Weekly limit', left: 0, resetsAt: null, gated: false },
      { label: '5h limit', left: 100, resetsAt: null, gated: true },
    ] },
  ]);
});

test('parseAntigravity ignores unknown shapes instead of inventing healthy quota', () => {
  assert.deepEqual(parseAntigravity({}), []);
  assert.deepEqual(parseAntigravity({ groups: [{ displayName: 'X', buckets: [{ window: '5h' }] }] }), []);
});

test('AntigravityReader finds the CSRF token in the environment of Antigravity 2.4x', async () => {
  const { AntigravityReader } = await import('../src/server/quota.ts');
  const calls: string[] = [];
  const reader = new AntigravityReader(async (cmd, args) => {
    calls.push([cmd, ...args].join(' '));
    if (args[0] === '-ax') return { ok: true, stdout: ' 77 /Applications/Antigravity.app/x/language_server --standalone --override_ide_name antigravity --https_server_port 0\n', stderr: '' };
    if (args[0] === 'eww') return { ok: true, stdout: '/x/language_server A=1 ANTIGRAVITY_SERVER_CSRF_TOKEN=tok-123 B=2', stderr: '' };
    return { ok: true, stdout: 'p77\nf9\nn127.0.0.1:1\n', stderr: '' }; // lsof: port 1 refuses, so no quota
  });
  const q = await reader.refresh();
  assert.equal(q.running, true);
  assert.ok(calls.some(c => c.includes('lsof') && c.includes('-p 77')));
});

test('parseAntigravity floors remaining so a barely used bucket is not shown as untouched', () => {
  const g = parseAntigravity({ response: { groups: [{ displayName: 'G', buckets: [
    { window: 'weekly', remainingFraction: 0.99619234, resetTime: 'a' },
    { window: '5h', remainingFraction: 0.29, resetTime: 'b' },
    { bucketId: '3p-weekly', window: 'weekly', remainingFraction: 1 },
  ] }] } });
  assert.deepEqual(g[0].rows.map(r => r.left), [99, 29, 100]);
});
