// Page module layout: imports resolve, core stays a leaf, every module is preloaded, modules stay small.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const JS = 'public/js';
const files = fs.readdirSync(JS, { recursive: true }).filter(f => String(f).endsWith('.js')).map(f => path.join(JS, String(f)));
const importsOf = (f: string) => [...fs.readFileSync(f, 'utf8').matchAll(/^import .* from '(\.[^']+)'/gm)].map(m => path.resolve(path.dirname(f), m[1]));

test('every relative import resolves to a file', () => {
  for (const f of files) for (const i of importsOf(f)) assert.ok(fs.existsSync(i), `${f} → ${i}`);
});
test('core imports only core', () => {
  for (const f of files.filter(f => f.includes('/core/')))
    for (const i of importsOf(f)) assert.ok(i.includes(`${path.sep}core${path.sep}`), `${f} → ${i}`);
});
test('every module is preloaded from index.html', () => {
  const html = fs.readFileSync('public/index.html', 'utf8');
  for (const f of files) if (!f.endsWith('main.js')) assert.ok(html.includes(`href="/${path.relative('public', f)}"`), f);
});
test('no module is over 400 lines, icons aside', () => {
  for (const f of files) if (!f.endsWith('icons.js')) assert.ok(fs.readFileSync(f, 'utf8').split('\n').length <= 400, f);
});
