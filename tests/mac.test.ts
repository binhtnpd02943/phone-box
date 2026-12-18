// The macOS output parsers and the Mac bridge, with a stubbed command runner.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { HELPER_SRC } from '../src/server/constants.ts';
import { MacBridge, type Runner } from '../src/server/mac/bridge.ts';
import { parseLsappinfo, parseMedia, parsePids, parseVolumeSettings } from '../src/server/mac/parse.ts';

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

test('parseMedia reads a tab-separated player line and rejects idle players', () => {
  assert.deepEqual(parseMedia('Spotify\tplaying\tMidnight City\tM83\tHurry Up\t138\t243\thttps://i.scdn.co/image/x'), {
    player: 'Spotify', playing: true, title: 'Midnight City', artist: 'M83', album: 'Hurry Up', pos: 138, dur: 243, art: 'https://i.scdn.co/image/x',
  });
  assert.equal(parseMedia('Music\tpaused\tSong\tArtist\tAlbum\t5\t200\t').art, null);
  assert.equal(parseMedia('none'), null);
  assert.equal(parseMedia('Spotify\tstopped'), null);
});

test('media() only asks a player that lsappinfo already saw running (never launches one)', async () => {
  const calls: string[][] = [];
  const mac = new MacBridge(async (cmd, args) => { calls.push(args); return { ok: true, stdout: 'none', stderr: '' }; });
  assert.equal(await mac.media([]), null);
  assert.equal(calls.length, 0);
  await mac.media(['com.apple.Music']);
  assert.match(calls[0][1], /application "Music"/);
});

test('the Swift helper source is where the bridge compiles it from', () => {
  assert.ok(fs.existsSync(path.resolve(HELPER_SRC)));
});
