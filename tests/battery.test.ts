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
  assert.equal(batteryEstimate([{ t: 0, level: 60 }, { t: 10 * M, level: 70 }], 'charging', 10 * M), 30);
  assert.equal(batteryEstimate([{ t: 0, level: 80 }, { t: 60 * M, level: 60 }], 'unplugged', 60 * M), 180);
});

test('batteryEstimate: no guess from one sample, no change, or a change the wrong way', () => {
  assert.equal(batteryEstimate([{ t: 0, level: 80 }], 'unplugged', 0), null);
  assert.equal(batteryEstimate([{ t: 0, level: 80 }, { t: 10 * M, level: 80 }], 'unplugged', 10 * M), null);
  assert.equal(batteryEstimate([{ t: 0, level: 80 }, { t: 10 * M, level: 85 }], 'unplugged', 10 * M), null);
});

test('batteryEstimateText: rounded and worded like the mock', () => {
  assert.equal(batteryEstimateText(33, 'charging'), 'Đầy sau ~35 phút');
  assert.equal(batteryEstimateText(2, 'unplugged'), 'Còn ~5 phút');
  assert.equal(batteryEstimateText(180, 'unplugged'), 'Còn khoảng 3 giờ');
  assert.equal(batteryEstimateText(null, 'charging'), 'đang tính…');
  assert.equal(batteryEstimateText(null, 'full'), 'Đã sạc đầy');
});

test('batteryEstimate: counts down between sparse Shortcuts reports, and gives up once the time has run out', () => {
  const s = [{ t: 0, level: 95 }, { t: 240 * M, level: 50 }]; // 45% in 4h, so 50% lasts ~267 min from the last report
  assert.equal(batteryEstimate(s, 'unplugged', 240 * M + 60 * M), 207);
  assert.equal(batteryEstimate(s, 'unplugged', 240 * M + 300 * M), null);
});

test('batteryAlerts: unplugging well above a mark re-arms it even without a rising automation', () => {
  const r = batteryAlerts(b(100, 'charging'), b(100, 'unplugged'), { 20: false, 10: false });
  assert.deepEqual({ ...r.armed }, { 20: true, 10: true });
  assert.equal(r.msg, 'iPhone đã rút sạc · 100%');
});

test('batteryAlerts: a page opened while already low does not toast again (the glyph is already red)', () => {
  assert.equal(batteryAlerts(null, b(15, 'unplugged'), ARMED()).msg, null);
});

test('pbBattery: the daemon replaying its last report on reconnect adds no sample and no toast', () => {
  const toasts: string[] = [];
  const page: Record<string, any> = { state: { battery: null, batterySamples: [], batteryArmed: ARMED() },
    flashHud: (m: string) => toasts.push(m), renderConsole: () => {} };
  vm.runInNewContext(fs.readFileSync('public/battery.js', 'utf8'), page);
  page.pbBattery({ level: 80, state: 'charging', at: 1000 });
  page.pbBattery({ level: 80, state: 'unplugged', at: 2000 });
  page.pbBattery({ level: 80, state: 'unplugged', at: 2000 }); // replay
  assert.deepEqual(toasts, ['iPhone đã rút sạc · 80%']);
  assert.equal(page.state.batterySamples.length, 1);
  page.pbBattery({ level: 100, state: 'charging', at: 3000 });
  assert.equal(page.state.battery.state, 'full');
});
