// The launchd plist the autostart script writes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LABEL, plist } from '../src/server/scripts/autostart.ts';

test('plist runs the daemon from the repo with the given node and keeps it alive', () => {
  const p = plist('/Users/me/.nvm/versions/node/v24/bin/node', '/Users/me/Projects/phone-box');
  assert.match(p, new RegExp(`<string>${LABEL}</string>`));
  assert.match(p, /<string>\/Users\/me\/\.nvm\/versions\/node\/v24\/bin\/node<\/string><string>src\/server\/index\.ts<\/string>/);
  assert.match(p, /<key>WorkingDirectory<\/key><string>\/Users\/me\/Projects\/phone-box<\/string>/);
  assert.match(p, /<key>KeepAlive<\/key><true\/>/);
  assert.match(p, /phone-box\/data\/daemon\.log/);
});

test('plist escapes XML in paths', () => {
  assert.match(plist('/a&b/node', '/x<y'), /\/a&amp;b\/node.*/);
});
