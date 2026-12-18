// Page module layout and wiring: imports resolve, layers point one way, modules stay small, handlers go through data-action.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const JS = 'public/js';
const files = fs.readdirSync(JS, { recursive: true }).filter(f => String(f).endsWith('.js')).map(f => path.join(JS, String(f)));
// [^;]*? spans the lines of a multi-line `import {\n…\n} from '…'`
const importsOf = (f: string) => [...fs.readFileSync(f, 'utf8').matchAll(/^import\s(?:[^;]*?\sfrom\s)?'(\.[^']+)'/gm)].map(m => path.resolve(path.dirname(f), m[1]));
const inDir = (f: string, dir: string) => path.resolve(f).includes(`${path.sep}${dir}${path.sep}`);

test('every relative import resolves to a file', () => {
  for (const f of files) for (const i of importsOf(f)) assert.ok(fs.existsSync(i), `${f} → ${i}`);
});
test('core imports only core', () => {
  for (const f of files.filter(f => inDir(f, 'core')))
    for (const i of importsOf(f)) assert.ok(inDir(i, 'core'), `${f} → ${i}`);
});
test('widgets never import screens', () => {
  for (const f of files.filter(f => inDir(f, 'widgets')))
    for (const i of importsOf(f)) assert.ok(!inDir(i, 'screens'), `${f} → ${i}`);
});
test('every module is preloaded from index.html', () => {
  const html = fs.readFileSync('public/index.html', 'utf8');
  for (const f of files) if (!f.endsWith('main.js')) assert.ok(html.includes(`href="/${path.relative('public', f)}"`), f);
});
test('no module is over 400 lines, icons aside', () => {
  for (const f of files) if (!f.endsWith('icons.js')) assert.ok(fs.readFileSync(f, 'utf8').split('\n').length <= 400, f);
});

const pageText = [fs.readFileSync('public/index.html', 'utf8'), ...files.map(f => fs.readFileSync(f, 'utf8'))].join('\n');
test('no inline event handlers remain', () => {
  assert.deepEqual(pageText.match(/\son[a-z]+="/g) ?? [], []);
});
test('every data-action / data-on-* name is registered', () => {
  const used = new Set([...pageText.matchAll(/data-(?:action|on-[a-z]+)="([\w-]+)"/g)].map(m => m[1]));
  // registry keys: `name: (el, ev) => …` or shorthand `name,`, one entry or a few per line, no braces inside
  const registered = new Set([...pageText.matchAll(/registerActions\(\{([\s\S]*?)\}\)/g)].flatMap(m => [...m[1].matchAll(/(?:^|,)\s*(\w+)\s*(?=[:,]|$)/gm)].map(n => n[1])));
  assert.ok(used.size > 20, `only ${used.size} action names found`);
  for (const name of used) assert.ok(registered.has(name), name);
});
test('no page globals besides window.pbBattery', () => {
  assert.deepEqual(pageText.match(/(?:window|globalThis)\.(?!pbBattery\b|visualViewport\b|orientation\b|matchMedia\b)\w+\s*=/g) ?? [], []);
  assert.ok(!/Object\.assign\(window/.test(pageText));
});
