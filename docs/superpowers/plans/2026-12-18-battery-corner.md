# iPhone Battery Corner Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show the iPhone's battery under the rail clock on every screen. Add a charging sweep, unplug and low-battery HUD
warnings, and a tap-to-peek card.

**Architecture:**
- The native shell reads `UIDevice` battery and calls `window.pbBattery({level, state})` in its page.
- A new plain script `public/battery.js` (loaded like `pace.js`) holds the pure logic and the markup.
- `index.html` wires it into `renderConsole`, the HUD and a peek card.
- No daemon or server change.

**Tech Stack:** Vanilla JS + Tailwind CDN page, `public/cockpit.css`, Node 24 `node:test` with `vm`, Swift/UIKit WKWebView,
xcodegen + xcodebuild.

**Spec:** `docs/superpowers/specs/2026-12-18-battery-corner-design.md` (mock: `docs/mockups/iphone-x-v15-battery.html`)

## Global Constraints

- Colours:
  - charging/full: green `#10b981` with a bolt
  - under 20%: amber `#f59e0b`
  - under 10% and unplugged: red `#ef4444`
  - otherwise: ink colour
- No data (Safari, an old app build, level < 0, state `unknown`): the rail keeps today's green dot. Never show a guessed
  number.
- The levels arrive in 5% steps on iOS 16. Never assume 1% steps.
- HUD copy (exact):
  - `iPhone đã rút sạc · 78%`
  - `Pin 20% · cắm sạc iPhone`
  - `Pin 10% · cắm sạc iPhone`
- Peek copy (exact):
  - cap `iPhone · đang sạc` / `iPhone · rút sạc` / `iPhone · đầy pin`
  - line `Đầy sau ~35 phút` / `Còn ~40 phút` / `Còn khoảng 3 giờ` / `đang tính…` / `Đã sạc đầy`
- The sweep animation is off under `prefers-reduced-motion: reduce`. It stops when `state === 'full'` or `level === 100`.
- Functions that tests read from `battery.js` must be `function` declarations. Top-level `const`s are invisible through
  `vm`.

## Review Focus

- **First report after a page load while already unplugged must not toast "đã rút sạc".** Only a real
  charging/full → unplugged transition toasts. Test in Task 1.
- **One report jumping past both marks (25 → 5 after a stall) shows one toast, the 10% one.** Both marks are then disarmed.
  Test in Task 1.
- **Marks re-arm only after charging back above them.** Bobbing 20 → 25 → 20 while unplugged must not toast twice.
  Test in Task 1.
- **The rail is rebuilt by `renderConsole` on every mode switch and theme toggle.** The battery must survive that, and an
  open peek must not be destroyed by it: the peek lives outside `#left-console`. Checked in Task 2's headless step.
- **No estimate from a single sample or a zero level change.** Return `null` and show `đang tính…`. Test in Task 1.

---

### Task 1: Pure battery logic

**Files:**
- Create: `public/battery.js`
- Test: `tests/battery.test.ts`

**Interfaces:**
- Produces:
  - `batteryTone(b: {level:number,state:string}) -> 'charging'|'low'|'warn'|'ok'`
    - `charging` for state `charging`/`full`
    - `low` for level < 10 and unplugged
    - `warn` for level < 20
    - otherwise `ok`
  - `batteryAlerts(prev: Batt|null, next: Batt, armed: {20:boolean,10:boolean}) -> {msg: string|null, armed}`
    - Returns a new `armed` object and never mutates the input.
    - Unplug toast: only when `prev` exists, `prev.state !== 'unplugged'` and `next.state === 'unplugged'`.
    - Low toast: when unplugged and `next.level <= mark` and that mark is armed. The lowest crossed mark wins, and every
      crossed mark is disarmed.
    - A mark re-arms when `next.level > mark` while state is not `unplugged`.
    - If the unplug and low toasts coincide, the low message wins.
  - `batteryEstimate(samples: {t:number,level:number}[], state: string) -> number|null`
    - Minutes left: to 100 when charging, to 0 when unplugged.
    - Uses the first and last sample.
    - `null` when there are fewer than 2 samples, the level change is 0 or has the wrong sign, or state is `full`.
  - `batteryEstimateText(min: number|null, state: string) -> string`
    - `full` → `Đã sạc đầy`
    - `null` → `đang tính…`
    - under 60 min: round to 5, minimum 5. Charging → `Đầy sau ~35 phút`, unplugged → `Còn ~40 phút`.
    - else round to whole hours. Charging → `Đầy sau khoảng 2 giờ`, unplugged → `Còn khoảng 3 giờ`.

- [ ] **Step 1: Write the failing tests in `tests/battery.test.ts`**
  - Load the script the same way `tests/pace.test.ts` does: `vm.runInNewContext(fs.readFileSync('public/battery.js', 'utf8'), ctx)`.
  - Assertions:
    - `batteryTone({level:64,state:'charging'})==='charging'`
    - `batteryTone({level:100,state:'full'})==='charging'`
    - `batteryTone({level:15,state:'unplugged'})==='warn'`
    - `batteryTone({level:5,state:'unplugged'})==='low'`
    - `batteryTone({level:5,state:'charging'})==='charging'`
    - `batteryTone({level:78,state:'unplugged'})==='ok'`
    - first report: `batteryAlerts(null,{level:78,state:'unplugged'},{20:true,10:true}).msg===null`
    - unplug: prev `{78,'charging'}` → next `{78,'unplugged'}` gives `msg==='iPhone đã rút sạc · 78%'`
    - jump: prev `{25,'unplugged'}` → next `{5,'unplugged'}` gives `msg==='Pin 10% · cắm sạc iPhone'` and
      `armed` deep-equals `{20:false,10:false}`
    - bob: with `armed {20:false,10:true}`, prev `{25,'unplugged'}` → next `{20,'unplugged'}` gives `msg===null`
    - re-arm: with `armed {20:false,10:true}`, next `{25,'charging'}` gives `armed[20]===true`
    - no mutation: the `armed` object passed in is unchanged after the call
    - estimate, charging: `batteryEstimate([{t:0,level:60},{t:10*6e4,level:70}],'charging')===30`
    - estimate, unplugged: `batteryEstimate([{t:0,level:80},{t:60*6e4,level:60}],'unplugged')===180`
    - `batteryEstimate([{t:0,level:80}],'unplugged')===null`
    - `batteryEstimate([{t:0,level:80},{t:6e5,level:80}],'unplugged')===null`
    - `batteryEstimate([{t:0,level:80},{t:6e5,level:85}],'unplugged')===null` (wrong sign)
    - `batteryEstimateText(33,'charging')==='Đầy sau ~35 phút'`
    - `batteryEstimateText(2,'unplugged')==='Còn ~5 phút'`
    - `batteryEstimateText(180,'unplugged')==='Còn khoảng 3 giờ'`
    - `batteryEstimateText(null,'charging')==='đang tính…'`
    - `batteryEstimateText(null,'full')==='Đã sạc đầy'`

- [ ] **Step 2: Run to verify it fails**
  - Run: `node --test tests/battery.test.ts`
  - Expected: FAIL (ENOENT on `public/battery.js`).

- [ ] **Step 3: Implement the four functions in `public/battery.js`**
  - Start the file with a header comment in the style of `pace.js`.
  - `batteryAlerts` checks marks in the order `[10, 20]` so the lowest crossed mark wins.

- [ ] **Step 4: Run tests**
  - Run: `npm test`
  - Expected: all pass (47 existing + new).

- [ ] **Step 5: Commit**
  - `git add public/battery.js tests/battery.test.ts && git commit -m "feat: battery tone, alerts and estimate logic"`

### Task 2: Battery in the rail, HUD warnings, peek card (page side)

**Files:**
- Modify: `public/battery.js` (add markup helpers and the `pbBattery` entry point)
- Modify: `public/index.html`
  - script tag next to `/pace.js` (line 14)
  - the `renderConsole` compact clock block (~line 975) and expanded block (~line 1030)
  - the `state` object (~line 600)
  - a `#batt-peek` element next to `#hud` (~line 542)
- Modify: `public/cockpit.css` (append a `.batt*` block)

**Interfaces:**
- Consumes: Task 1 functions.
- Produces:
  - `batteryGlyph(b: Batt|null, size: 'rail'|'line') -> string`
    - Returns HTML. Null `b` returns today's green-dot span, so callers drop it in place of the dot.
  - `window.pbBattery({level, state})` (entry point for the app). It:
    - validates: `level` must be a number in 0..100 and `state` one of `unplugged|charging|full`; otherwise it ignores the
      call
    - sets `state.battery`
    - appends to `state.batterySamples`, resetting them when the state changes
    - runs `batteryAlerts` and calls `flashHud(msg, colour, null)` when there is a message
    - re-renders only the console (`renderConsole()`)
  - `toggleBatteryPeek()`: called by the glyph's click. It fills `#batt-peek`, shows it, and auto-hides it after 2000 ms.
    A second tap hides it.

- [ ] **Step 1: Load design context.** Invoke `impeccable:impeccable`. Then read
  `reference/craft-floor.md`. Use the mock as the approved comp and the existing Bento tokens (`--ink-*`, `--pace-*`) as
  the system.

- [ ] **Step 2: Implement.**
  - `state.battery = null`, `state.batterySamples = []`, `state.batteryArmed = {20:true,10:true}`.
  - Both rails render `batteryGlyph(state.battery, 'rail'|'line')` where the green dot is. The expanded rail keeps
    "MacBook Pro" after the glyph.
  - The glyph is a `<button>` with `aria-label="iPhone pin 78%, đang sạc"`, and the hit area is at least 32 px tall.
  - The sweep is CSS only.
  - The peek card follows the mock: letterspaced cap, thin numeral, 20 ticks, estimate line. It is positioned from the
    glyph's `getBoundingClientRect()`.

- [ ] **Step 3: Headless check** with the scratchpad CDP pattern (`qov.mjs`: safe-probe insets `0 44px 21px 44px`, heights
  375 and 331).
  - Call `pbBattery({level:64,state:'charging'})`, then `{78,'unplugged'}`, then `{10,'unplugged'}`.
  - Screenshot light/dark × compact/expanded rail.
  - Run `overflow.js`: expect no hits.
  - Switch modes with the peek open: the peek must stay until its timer ends.
  - With no `pbBattery` call: the green dot is present.

- [ ] **Step 4: Polish pass** with impeccable `polish` on the battery pieces only. Compare against the mock. Fix what the
  screenshots show. Run the tests again: `npm test`, all pass.

- [ ] **Step 5: Commit, then restart the daemon** (`launchctl kickstart -k gui/$UID/com.phonebox.daemon`)
  - `git add public/battery.js public/index.html public/cockpit.css && git commit -m "feat: iPhone battery under the rail clock, charging sweep, unplug warnings, tap card"`

### Task 3: Native shell reports the battery

**Files:**
- Modify: `ios/PhoneBox/App.swift` (`DeckViewController`)

**Interfaces:**
- Consumes: `window.pbBattery` from Task 2.
- Produces: calls `window.pbBattery?.({level: Int, state: String})`
  - after each page `didFinish`
  - on `UIDevice.batteryLevelDidChangeNotification` and `batteryStateDidChangeNotification`

- [ ] **Step 1: Implement**
  - In `viewDidLoad`: set `UIDevice.current.isBatteryMonitoringEnabled = true` and add the two observers.
  - Add `private func reportBattery()`:
    - level = `Int((UIDevice.current.batteryLevel * 100).rounded())`
    - state maps `.unplugged/.charging/.full`; `.unknown` or level < 0 returns without calling.
  - Call it from the observers and from `webView(_:didFinish:)` (the controller is already the navigation delegate).

- [ ] **Step 2: Build**
  - Run from `ios/`: `xcodebuild -project PhoneBox.xcodeproj -scheme PhoneBox -destination 'generic/platform=iOS' -allowProvisioningUpdates build`
  - Expected: `** BUILD SUCCEEDED **`.

- [ ] **Step 3: Install on the phone**
  - Run: `xcrun devicectl list devices`, then `xcrun devicectl device install app --device <id> <path to PhoneBox.app>`.
  - If the phone is not reachable, stop and ask the user to plug it in or install from Xcode.
  - Confirm on the device via the daemon log: add `bat:<level>/<state>` to the existing quota `[vp]` report, or check a
    screenshot from the user.

- [ ] **Step 4: Commit**
  - `ios/` is untracked today. Ask the user before adding the whole folder. Commit only `ios/PhoneBox/App.swift` if they
    prefer.
  - `git commit -m "feat: iOS shell reports battery level and charging state to the deck"`
