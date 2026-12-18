# Codebase Cleanup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restructure server and frontend into clear folders with explicit imports, named constants/enumerations and clean comments, with no behaviour or visual change.

**Architecture:** Server: split `src/server/index.ts` and move domains into `approvals/`, `quota/`, `mac/`, `scripts/`, with one shared `lib/guards.ts` and one `constants.ts`; `index.ts` stays the entry. Frontend: the inline `<script>` and side scripts become native ES modules under `public/js/` (core → widgets/screens → main), inline `on…=` handlers become `data-action` + delegation.

**Tech Stack:** Node 24 with type stripping (`node file.ts`), `node:test`, plain browser ES modules on iOS 16, Tailwind play runtime (vendored, unchanged).

**Spec:** `docs/superpowers/specs/2026-12-18-codebase-cleanup-design.md`

## Global Constraints

- No build step, no bundler, no new dependency, no `node_modules`.
- Erasable TypeScript only: no `enum`, `namespace`, parameter properties. Enumerations are `export const X = { … } as const;` plus `export type X = (typeof X)[keyof typeof X];`.
- Wire string values (risk, kind, command `type`, battery state, media `cmd`, SSE event names) do not change.
- `src/server/index.ts` stays the daemon entry (the installed launchd plist runs it). `package.json` scripts are updated in the same commit as any script move.
- `window.pbBattery` stays, set in `public/js/main.js` (called by `ios/PhoneBox/App.swift`). No other page-defined global at the end.
- iOS 16: no import maps; imports are relative paths ending in `.js`.
- Comments: English; one-line file header saying what the file is for; comments explain why; no section banners (`// ---- X ----`, `// ==== X ====`), no comments restating code, no commented-out code; JSDoc only where name and types do not tell the contract; keep `shortcut:` notes.
- `ios/` and `docs/mockups/` are not touched.
- `npm test` green at every commit; each commit leaves the app working.

## Smoke check (referenced by frontend tasks)

The page forwards its errors to the daemon log as `[vp] err …`; a module that fails to load never reaches that handler, so Chrome's own console output is checked too.

```bash
PORT=8799 node src/server/index.ts > /tmp/pb-smoke.log 2>&1 & PID=$!; sleep 3
CH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"; T=$(cat data/token)
"$CH" --headless=new --disable-gpu --enable-logging=stderr --v=0 --virtual-time-budget=8000 --window-size=1100,500 --dump-dom "http://localhost:8799/?frame=1&t=$T" >/tmp/pb-frame.html 2>/tmp/pb-chrome.err
"$CH" --headless=new --disable-gpu --enable-logging=stderr --v=0 --virtual-time-budget=8000 --window-size=812,375 --dump-dom "http://localhost:8799/?t=$T" >/tmp/pb-kiosk.html 2>>/tmp/pb-chrome.err
kill $PID
grep -c '\[link\] connected' /tmp/pb-smoke.log          # expect ≥ 1
grep '\[vp\] err' /tmp/pb-smoke.log                    # expect nothing
grep -iE 'Uncaught|Failed to (load|fetch)|SyntaxError|ReferenceError|404' /tmp/pb-chrome.err   # expect nothing
grep -c 'id="device-host"' /tmp/pb-frame.html          # expect 1
```

Task 4 runs it on the untouched page first to prove it reports clean; if the baseline itself shows `[link] connected` missing under headless, drop that one line from the check and note it.

## Review Focus

1. A tap wired to a `data-action` name the registry does not have does nothing, silently → Task 7 test: every `data-action` in `public/**` resolves to a registry key.
2. Import cycles that touch a binding during module evaluation throw `ReferenceError` at boot (white screen) → Task 6 test: nothing in `js/core/` imports from `js/screens/` or `js/widgets/`, and every relative import resolves to a file.
3. The Swift helper moves and `ensureHelper` logs a compile failure instead of crashing, so it would go unnoticed → Task 3 test: `HELPER_SRC` exists on disk.
4. A moved entry or script breaks the launchd job or `npm run hook:install` → Task 2 test: every `node <file>` in `package.json` scripts and `src/server/index.ts` exist.
5. An enumeration value drifts from what the phone and hook expect → Task 3 test pins `RISK`, `KIND`, `BATTERY_STATE` values exactly.

---

## Server

### Task 1: Shared guards and constants

**Files:**
- Create: `src/server/lib/guards.ts`, `src/server/constants.ts`
- Modify: `src/server/approvals.ts`, `src/server/quota.ts`, `src/server/mac.ts`, `src/server/index.ts`
- Test: `tests/guards.test.ts`

**Interfaces:**
- Produces `lib/guards.ts`: `type Obj = Record<string, unknown>`; `obj(v: unknown): Obj` (`{}` for non-objects and arrays); `str(v: unknown): string | null`; `num(v: unknown): number | null` (finite only); `cut(s: string, n: number): string` (ends in `…` when cut).
- Produces `constants.ts` (exported, `UPPER_SNAKE_CASE`): `DEFAULT_PORT = 8788`, `MAX_BODY = 8192`, `MAX_HOOK_BODY = 8 * 1024 * 1024`, `APPROVAL_TIMEOUT_MS = 120_000`, `CLAUDE_POLL_MS = 3 * 60_000`, `ANTIGRAVITY_POLL_MS = 60_000`, `WEATHER_POLL_MS = 15 * 60_000`, `WEATHER_TIMEOUT_MS = 10_000`, `LOOPBACK`, `MIME`, `MAX_DETAIL = 300`, `MAX_DIFF_LINES = 12`, `MAX_LINE = 160`, `ICON_PX = 192`, `ICON_TIMEOUT_MS = 15_000`, `CLAUDE_USAGE_URL`, and paths `DECK_CONFIG_FILE = 'config/deck.json'`, `TOKEN_FILE = 'data/token'`, `BATTERY_FILE = 'data/battery.json'`, `ICON_DIR = 'data/icons'`, `PUBLIC_DIR = 'public'`, `HELPER_BIN = 'bin/mac-helper'`, `HELPER_SRC = 'src/server/mac-helper.swift'` (relative; callers `path.resolve` as today). Move every other literal tunable you find (timeouts passed to `runner`, the weather URL) here too.

- [ ] **Step 1: Write `tests/guards.test.ts`**

```ts
test('obj: plain objects pass, arrays and primitives become {}', () => {
  assert.deepEqual(obj({ a: 1 }), { a: 1 });
  assert.deepEqual(obj([1]), {}); assert.deepEqual(obj(null), {}); assert.deepEqual(obj('x'), {});
});
test('str/num: only the right type, else null', () => {
  assert.equal(str('a'), 'a'); assert.equal(str(1), null);
  assert.equal(num(2), 2); assert.equal(num(NaN), null); assert.equal(num('2'), null);
});
test('cut: long strings end in an ellipsis at length n', () => {
  assert.equal(cut('abcdef', 4), 'abc…'); assert.equal(cut('abc', 4), 'abc');
});
```

- [ ] **Step 2:** `node --test tests/guards.test.ts` → FAIL (module not found).
- [ ] **Step 3:** Create both files; delete the local copies in `approvals.ts` (which used `str → ''`: call sites become `str(x) ?? ''`) and `quota.ts`; replace moved literals with imports.
- [ ] **Step 4:** `npm test` → all pass.
- [ ] **Step 5:** Commit `refactor: one shared guards module and one constants module for the server`.

### Task 2: Split `index.ts`

**Files:**
- Create: `src/server/config.ts`, `src/server/commands.ts`, `src/server/static.ts`, `src/server/app.ts`
- Modify: `src/server/index.ts` (entry only), `tests/server.test.ts` (imports)
- Test: `tests/entry.test.ts`

**Interfaces:**
- `config.ts`: `export interface DeckConfig` (unchanged shape), `loadDeckConfig(file = DECK_CONFIG_FILE): DeckConfig`, `loadToken(file?: string): string`, `tokenMatches(expected: string, given: string | null | undefined): boolean`.
- `commands.ts`: `export const COMMAND = { APP: 'app', ACTION: 'action', VOLUME: 'volume', BRIGHTNESS: 'brightness', PROMPT: 'prompt', MEDIA: 'media', VP: 'vp' } as const`; `MEDIA_CMD = { TOGGLE: 'toggle', NEXT: 'next', PREV: 'prev' } as const`; `BATTERY_STATE = { UNPLUGGED: 'unplugged', CHARGING: 'charging', FULL: 'full' } as const`; `type Cmd`, `interface Battery`, `parseCmd(raw: unknown, cfg: DeckConfig): Cmd | null`, `parseBattery(q: URLSearchParams): Battery | null`; `stringMap` stays private here.
- `static.ts`: `createStaticServer(publicDir: string): (pathname: string, req: http.IncomingMessage, res: http.ServerResponse) => void` (owns the gzip cache); icon serving stays in `app.ts` (it needs `mac` and `cfg`).
- `app.ts`: `createCockpit(opts)` with the exact current options and return `{ server, close }`.
- `index.ts`: only the current `if (import.meta.main)` body, using `loadDeckConfig`, `loadToken`, `DEFAULT_PORT`. It re-exports nothing; tests import from the new modules.

- [ ] **Step 1: Write `tests/entry.test.ts`**

```ts
test('every file package.json runs with node exists, and the launchd entry exists', () => {
  const scripts = Object.values(JSON.parse(fs.readFileSync('package.json', 'utf8')).scripts) as string[];
  const files = scripts.flatMap(s => [...s.matchAll(/node (?:--\S+ )*(\S+\.ts)/g)].map(m => m[1]));
  assert.ok(files.length >= 5);
  for (const f of [...files, 'src/server/index.ts']) assert.ok(fs.existsSync(f), f);
});
test('index.ts is a thin entry', () => {
  assert.ok(fs.readFileSync('src/server/index.ts', 'utf8').split('\n').length <= 30);
});
```

- [ ] **Step 2:** `node --test tests/entry.test.ts` → the second test FAILS (403 lines).
- [ ] **Step 3:** Move code into the four modules as listed; point `tests/server.test.ts` at `app.ts`, `commands.ts`, `config.ts`.
- [ ] **Step 4:** `npm test` → all pass; `PORT=8799 node src/server/index.ts` prints the pairing URL; stop it.
- [ ] **Step 5:** Commit `refactor: split the server entry into config, commands, static and app`.

### Task 3: Domain folders and enumerations

**Files:**
- Move: `approvals.ts` → `approvals/queue.ts` (ApprovalQueue, hookOutput, validAnswers), `approvals/risk.ts` (riskOf + `DANGER`/`NETWORK`/`WRITE`/`READ` patterns), `approvals/cards.ts` (describeTool, diffOf, questionsOf, alwaysLabel), `approvals/types.ts` (Answer, HookInput, Card, Reply, Question, DiffLine, RISK, KIND)
- Move: `quota.ts` → `quota/types.ts`, `quota/claude.ts` (planName, parseClaudeUsage, ClaudeReader), `quota/antigravity.ts` (parseAntigravityProcesses, parseAntigravity, AntigravityReader, postLoopback, flag)
- Move: `mac.ts` → `mac/parse.ts` (parseLsappinfo, parseVolumeSettings, parsePids, parseMedia, clampPct, PLAYERS), `mac/bridge.ts` (MacBridge, run, Runner, ExecResult, types); `mac-helper.swift` → `mac/helper.swift` (`git mv`; update `HELPER_SRC`)
- Move: `install-hook.ts`, `autostart.ts` → `scripts/`; update `package.json` scripts in this commit
- Modify: all tests' imports
- Test: `tests/approvals.test.ts`, `tests/mac.test.ts` (additions)

**Interfaces:**
- `approvals/types.ts`: `RISK = { DANGER: 'danger', NETWORK: 'network', WRITE: 'write', READ: 'read', EXEC: 'exec' } as const`, `type Risk`; `KIND = { BASH: 'bash', EDIT: 'edit', QUESTION: 'question', TOOL: 'tool' } as const`, `type Kind`; `DECISION = { ALLOW: 'allow', DENY: 'deny', MAC: 'mac' } as const` used by `Answer` and `parseCmd`.
- No barrel `index.ts` files: importers name the exact module.

- [ ] **Step 1: Add tests**

```ts
// tests/approvals.test.ts
test('enumeration values are the wire strings the phone reads', () => {
  assert.deepEqual(Object.values(RISK), ['danger', 'network', 'write', 'read', 'exec']);
  assert.deepEqual(Object.values(KIND), ['bash', 'edit', 'question', 'tool']);
  assert.deepEqual(Object.values(BATTERY_STATE), ['unplugged', 'charging', 'full']);
});
// tests/mac.test.ts
test('the Swift helper source is where the bridge compiles it from', () => {
  assert.ok(fs.existsSync(path.resolve(HELPER_SRC)));
});
```

- [ ] **Step 2:** `npm test` → new tests FAIL (imports missing).
- [ ] **Step 3:** Do the moves with `git mv` first (keeps history), then split; replace string literals that name an enumeration member with the constant (`RISK.DANGER`), leaving type-level unions derived from the objects.
- [ ] **Step 4:** `npm test` → all pass (includes `tests/entry.test.ts`, which now checks the moved scripts). `ls src/server` shows only `index.ts app.ts config.ts commands.ts static.ts constants.ts lib/ approvals/ quota/ mac/ scripts/`.
- [ ] **Step 5:** Commit `refactor: server domains in folders, enumerations as const objects`.

---

## Frontend

### Task 4: CSS out of the page

**Files:**
- Move: `public/cockpit.css` → `public/css/cockpit.css`
- Create: `public/css/page.css` (the inline `<style>` block, lines 17–485, verbatim)
- Modify: `public/index.html` (`<link>`s), `public/battery-setup.html` if it links `cockpit.css`

- [ ] **Step 1:** Run the Smoke check on the untouched page; record it as the baseline (adjust the check per its note if needed).
- [ ] **Step 2:** Move the CSS; `index.html` links `/css/cockpit.css` then `/css/page.css` in the old order (after the Tailwind script).
- [ ] **Step 3:** Smoke check clean; `grep -c '<style' public/index.html` → 0; `npm test` → pass.
- [ ] **Step 4:** Commit `refactor: page styles out of index.html into public/css`.

### Task 5: The page becomes a module

Turn the inline script and the four side scripts into ES modules without splitting the logic yet, so this commit stays reviewable as a move.

**Files:**
- Create: `public/js/main.js` (the inline script body), `public/js/assets/icons.js` (`export const REAL_ICONS = {…}`, the 82 KB line), `public/js/core/state.js`, `public/js/core/dom.js`, `public/js/core/api.js`
- Move: `public/bento.js` → `public/js/widgets/bento.js`, `public/pace.js` → `public/js/widgets/pace.js`, `public/battery.js` → `public/js/widgets/battery.js`, `public/claude.js` → `public/js/screens/prompts.js`
- Modify: `public/index.html` (one `<script type="module" src="/js/main.js">` at the end of `<body>`, side `<script>` tags removed), `tests/pace.test.ts`, `tests/battery.test.ts`

**Interfaces:**
- `core/state.js`: `export const state = {…}` (the current object; mutated in place as today) and `export const macTz = { value: undefined }` replacing `window.MAC_TZ`/`globalThis.MAC_TZ` (set where `/api/config` is read).
- `core/dom.js`: `esc(s)`, `withAlpha(hex, a)`.
- `core/api.js`: `TOKEN`, `params`, `api(cmd): Promise<…>` and the SSE `connect(handlers)` where `handlers` is `{ [event: string]: (data) => void }`. The `applyMac/applyQuota/applyPrompts` functions stay in `main.js` and are passed in, so `core` never imports screens. (Refines the spec's "applyMac in api.js": that would make core depend on rendering.)
- Side modules export what other files call (`pacePlan`, `paceIn`, `batteryTone`, `batteryAlerts`, `batteryEstimate`, `batteryEstimateText`, `bentoDial`, `pushHist`, the prompt renderers, …) and import `state`/`esc`/`api` from core instead of reading page globals.
- Temporary bridge, removed in Task 7: at the end of `main.js`, `Object.assign(window, { … })` with exactly the functions inline `on…=` attributes call, marked `// shortcut: inline handlers still call globals; removed when handlers move to data-action (Task 7)`.
- `window.pbBattery = …` is set in `main.js`, not in `battery.js`.

- [ ] **Step 1:** Change `tests/pace.test.ts` and `tests/battery.test.ts` to `import { … } from '../public/js/widgets/pace.js'` / `battery.js` (drop `vm`), run → FAIL (files missing).
- [ ] **Step 2:** Do the moves (`git mv` for the side scripts), add `export`s/`import`s, create the core files; `pace.js` and `battery.js` must not touch `document`/`window` at import time.
- [ ] **Step 3:** `npm test` → pass. Smoke check clean in both frame and kiosk.
- [ ] **Step 4:** Commit `refactor: page script and side scripts become ES modules`.

### Task 6: Split `main.js` into core, widgets and screens

**Files:**
- Create: `public/js/core/constants.js`, `core/time.js`, and under `public/js/widgets/`: `hud.js` (flashHud), `rail.js` (sidebar, rail gesture, theme/mode switches), `scrub.js` (volume/brightness scrubbing, `sendScrub`), `pager.js` (renderPager, gotoPage, restorePagers, onPagerScroll), `kiosk.js` (notchSide, screenInsets, fitKiosk, OLED drift); under `public/js/screens/`: `apps.js` (renderAppsView, tapApp, appIconHtml, placeholderTile, renderSystemStrip, key sheen), `macros.js` (renderMacrosView, tapAction), `quota.js` (renderQuotaView, miniRing, quotaBadge, fmt helpers), `standby.js` (standby stage, pomodoro, media), `console.js` (renderConsole), `done.js` (triggerDone, renderDoneView, triggerPrompt), `stage.js` (renderStage, which picks the screen)
- Modify: `public/js/main.js` (boot, live wiring, applyX, debug reporting, the bridge), `public/index.html` (`<link rel="modulepreload">` for every module)
- Test: `tests/frontend.test.ts`

**Interfaces:**
- `core/constants.js`: enumerations as `Object.freeze({…})` objects: `MODE = { APPS: 'apps', MACROS: 'macros', QUOTA: 'quota', STANDBY: 'standby' }`, `THEME = { DARK: 'dark', LIGHT: 'light' }`; plain constants, `KEYS_PER_PAGE = 8`, `HIST_LEN = 30`, `DESIGN_H = 316`, `SIDE_CLEAR = 8`, `HOME_BAR_CLEAR = 6`, `NOTCH_KEY = 'pb-notch-side'`, `SCRUB_GAP_MS = 80`, `OLED_SHIFT_MS = 60_000`, `THERMAL`, `RISK_LABEL`, `PACE_WINDOWS`; check the real mode names in `setMode` callers before freezing them.
- `core/time.js`: `getClockParts`, `mmss`, `fmtCountdown`, `fmtResetAt`, and pace's date formatters (`paceTime`, `paceDay`, `paceDate`, `paceIn`, `paceCountdown`) moved from `pace.js` with their tests' imports.
- Import direction: `main.js` → `screens/*` → `widgets/*` → `core/*`, `assets/*`. `core` imports only `core`. A screen that must trigger a re-render calls `renderStage` from `screens/stage.js`.
- Exact boundaries for a function between two files are the builder's call (spec).

- [ ] **Step 1: Write `tests/frontend.test.ts`**

```ts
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
```

- [ ] **Step 2:** `node --test tests/frontend.test.ts` → FAIL (main.js over 400 lines, preloads missing).
- [ ] **Step 3:** Split as listed; keep module-local `let` state (`hudTimer`, `scrubbing`, `railGesture`, `drift`) inside the module that reassigns it; extend the bridge in `main.js` to the functions' new homes.
- [ ] **Step 4:** `npm test` → pass. Smoke check clean in both modes.
- [ ] **Step 5:** Commit `refactor: page modules split into core, widgets and screens`.

### Task 7: Event delegation, bridge removed

**Files:**
- Create: `public/js/core/actions.js`
- Modify: `public/index.html` and every module that renders `on…="…"` (about 70 sites: `index.html`, `pace.js`, `prompts.js`, `bento.js`, `battery.js`, screens), `public/js/main.js` (remove the bridge, register actions)
- Test: `tests/frontend.test.ts` (additions)

**Interfaces:**
- `core/actions.js`: `registerActions(map: Record<string, (el: HTMLElement, ev: Event) => void>)` and `installDelegation(root = document)`, which listens on `click`, `pointerdown`, `pointermove`, `pointerup`, `pointercancel`, `pointerleave` (bubbling where the current handler used `onpointerleave`, otherwise via `pointerout` + `relatedTarget` check) and `scroll` (capture), finds `ev.target.closest('[data-action]')`, and picks the handler from `data-action` (click) or `data-on-<event>` for other events. Arguments ride in `data-*` (`data-mode="apps"`, `data-id="…"`). Inline JS statements (`onclick="state.x = …; render()"`) become named actions.
- `main.js` registers each screen's/widget's exported handlers by name once at boot.

- [ ] **Step 1: Add to `tests/frontend.test.ts`**

```ts
const pageText = [fs.readFileSync('public/index.html', 'utf8'), ...files.map(f => fs.readFileSync(f, 'utf8'))].join('\n');
test('no inline event handlers remain', () => {
  assert.deepEqual(pageText.match(/\son[a-z]+="/g) ?? [], []);
});
test('every data-action / data-on-* name is registered', () => {
  const used = new Set([...pageText.matchAll(/data-(?:action|on-[a-z]+)="([\w-]+)"/g)].map(m => m[1]));
  const registered = new Set([...pageText.matchAll(/registerActions\(\{([\s\S]*?)\}\)/g)].flatMap(m => [...m[1].matchAll(/([\w-]+)\s*[:,}]/g)].map(n => n[1])));
  for (const name of used) assert.ok(registered.has(name), name);
});
test('no page globals besides window.pbBattery', () => {
  assert.deepEqual(pageText.match(/(?:window|globalThis)\.(?!pbBattery\b|visualViewport\b|orientation\b|matchMedia\b)\w+\s*=/g) ?? [], []);
  assert.ok(!/Object\.assign\(window/.test(pageText));
});
```

(The registered-names regex expects `registerActions({ name, other: fn })` object literals; adjust the regex, not the test's intent, if the registry is shaped differently.)

- [ ] **Step 2:** Run → FAIL (inline handlers present, bridge present).
- [ ] **Step 3:** Implement `actions.js`, convert all sites, delete the bridge.
- [ ] **Step 4:** `npm test` → pass. Smoke check clean in both modes. In desktop Chrome at `http://localhost:8799/?frame=1&t=<token>`, click through: Dark/Light, Rail toggle, every mode button, an app key, an action key, pager dots and swipe, volume and brightness scrub, a standby face, pomodoro preset, media prev/toggle/next, the battery peek, the demo prompt (`triggerPrompt`) with its question tabs, pick and answer; each does what it did before Task 4 (to compare: `git worktree add /tmp/pb-base 05d43b8`, run it there with `PORT=8798`, and copy `data/token` in).
- [ ] **Step 5:** Commit `refactor: data-action event delegation replaces inline handlers and page globals`.

### Task 8: Comment pass and final verification

**Files:**
- Modify: every file under `src/server/`, `public/js/`, `public/css/`, `public/index.html`, `tests/`

- [ ] **Step 1:** Apply the comment rule from Global Constraints to every file. Banners to remove are found with `grep -rnE '^\s*(//|/\*|<!--)\s*[-=]{4,}' src public/js public/css public/index.html tests` (expect nothing after). Each file's first line is its one-line purpose.
- [ ] **Step 2:** `npm test` → pass; Smoke check clean; `wc -l` over `src/server/**/*.ts public/js/**/*.js` shows nothing over 400 except `assets/icons.js`.
- [ ] **Step 3:** Commit `docs: comments say why, one header line per file`.
- [ ] **Step 4:** Ask the user to open the deck on the real iPhone (it reloads on the new daemon build once the launchd daemon is restarted: `launchctl kickstart -k gui/$(id -u)/com.phonebox.daemon`) and check each screen in light and dark; watch `data/daemon.log` for `[vp] err` meanwhile.
