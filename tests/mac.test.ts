import test from 'node:test';
import assert from 'node:assert/strict';
import { MacBridge, parseLsappinfo, parsePids, parseVolumeSettings, type Runner } from '../src/server/mac.ts';

const LIST = ` 1) "loginwindow" ASN:0x0-0x1001:
    bundleID="com.apple.loginwindow"
 2) "Google Chrome" ASN:0x0-0x23023:
    bundleID="com.google.Chrome"
 3) "Code" ASN:0x0-0x210d10b:
    bundleID="com.microsoft.VSCode"
 4) "helper" ASN:0x0-0x9:
    bundleID=[ NULL ]
`;

test('parseLsappinfo returns running bundle ids and the frontmost one', () => {
  const r = parseLsappinfo(LIST, 'ASN:0x0-0x210d10b:\n');
  assert.deepEqual(r.running, ['com.apple.loginwindow', 'com.google.Chrome', 'com.microsoft.VSCode']);
  assert.equal(r.frontId, 'com.microsoft.VSCode');
});

test('parseLsappinfo does not confuse ASN prefixes', () => {
  // 0x0-0x9 must not match 0x0-0x9xxx
  const r = parseLsappinfo(` 1) "a" ASN:0x0-0x9abc:\n    bundleID="a.b"\n 2) "b" ASN:0x0-0x9:\n    bundleID="c.d"\n`, 'ASN:0x0-0x9:');
  assert.equal(r.frontId, 'c.d');
});

test('parseVolumeSettings reads output, input and mute', () => {
  assert.deepEqual(
    parseVolumeSettings('output volume:72, input volume:0, alert volume:100, output muted:true'),
    { output: 72, input: 0, muted: true });
});

test('parsePids dedupes and ignores junk', () => {
  assert.deepEqual(parsePids('48291\n48291\n512\n\n'), [48291, 512]);
  assert.deepEqual(parsePids(''), []);
});

test('toggleMic restores the last non-zero input level instead of 0 or 100', async () => {
  let input = 75;
  const runner: Runner = async (_cmd, args) => {
    const script = args[1] ?? '';
    const set = script.match(/set volume input volume (\d+)/);
    if (set) input = Number(set[1]);
    return { ok: true, stdout: `output volume:50, input volume:${input}, alert volume:100, output muted:false`, stderr: '' };
  };
  const mac = new MacBridge(runner);
  assert.equal(await mac.toggleMic(), true);
  assert.equal(input, 0);
  assert.equal(await mac.toggleMic(), false);
  assert.equal(input, 75);
});

test('launch reports a missing app instead of throwing', async () => {
  const mac = new MacBridge(async () => ({ ok: false, stdout: '', stderr: 'Unable to find application' }));
  const r = await mac.launch({ id: 'x', name: 'Figma', bundleId: 'com.figma.Desktop' });
  assert.deepEqual(r, { ok: false, message: 'Figma chưa được cài trên Mac' });
});
