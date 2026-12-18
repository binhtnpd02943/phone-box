// Every script package.json runs and the launchd entry file exist, and the entry stays thin.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('every file package.json runs with node exists, and the launchd entry exists', () => {
  const scripts = Object.values(JSON.parse(fs.readFileSync('package.json', 'utf8')).scripts) as string[];
  // the `test` script passes a glob, not an entry file
  const files = scripts.flatMap(s => [...s.matchAll(/node (?:--\S+ )*(\S+\.ts)/g)].map(m => m[1])).filter(f => !f.includes('*'));
  assert.ok(files.length >= 5);
  for (const f of [...files, 'src/server/index.ts']) assert.ok(fs.existsSync(f), f);
});

test('index.ts is a thin entry', () => {
  assert.ok(fs.readFileSync('src/server/index.ts', 'utf8').split('\n').length <= 30);
});
