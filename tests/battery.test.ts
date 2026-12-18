import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// public/battery.js is a plain browser script; run it in a sandbox and pick up its functions.
const ctx: Record<string, any> = {};
vm.runInNewContext(fs.readFileSync('public/battery.js', 'utf8'), ctx);
const { batteryTone, batteryAlerts, batteryEstimate, batteryEstimateText } = ctx;
const M = 6e4, ARMED = () => ({ 20: true, 10: true });
const b = (level: number, state: string) => ({ level, state });

test('batteryTone: charging wins, then red under 10 unplugged, then amber under 20', () => {
  assert.equal(batteryTone(b(64, 'charging')), 'charging');
  assert.equal(batteryTone(b(100, 'full')), 'charging');
  assert.equal(batteryTone(b(5, 'charging')), 'charging');
  assert.equal(batteryTone(b(15, 'unplugged')), 'warn');
  assert.equal(batteryTone(b(5, 'unplugged')), 'low');
  assert.equal(batteryTone(b(78, 'unplugged')), 'ok');
});

test('batteryAlerts: the first report after a page load never says unplugged', () => {
  assert.equal(batteryAlerts(null, b(78, 'unplugged'), ARMED()).msg, null);
});

test('batteryAlerts: pulling the cable says so once', () => {
  assert.equal(batteryAlerts(b(78, 'charging'), b(78, 'unplugged'), ARMED()).msg, 'iPhone đã rút sạc · 78%');
});

test('batteryAlerts: jumping past both marks shows only the 10% warning and disarms both', () => {
  const r = batteryAlerts(b(25, 'unplugged'), b(5, 'unplugged'), ARMED());
  assert.equal(r.msg, 'Pin 10% · cắm sạc iPhone');
  assert.deepEqual({ ...r.armed }, { 20: false, 10: false });
});

test('batteryAlerts: bobbing around a mark while unplugged does not warn twice', () => {
  assert.equal(batteryAlerts(b(25, 'unplugged'), b(20, 'unplugged'), { 20: false, 10: true }).msg, null);
});

test('batteryAlerts: a mark re-arms after charging back above it, without mutating the input', () => {
  const armed = { 20: false, 10: true };
  const r = batteryAlerts(b(20, 'charging'), b(25, 'charging'), armed);
  assert.equal(r.armed[20], true);
  assert.deepEqual(armed, { 20: false, 10: true });
});

test('batteryEstimate: minutes to full or empty from the first and last sample', () => {
  assert.equal(batteryEstimate([{ t: 0, level: 60 }, { t: 10 * M, level: 70 }], 'charging'), 30);
  assert.equal(batteryEstimate([{ t: 0, level: 80 }, { t: 60 * M, level: 60 }], 'unplugged'), 180);
});

test('batteryEstimate: no guess from one sample, no change, or a change the wrong way', () => {
  assert.equal(batteryEstimate([{ t: 0, level: 80 }], 'unplugged'), null);
  assert.equal(batteryEstimate([{ t: 0, level: 80 }, { t: 10 * M, level: 80 }], 'unplugged'), null);
  assert.equal(batteryEstimate([{ t: 0, level: 80 }, { t: 10 * M, level: 85 }], 'unplugged'), null);
});

test('batteryEstimateText: rounded and worded like the mock', () => {
  assert.equal(batteryEstimateText(33, 'charging'), 'Đầy sau ~35 phút');
  assert.equal(batteryEstimateText(2, 'unplugged'), 'Còn ~5 phút');
  assert.equal(batteryEstimateText(180, 'unplugged'), 'Còn khoảng 3 giờ');
  assert.equal(batteryEstimateText(null, 'charging'), 'đang tính…');
  assert.equal(batteryEstimateText(null, 'full'), 'Đã sạc đầy');
});
