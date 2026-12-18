# Codebase cleanup: folders, constants, imports, comments

## Why

The code works, but it no longer reads like a codebase that follows a standard. `src/server/index.ts` does config, auth, parsing
and HTTP in one file; helpers are copied between modules; tunables sit at the top of whichever file first needed them. The
frontend is worse: `public/index.html` is 2132 lines, about 1540 of them inline script and 470 inline CSS, and the side scripts
(`bento.js`, `pace.js`, `battery.js`, `claude.js`) share state through page globals with no imports at all.

The user wants the whole project, server and frontend, brought to a clean, conventional shape: clear folders, constants and
enumerations in known places, explicit imports, and clean comments.

## Goals

- Clear folder layout on both sides, one responsibility per file, files well under 400 lines (the 82 KB icon data aside).
- Constants and enumerations gathered in named places, not scattered.
- Every dependency between files is an explicit `import`; no file relies on a page global another file set.
- Comments follow one rule (below) across the codebase.
- `npm test` green after every step; tests move with the code they test.

## Non-goals

- No behaviour or visual change. The phone must look and act exactly as it does today.
- No build step, no bundler, no new dependency (the user picked approach A).
- No change to `ios/` beyond what the native contract needs (nothing, see Constraints), and no change to `docs/mockups/`.
- No new features, no lint/format tooling.

## Anti-goals

- A "clean" tree that breaks the installed launchd job or the Claude Code hook already on the user's Mac.
- Hiding the old globals behind `Object.assign(window, …)`: that keeps the coupling and only moves it.

## Constraints

- **Node 24 runs `.ts` directly with type stripping.** Only erasable syntax works: TypeScript `enum`, `namespace` and
  parameter properties do not. Enumerations are therefore written as `as const` objects plus a derived union type:
  ```ts
  export const RISK = { DANGER: 'danger', NETWORK: 'network', WRITE: 'write', READ: 'read', EXEC: 'exec' } as const;
  export type Risk = (typeof RISK)[keyof typeof RISK];
  ```
  String values stay exactly as they are today, since they cross the wire to the phone.
- **Entry path is load-bearing.** The installed launchd plist runs `src/server/index.ts`, and `package.json` scripts run
  `src/server/install-hook.ts` and `src/server/autostart.ts`. `src/server/index.ts` stays the entry point (it becomes a thin
  file that loads config and starts the server). The two scripts may move into `src/server/scripts/` only if `package.json`
  is updated in the same commit; the plist and hook do not reference them.
- `mac.ts` builds `src/server/mac-helper.swift` to `bin/mac-helper` by path; if the Swift file moves, that path moves with it.
- **Native contract.** `ios/PhoneBox/App.swift` calls `window.pbBattery?.({level, state})`. That one global stays, set
  explicitly in the entry module. `window.MAC_TZ` is page-internal and becomes a value in the state module.
- **iPhone X, iOS 16 Safari/WKWebView.** Native ES modules are supported; import maps are not (16.4+ only), so imports use
  relative paths (`./core/state.js`).
- The phone is on slow Wi-Fi. Static files are already gzipped and revalidated with Last-Modified/304, and the page reloads
  when the daemon's `BUILD` changes, so more files cost 304s, not full downloads. A module graph still loads in
  depth-ordered waves, so keep imports shallow (`main.js` → screens/widgets → core) and list every module in
  `<link rel="modulepreload">` in `index.html` so they all start in the first wave. (Builder's call, marked as such.)
- Tailwind's play runtime (`/vendor/tailwind.js`) stays a classic script and keeps scanning the markup; class names generated
  inside JS templates keep working because it observes the DOM.

## Approaches

- **A. No build step (picked).** `as const` enumerations on the server; native browser ES modules on the frontend. Keeps the
  project's zero-dependency, edit-and-the-phone-reloads loop. Cost: frontend stays plain JS.
- **B. Add a build (esbuild/tsc).** Real `enum`, TypeScript on the frontend. Cost: first dependency and `node_modules`, a
  build before `start`, and the launchd job would have to run built output. Rejected: works against why the project is
  built the way it is.

## Target layout

### Server

```
src/server/
  index.ts              entry: read config/deck.json + token, call createCockpit, listen (thin)
  app.ts                createCockpit: routes, SSE, polling wiring
  static.ts             static file serving (MIME, gzip, Last-Modified)
  config.ts             DeckConfig type, config loading, loadToken, tokenMatches
  commands.ts           Cmd union, parseCmd, parseBattery, Battery
  constants.ts          cross-cutting tunables: body limits, timeouts, poll intervals, paths, LOOPBACK
  lib/guards.ts         obj / str / num / stringMap, the one shared copy
  approvals/            queue.ts (ApprovalQueue, hookOutput), risk.ts (riskOf + patterns), cards.ts (describe/diff/questions)
  quota/                claude.ts, antigravity.ts, types.ts
  mac/                  bridge.ts (MacBridge), parse.ts (lsappinfo/volume/media parsers), helper.swift
  scripts/              install-hook.ts, autostart.ts
```

Rule for constants: a value that is a tunable (limit, timeout, interval, path, URL) goes to `constants.ts`; a table that *is*
the logic (risk regexes, player list) stays next to the code that uses it, but at the top of that file, named in
`UPPER_SNAKE_CASE`. Enumerations (`RISK`, `KIND`, `BATTERY_STATE`, command `type`s, media verbs) are `as const` objects next
to the types they define.

### Frontend

```
public/
  index.html            markup only; <script src="/vendor/tailwind.js">, <link>s, <script type="module" src="/js/main.js">
  battery-setup.html    unchanged
  css/cockpit.css       moved from public/cockpit.css
  css/page.css          the former inline <style> block
  vendor/tailwind.js    unchanged
  js/
    main.js             boot: loadDeck, connect, fitKiosk, tick loop, action dispatcher, window.pbBattery
    core/state.js       the single state object (+ MAC_TZ), exported
    core/constants.js   page tunables and enumerations (modes, themes, KEYS_PER_PAGE, DESIGN_H, THERMAL…)
    core/dom.js         esc, withAlpha, small DOM helpers
    core/api.js         token, api(), SSE connect, applyMac/applyQuota/applyPrompts, logging to the Mac
    core/time.js        clock parts, mmss, countdown/reset formatters
    core/actions.js     the action registry used by event delegation
    assets/icons.js     REAL_ICONS (the 82 KB data-URI map), export only
    screens/            apps.js, macros.js, quota.js, standby.js, console.js, done.js, prompts.js (from claude.js)
    widgets/            bento.js, pace.js, battery.js, rail.js, scrub.js, pager.js, hud.js, kiosk.js
```

Pure logic (`pace`, `battery` estimates, formatters) lives in modules that touch no DOM at import time, so tests can
`import` them directly instead of running them in a `vm` sandbox.

### Inline handlers → event delegation

About 70 inline `on…="fn(…)"` attributes (in `index.html` and in HTML strings the screens render) call page globals. ES
modules have no globals, so each becomes `data-action="name"` plus `data-*` arguments, handled by one listener per event type
on `document` that looks the name up in `core/actions.js`. Events that do not bubble (`scroll`) use a capture listener.
Pointer gestures (scrub, rail, key sheen) keep their current down/move/up semantics.

## Comment rule

- English (the repo's existing language).
- Every file opens with one line saying what it is for (the current convention, kept).
- Comments say *why*: constraints, device quirks, protocol facts. Delete comments that restate the code, section banners
  (`// ===== … =====`), and commented-out code.
- JSDoc only on exported functions whose contract is not obvious from name and types.
- `shortcut:` notes that record a known limit are kept.

## Verification

- `npm test` passes after each step; `pace`/`battery` tests switch from `vm` to `import`.
- `grep -E 'on[a-z]+="' public` finds nothing; no page-defined globals are read or written except `pbBattery`, set in
  `main.js` (browser APIs such as `window.visualViewport` and `window.orientation` are fine).
- The page loads on the real iPhone in light and dark, every screen, with no errors in the daemon log (the page already
  forwards its errors there).
- `npm run start` from the existing launchd job still works without reinstalling it.

## Order of work

1. Server: shared guards and constants, split `index.ts`, folders, enumerations, tests follow.
2. Frontend: extract CSS and icons, then the pure modules (pace, battery, formatters) with their tests, then screens and
   widgets, then switch handlers to delegation, last the module entry.
3. Comment pass over both.

Each step is its own commit and leaves the app working.

## Left to the builder

- Exact file boundaries inside `screens/` and `widgets/` where a function sits between two.
- Names of `data-action` values and the shape of the action registry.
- Whether `REAL_ICONS` becomes a module (default) or separate image files, as long as nothing visible changes.
