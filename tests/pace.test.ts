import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// public/pace.js is a plain browser script; run it in a sandbox and pick up its functions.
const ctx: Record<string, any> = {};
vm.runInNewContext(fs.readFileSync('public/pace.js', 'utf8'), ctx);
const { pacePlan } = ctx; // top-level consts stay private to the script
const H = 3600e3, SESSION = 5 * H, now = Date.parse('2026-12-17T14:00:00Z');
const iso = (t: number) => new Date(t).toISOString();

test('pacePlan: light use halfway through a session window projects well under the limit', () => {
  const p = pacePlan(10, iso(now + 2.5 * H), SESSION, now);
  assert.equal(p.elapsed, 0.5);
  assert.equal(p.projected, 20);
  assert.equal(p.tone, 'calm');
});

test('pacePlan: heavy use gives the clock time it runs out, before the reset', () => {
  const p = pacePlan(80, iso(now + 2.5 * H), SESSION, now);
  assert.equal(p.tone, 'hot');
  assert.equal(p.runsOutAt, now - 2.5 * H + 2.5 * H * 100 / 80);
  assert.ok(p.runsOutAt < p.end);
});

test('pacePlan: close to the limit but lasting to the reset is warm', () => {
  assert.equal(pacePlan(45, iso(now + 2.5 * H), SESSION, now).tone, 'warm');
});

test('pacePlan: no reset ahead (idle window or missing) is null', () => {
  assert.equal(pacePlan(0, null, SESSION, now), null);
  assert.equal(pacePlan(30, iso(now - H), SESSION, now), null);
});

test('paceVerdict: a spent limit says Out with the refill time, not a run-out time in the past', () => {
  const { paceVerdict } = ctx;
  const p = pacePlan(100, iso(now + 2.5 * H), SESSION, now);
  const v = paceVerdict(p, 100, false);
  assert.equal(v.tone, 'hot');
  assert.match(v.html, /^Out /);
});

test('paceIn counts down in days and hours, then hours and minutes', () => {
  const { paceIn } = ctx;
  assert.equal(paceIn((32 * 60 + 5) * 6e4), 'in 1d 8h');
  assert.equal(paceIn((3 * 60 + 58) * 6e4), 'in 3h 58m');
  assert.equal(paceIn(12 * 6e4), 'in 12m');
});

test('paceVerdict: a short weekly verdict marks the parts that can drop out when the row is narrow', () => {
  const { paceVerdict } = ctx;
  const p = pacePlan(0, iso(now + 30 * H), 7 * 24 * H, now);
  const v = paceVerdict(p, 0, true);
  assert.match(v.html, /^Unused <em>· <span class="pr">resets <\/span><span class="pd">[^<]+<\/span><span class="pt"> \d\d:\d\d<\/span><\/em>$/);
});
