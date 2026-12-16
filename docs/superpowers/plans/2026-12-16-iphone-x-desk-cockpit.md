> **Superseded (2026-12-16).** This plan was replaced before implementation. What was actually built is described in `docs/superpowers/specs/2026-12-16-iphone-x-desk-cockpit-design.md` (as-built spec, §4 explains why).

# PhoneBox Mac (iPhone X Stream Deck + & AI Desk Cockpit) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a zero-dependency Node.js 24 TypeScript macOS daemon and an offline-ready, full-screen iOS 16.7 Safari PWA faithful to Locked Mockup V.10 (`docs/mockups/iphone-x-streamdeck-v10.html`) that turns a spare iPhone X into a Wi-Fi Stream Deck +, Mac telemetry controller, Antigravity & Claude quota monitor, Claude Code CLI touch-approval pad, and 3-face StandBy desk display.

**Architecture:** A single lightweight Node.js 24 daemon (`http://0.0.0.0:8788`) serves pre-bundled static 3D WebP icons (`public/icons/`), a zero-CDN Safari 16.7 PWA (`public/`), a `/setup` QR-pairing & quota quick-sync companion page, REST endpoints (`/api/*`), and an RFC 6455 WebSocket bus (`/ws`). Injectable macOS native bridges (`open`, `osascript`, `ipconfig`, `screencapture`, `lsof`, and `DisplayServices`) sync live app/audio/brightness/media/quota state in real time without scanning `/Applications`.

**Tech Stack:** Node.js `v24.22+` (native TypeScript execution, `node:http`, `node:crypto`, `node:child_process`, `node:test`, `node:assert/strict`), Vanilla ES2022 + Semantic Hardware-Token CSS (Safari 16.7 compatible), macOS `osascript` / `open` / `sips` / `DisplayServices`.

**Spec:** `docs/superpowers/specs/2026-12-16-iphone-x-desk-cockpit-design.md` (visual lock: `docs/mockups/iphone-x-streamdeck-v10.html`)

## Global Constraints

- Runtime floor: Node.js `>=24.0.0` running `.ts` files natively (`node src/server/index.ts` and `node --test tests/*.test.ts`) with **zero** runtime `npm` dependencies so startup is `<100ms` and offline LAN operation works 100%.
- Browser compatibility floor: **iOS 16.7 Safari / WebKit** on iPhone X (`812 × 375 pt` landscape, `viewport-fit=cover`, `apple-mobile-web-app-capable="yes"`, no external CDN scripts or CSS so it loads even on isolated Wi-Fi/Hotspot).
- Icon asset rule: **Never** scan `/Applications/*.app` `.icns` bundles at runtime; serve static pre-bundled 3D WebP icons from `public/icons/*.webp` unpacked once from `docs/mockups/iphone-x-streamdeck-v10.html` (or custom URLs/files configured in `config/deck.json`).
- Locked V.10 UI rules: True native **Light Mode** and **Dark Mode** tokens; **zero chevron icon** (`«` / `»`) in the sidebar (touching the clock/header or empty rail zone, or swiping horizontally, toggles `154px ⇄ 58px`); `1:1` full-bleed 3D keys with **no text labels underneath**; 4-bay `System Strip` strictly shows `Wi-Fi / System / AirPods / Display` (no AI metrics in the bottom strip); minimum `12px` typography with zero wrapping collisions.
- OLED protection: Continuous subtle `±2px` slow pixel-shift cycle (60s step) plus `620nm Night Red` pure-black `#000000` mode in `StandBy`.

## Review Focus

1. **Claude Code CLI runs while iPhone X is asleep or disconnected (0 active WebSocket clients):** `POST /api/hooks/claude-permission` returns `{ decision: "fallback" }` immediately (`<50ms`) instead of blocking the user's terminal for 120 seconds (tested in Task 5).
2. **Coalesced TCP WebSocket frames during rapid 60fps volume/brightness slider scrubbing:** The server WebSocket parser decodes multiple back-to-back masked client frames arriving in a single `Buffer` chunk without dropping trailing commands (tested in Task 2).
3. **Microphone mute -> unmute cycle (`act-mic`):** Unmuting restores the user's last non-zero input volume (e.g. `75%`) rather than getting stuck at `0%` if polled while muted or jumping to `100%` (tested in Task 3).
4. **Unsupported external display or sandboxed environment where `DisplayServices` brightness read/write fails:** `BrightnessBridge` catches the error, preserves the cached brightness value without crashing the daemon, and reports `{ ok: false }` gracefully (tested in Task 3).
5. **Elapsed `resetsAt` timestamp (`now > resetsAt`) or partial JSON `POST /api/quota` payload:** Countdown formatting renders `"Resetting soon"` instead of negative durations (`"-1h"`), and partial quota updates merge cleanly without erasing sibling buckets or accounts (tested in Task 1 & Task 4).

---

## File Map

- `package.json` — ESM package manifest (`"type": "module"`), `start`, `dev`, `test`, and `unpack-icons` scripts.
- `scripts/unpack-v10-icons.ts` — Extracts all 22 base64 WebP icons from `docs/mockups/iphone-x-streamdeck-v10.html` into `public/icons/<id>.webp` and creates `public/icons/apple-touch-icon.png`.
- `config/deck.json` — Declarative `macApps` (`4×2`), `actionKeys` (`4×2`), `agenda` items, and server port (`8788`).
- `data/quota.json` — Persistent `Antigravity` + multi-account `Claude` quota store.
- `src/shared/types.ts` — All shared TypeScript data structures and WebSocket message unions.
- `src/server/config-store.ts` — Atomic JSON reader/writer for `deck.json` & `quota.json`, reset countdown formatter, and critical badge calculator.
- `src/server/ws-protocol.ts` — RFC 6455 WebSocket upgrade, multi-frame stream decoder, frame encoder, and `WsHub` client broadcaster.
- `src/server/qr-svg.ts` — Pure-TypeScript QR Code SVG generator (`renderQrSvg`) for iPhone X camera pairing on `/setup`.
- `src/server/bridges/exec-runner.ts` — Injectable `CommandRunner` wrapper around `execFile` with timeout and safe error capture.
- `src/server/bridges/mac-system.ts` — `AppLauncher`, `AudioMicBridge`, `BrightnessBridge`, `TelemetryBridge`, and `ActionExecutor`.
- `src/server/bridges/mac-media.ts` — `MediaBridge` for `Spotify` / `Music` status and playback control (`StandBy -> Vinyl`).
- `src/server/quota-service.ts` — `QuotaService` managing partial updates, Claude account cycling, live countdown hydration, and optional Claude OAuth usage refresh.
- `src/server/claude-hook-queue.ts` — `ClaudeHookQueue` coordinating pending `PreToolUse` CLI approvals across WebSocket clients with instant 0-client fallback and timeout.
- `src/server/http-server.ts` — `createCockpitServer` wiring static assets, REST API, `/setup` HTML companion page, and `/ws` command dispatch.
- `src/server/index.ts` — CLI entrypoint starting the daemon on `0.0.0.0:8788` and printing LAN URLs.
- `bin/claude-permission-hook.mjs` — Standalone Claude Code `PreToolUse` hook script posting to `http://127.0.0.1:8788/api/hooks/claude-permission`.
- `public/manifest.webmanifest`, `public/index.html`, `public/styles.css`, `public/app.js` — Offline-ready iOS 16.7 Full-Screen PWA implementing Locked V.10.
- `tests/*.test.ts` — Automated unit and integration tests executed via `node --test`.

---

### Task 1: Bootstrap, Static 3D Icon Unpacker, Shared Contracts & Config Store

**Files:**
- Create: `package.json`
- Create: `src/shared/types.ts`
- Create: `scripts/unpack-v10-icons.ts`
- Create: `config/deck.json`
- Create: `data/quota.json`
- Create: `src/server/config-store.ts`
- Test: `tests/config-store.test.ts`

**Interfaces:**
- Consumes: `docs/mockups/iphone-x-streamdeck-v10.html` (contains `const REAL_ICONS = {...};` with 22 WebP data URIs).
- Produces:
  - `src/shared/types.ts` (exact shared contract consumed verbatim by Tasks 2–7):
    ```typescript
    export interface MacAppConfig {
      id: string;
      name: string;
      appNames: string[];
      icon: string;
      glow: string;
      glowSoft: string;
    }

    export type ActionKind =
      | 'switch-claude'
      | 'shell'
      | 'audio-route'
      | 'kill-port'
      | 'split-workspace'
      | 'screenshot'
      | 'toggle-mic'
      | 'toggle-cam';

    export interface ActionKeyConfig {
      id: string;
      name: string;
      kind: ActionKind;
      icon: string;
      glow: string;
      glowSoft: string;
      command?: string;
      port?: number;
      toastMessage: string;
    }

    export interface AgendaItem {
      title: string;
      time: string;
      accent?: boolean;
    }

    export interface DeckConfig {
      port: number;
      hostLabel: string;
      weatherTempC: number;
      displayKelvin: string;
      macApps: MacAppConfig[];
      actionKeys: ActionKeyConfig[];
      agenda: AgendaItem[];
    }

    export interface AntigravityRow {
      label: string;
      resetsAt: string;
      left: number;
      gated: boolean;
      gatedLabel?: string;
    }

    export interface AntigravityBucketGroup {
      group: string;
      rows: AntigravityRow[];
    }

    export interface ClaudeAccountQuota {
      signIn: string;
      email: string;
      org: string;
      plan: string;
      sessionUsed: number;
      sessionResetsAt: string;
      weeklyUsed: number;
      weeklyResetsAt: string;
      fableUsed: number;
      fableResetsAt: string;
    }

    export interface QuotaSnapshot {
      antigravity: {
        model: string;
        buckets: AntigravityBucketGroup[];
      };
      activeClaudeIdx: number;
      claudeAccounts: ClaudeAccountQuota[];
    }

    export interface HydratedQuotaState {
      antigravity: {
        model: string;
        capHits: number;
        buckets: Array<{
          group: string;
          rows: Array<{ label: string; reset: string; left: number; gated: boolean }>;
        }>;
      };
      activeClaudeIdx: number;
      claudeAccounts: Array<{
        signIn: string;
        email: string;
        org: string;
        plan: string;
        sessionUsed: number;
        sessionReset: string;
        weeklyUsed: number;
        weeklyReset: string;
        fableUsed: number;
        fableReset: string;
      }>;
      badge: { text: string; alert: boolean };
    }

    export interface SystemTelemetry {
      wifiBand: string;
      lanIp: string;
      lanIpShort: string;
      wifiPct: number;
      cpuLoad: number;
      tempC: number;
      audioLabel: string;
      volume: number;
      brightness: number;
      displayKelvin: string;
      micMuted: boolean;
      camOn: boolean;
    }

    export interface MediaState {
      player: 'Spotify' | 'Music' | 'Idle';
      playing: boolean;
      title: string;
      artist: string;
      timeLabel: string;
      pct: number;
      color: string;
    }

    export interface CliPromptPayload {
      id: string;
      command: string;
      cwd: string;
      account: string;
      createdAt: number;
    }

    export interface FullCockpitState {
      hostLabel: string;
      weatherTempC: number;
      macApps: Array<MacAppConfig & { running: boolean }>;
      frontAppId: string | null;
      actionKeys: ActionKeyConfig[];
      agenda: AgendaItem[];
      telemetry: SystemTelemetry;
      media: MediaState;
      quota: HydratedQuotaState;
      cliPrompt: CliPromptPayload | null;
    }

    export type ClientToServerMessage =
      | { type: 'ping' }
      | { type: 'tap_app'; id: string }
      | { type: 'tap_action'; id: string }
      | { type: 'set_volume'; value: number }
      | { type: 'set_brightness'; value: number }
      | { type: 'cycle_claude' }
      | { type: 'media_cmd'; cmd: 'toggle' | 'next' | 'prev' }
      | { type: 'resolve_cli_prompt'; id: string; decision: 'approve' | 'deny' }
      | { type: 'copy_ip' };

    export type ServerToClientMessage =
      | { type: 'pong' }
      | { type: 'full_state'; state: FullCockpitState }
      | { type: 'state_patch'; patch: Partial<FullCockpitState> }
      | { type: 'cli_prompt'; prompt: CliPromptPayload | null }
      | { type: 'toast'; message: string; color: string; icon?: string };
    ```
  - `src/server/config-store.ts`:
    - `formatResetCountdown(resetsAtIso: string, nowMs?: number): string`
    - `computeLowestQuotaBadge(quota: QuotaSnapshot): { text: string; alert: boolean }`
    - `hydrateQuotaSnapshot(quota: QuotaSnapshot, nowMs?: number): HydratedQuotaState`
    - `ConfigStore` class with `loadDeckConfig(): Promise<DeckConfig>`, `saveDeckConfig(next: DeckConfig): Promise<void>`, `loadQuota(): Promise<QuotaSnapshot>`, `saveQuota(next: QuotaSnapshot): Promise<void>`.
  - `scripts/unpack-v10-icons.ts`: `unpackIconsFromMockup(mockupPath: string, outDir: string): Promise<string[]>`.

- [ ] **Step 1: Create `package.json` and `src/shared/types.ts`, then write failing tests in `tests/config-store.test.ts`**

Create `package.json` (`"type": "module"`, scripts: `"test": "node --test tests/*.test.ts"`, `"start": "node src/server/index.ts"`, `"unpack-icons": "node scripts/unpack-v10-icons.ts"`).

In `tests/config-store.test.ts`, assert:
```typescript
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { formatResetCountdown, computeLowestQuotaBadge, ConfigStore } from '../src/server/config-store.ts';
import { unpackIconsFromMockup } from '../scripts/unpack-v10-icons.ts';

test('formatResetCountdown formats future durations and handles elapsed timestamps without negatives', () => {
  const now = Date.parse('2026-12-16T05:00:00Z');
  assert.equal(formatResetCountdown('2026-12-17T10:00:00Z', now), 'Resets in 1d 5h');
  assert.equal(formatResetCountdown('2026-12-16T08:24:00Z', now), 'Resets in 3h 24m');
  assert.equal(formatResetCountdown('2026-12-16T04:50:00Z', now), 'Resetting soon');
});

test('computeLowestQuotaBadge ignores weekly-gated 5h buckets and flags <=15% as alert', async () => {
  const store = new ConfigStore(
    path.resolve('config/deck.json'),
    path.resolve('data/quota.json')
  );
  const quota = await store.loadQuota();
  // Gemini weekly is 10%, Claude&GPT weekly is 0% -> non-zero active warning or 0% cap alert
  const badge = computeLowestQuotaBadge(quota);
  assert.equal(badge.alert, true);
  assert.match(badge.text, /^\d+%$/);
});

test('unpackIconsFromMockup writes all 22 static WebP icons without scanning /Applications', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pb-icons-'));
  const written = await unpackIconsFromMockup(
    path.resolve('docs/mockups/iphone-x-streamdeck-v10.html'),
    tmpDir
  );
  assert.equal(written.length, 22);
  const stat = await fs.stat(path.join(tmpDir, 'antigravity.webp'));
  assert.ok(stat.size > 500);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test`
Expected: FAIL (`Cannot find module '../src/server/config-store.ts'`).

- [ ] **Step 3: Implement `scripts/unpack-v10-icons.ts`, `config/deck.json`, `data/quota.json`, and `src/server/config-store.ts`**

- Seed `config/deck.json` with the exact 8 `macApps` (`antigravity`, `claude`, `vscode`, `iterm`, `chrome`, `docker`, `spotify`, `tableplus`, including `appNames` array e.g. `["Antigravity", "Antigravity IDE"]` and `icon: "/icons/<id>.webp"`), the 8 `actionKeys` (`act-claude`, `act-test`, `act-wave`, `act-kill`, `act-space`, `act-shot`, `act-mic`, `act-cam`), and default `agenda` items (`Sprint Sync 10:00`, `Techzen Review 14:30`).
- Seed `data/quota.json` with the V.10 `Antigravity` (`Gemini 4 Carbon`, `Gemini Models` Weekly 10% / 5h 99%, `Claude & GPT models` Weekly 0% / 5h 100% `gated: true`) and `Claude` (`backoffice@techzen.vn` `Claude Team` + `personal@studio.vn` `Claude Pro`).
- Run `npm run unpack-icons` so `public/icons/*.webp` (all 22 icons) and `public/icons/apple-touch-icon.png` (converted from `nav_apps.webp` via `/usr/bin/sips -s format png -z 180 180` when `sips` is available) are generated and tracked in `public/icons/`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test`
Expected: PASS (3/3 tests passing, 22 `.webp` files in `public/icons/`).

- [ ] **Step 5: Commit**

```bash
git add package.json src/shared/types.ts scripts/unpack-v10-icons.ts config/deck.json data/quota.json src/server/config-store.ts public/icons/ tests/config-store.test.ts
git commit -m "feat: add shared contracts, static 3D icon pack, and atomic config store"
```

---

### Task 2: Zero-Dependency RFC 6455 WebSocket Hub & Pure-TS QR SVG Generator

**Files:**
- Create: `src/server/ws-protocol.ts`
- Create: `src/server/qr-svg.ts`
- Test: `tests/ws-protocol.test.ts`

**Interfaces:**
- Consumes: `ClientToServerMessage`, `ServerToClientMessage` from `src/shared/types.ts`.
- Produces:
  - `src/server/ws-protocol.ts`:
    - `computeAcceptKey(secWebSocketKey: string): string`
    - `encodeWsTextFrame(text: string): Buffer`
    - `WsFrameDecoder` class with `push(chunk: Buffer): Array<{ opcode: number; payload: Buffer }>`
    - `WsHub` class with `handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void`, `broadcast(msg: ServerToClientMessage): void`, `clientCount(): number`, `onMessage(cb: (msg: ClientToServerMessage, send: (reply: ServerToClientMessage) => void) => void): void`, `closeAll(): void`.
  - `src/server/qr-svg.ts`:
    - `renderQrSvg(text: string, sizePx?: number): string` (returns self-contained `<svg ...>` encoding `text` in QR Byte mode with ECC Level L/M for URLs up to 78 chars).

- [ ] **Step 1: Write failing tests in `tests/ws-protocol.test.ts` covering coalesced TCP frames, real Node `WebSocket` round-trip, and QR SVG generation**

```typescript
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { WsFrameDecoder, WsHub } from '../src/server/ws-protocol.ts';
import { renderQrSvg } from '../src/server/qr-svg.ts';

function makeMaskedClientTextFrame(text: string): Buffer {
  const payload = Buffer.from(text, 'utf8');
  const mask = crypto.randomBytes(4);
  const header = Buffer.from([0x81, 0x80 | payload.length]);
  const masked = Buffer.alloc(payload.length);
  for (let i = 0; i < payload.length; i++) masked[i] = payload[i] ^ mask[i % 4];
  return Buffer.concat([header, mask, masked]);
}

test('WsFrameDecoder decodes two coalesced masked client frames in a single TCP chunk', () => {
  const decoder = new WsFrameDecoder();
  const f1 = makeMaskedClientTextFrame('{"type":"set_volume","value":45}');
  const f2 = makeMaskedClientTextFrame('{"type":"set_volume","value":60}');
  const frames = decoder.push(Buffer.concat([f1, f2]));
  assert.equal(frames.length, 2);
  assert.equal(frames[0].payload.toString('utf8'), '{"type":"set_volume","value":45}');
  assert.equal(frames[1].payload.toString('utf8'), '{"type":"set_volume","value":60}');
});

test('WsHub upgrades HTTP connection and exchanges JSON messages with native WebSocket', async () => {
  const hub = new WsHub();
  const received: unknown[] = [];
  hub.onMessage((msg, reply) => {
    received.push(msg);
    reply({ type: 'toast', message: 'ack', color: '#10b981' });
  });
  const server = http.createServer();
  server.on('upgrade', (req, sock, head) => hub.handleUpgrade(req, sock, head));
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as { port: number }).port;

  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const replyPromise = new Promise<string>((resolve) => {
    ws.onmessage = (ev) => resolve(String(ev.data));
  });
  await new Promise<void>((resolve) => { ws.onopen = () => resolve(); });
  assert.equal(hub.clientCount(), 1);
  ws.send(JSON.stringify({ type: 'ping' }));
  const raw = await replyPromise;
  assert.match(raw, /"message":"ack"/);

  ws.close();
  hub.closeAll();
  await new Promise<void>(r => server.close(() => r()));
});

test('renderQrSvg returns valid SVG with finder patterns for LAN URL', () => {
  const svg = renderQrSvg('http://192.168.1.24:8788');
  assert.match(svg, /^<svg[^>]+viewBox=/);
  assert.match(svg, /<path|<rect/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/ws-protocol.test.ts`
Expected: FAIL (`Cannot find module '../src/server/ws-protocol.ts'`).

- [ ] **Step 3: Implement `src/server/ws-protocol.ts` and `src/server/qr-svg.ts`**

- In `ws-protocol.ts`: support 7-bit, 16-bit (`126`), and 64-bit (`127`) lengths, reject frames `> 1 MiB` cleanly, automatically reply to `ping` (`0x9`) with `pong` (`0xA`), and remove disconnected sockets on `close` (`0x8`) or `error`.
- In `qr-svg.ts`: implement standard ISO/IEC 18004 Reed-Solomon GF(256) Byte-mode QR matrix (versions 1–4 auto-selected by byte length, quiet zone = 2 modules) rendered as a single compact `<path>` SVG.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/ws-protocol.test.ts`
Expected: PASS (3/3 tests).

- [ ] **Step 5: Commit**

```bash
git add src/server/ws-protocol.ts src/server/qr-svg.ts tests/ws-protocol.test.ts
git commit -m "feat: add RFC 6455 WebSocket hub and pure-TS QR SVG generator"
```

---

### Task 3: macOS System, App, Audio/Mic, Brightness & Action Bridges

**Files:**
- Create: `src/server/bridges/exec-runner.ts`
- Create: `src/server/bridges/mac-system.ts`
- Test: `tests/mac-system.test.ts`

**Interfaces:**
- Consumes: `MacAppConfig`, `ActionKeyConfig`, `SystemTelemetry` from `src/shared/types.ts`.
- Produces:
  - `src/server/bridges/exec-runner.ts`:
    - `ExecResult = { ok: boolean; stdout: string; stderr: string; code: number }`
    - `CommandRunner = (cmd: string, args: string[], timeoutMs?: number) => Promise<ExecResult>`
    - `defaultCommandRunner: CommandRunner`
  - `src/server/bridges/mac-system.ts`:
    - `MacSystemBridge` class constructed with `(runner?: CommandRunner)` exposing:
      - `launchApp(app: MacAppConfig): Promise<{ ok: boolean; launchedName: string }>`
      - `getRunningAndFrontmost(apps: MacAppConfig[]): Promise<{ runningIds: string[]; frontAppId: string | null }>`
      - `setVolume(pct: number): Promise<number>`
      - `toggleMicMute(): Promise<{ muted: boolean; inputVolume: number }>`
      - `setBrightness(pct: number): Promise<{ ok: boolean; brightness: number }>`
      - `getTelemetry(): Promise<SystemTelemetry>`
      - `executeAction(action: ActionKeyConfig): Promise<{ ok: boolean; message: string; micMuted?: boolean; camOn?: boolean }>`

- [ ] **Step 1: Write failing tests in `tests/mac-system.test.ts` using an injected mock `CommandRunner`**

Pin all 3 critical behaviors:
1. `launchApp` tries primary `appNames[0]` via `/usr/bin/open -a` and falls back to `appNames[1]` (`"Antigravity IDE"`) if the first exits non-zero.
2. `toggleMicMute` reads current input volume (`75`), sets input volume to `0` (`muted: true`), and on the second call restores `75` (`muted: false`, **not** `0` or `100`).
3. `setBrightness(64)` when `DisplayServices` fails (`ok: false`) does **not** throw and preserves the previous cached brightness while returning `{ ok: false, brightness: 80 }`.
4. `getRunningAndFrontmost` parses `System Events` output (`"Antigravity|Antigravity, Claude, Code, iTerm2, Spotify"`) into `{ frontAppId: "antigravity", runningIds: ["antigravity", "claude", "vscode", "iterm", "spotify"] }`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/mac-system.test.ts`
Expected: FAIL (`Cannot find module '../src/server/bridges/mac-system.ts'`).

- [ ] **Step 3: Implement `src/server/bridges/exec-runner.ts` and `src/server/bridges/mac-system.ts`**

- `getRunningAndFrontmost`: run a single `osascript` returning `frontName & "|" & (name of every application process whose background only is false)` and match against each `MacAppConfig.appNames` (e.g. `VS Code` matches `"Code"` or `"Visual Studio Code"`, `iTerm2` matches `"iTerm2"` or `"iTerm"`).
- `toggleMicMute`: cache `lastNonZeroMicVolume` (default `80`); when muting, read `input volume of (get volume settings)` first (if `> 0`, save to `lastNonZeroMicVolume`), then `set volume input volume 0`; when unmuting, restore `lastNonZeroMicVolume`.
- `setBrightness`: clamp `5..100`, invoke `python3 -c` loading `/System/Library/PrivateFrameworks/DisplayServices.framework/DisplayServices` (`DisplayServicesSetBrightness(CGMainDisplayID(), ctypes.c_float(val))`); if exit code `!= 0`, keep cached brightness and return `{ ok: false, brightness: this.cachedBrightness }`.
- `executeAction`: handle `kill-port` (find user PIDs via `/usr/sbin/lsof -ti tcp:3000` and `kill -15`), `screenshot` (`screencapture -ic`), `split-workspace` (AppleScript tiling front two apps), `audio-route` (cycle via `SwitchAudioSource` if present or open Sound settings pane `open x-apple.systempreferences:com.apple.Sound-Settings.extension`), `toggle-mic`, and `toggle-cam`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/mac-system.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/server/bridges/exec-runner.ts src/server/bridges/mac-system.ts tests/mac-system.test.ts
git commit -m "feat: add macOS system, app, audio/mic, brightness, and action bridges"
```

---

### Task 4: Spotify/Music Media Bridge & Hybrid AI Quota Service

**Files:**
- Create: `src/server/bridges/mac-media.ts`
- Create: `src/server/quota-service.ts`
- Test: `tests/quota-and-media.test.ts`

**Interfaces:**
- Consumes: `CommandRunner` (`exec-runner.ts`), `ConfigStore` (`config-store.ts`), `MediaState`, `QuotaSnapshot`, `HydratedQuotaState` (`types.ts`).
- Produces:
  - `src/server/bridges/mac-media.ts`:
    - `MacMediaBridge` class with `getMediaState(): Promise<MediaState>`, `control(cmd: 'toggle' | 'next' | 'prev'): Promise<MediaState>`.
  - `src/server/quota-service.ts`:
    - `QuotaService` class constructed with `(store: ConfigStore)` exposing:
      - `getHydrated(nowMs?: number): Promise<HydratedQuotaState>`
      - `cycleClaudeAccount(): Promise<HydratedQuotaState>`
      - `updateQuota(patch: Partial<QuotaSnapshot>): Promise<HydratedQuotaState>`

- [ ] **Step 1: Write failing tests in `tests/quota-and-media.test.ts`**

Assert:
1. `MacMediaBridge.getMediaState()` parses `osascript` output `"Spotify|playing|Midnight City|M83|138|243"` into `{ player: "Spotify", playing: true, title: "Midnight City", artist: "M83", timeLabel: "02:18 / 04:03", pct: 57, color: "#1ed760" }` and returns a clean idle fallback track when neither Spotify nor Music is running.
2. `QuotaService.updateQuota` merges a partial Antigravity bucket update (e.g., updating only Gemini Weekly `left: 42`) **without** wiping `Claude & GPT models` or `claudeAccounts`, persists to disk, and recalculates the sidebar badge.
3. `QuotaService.cycleClaudeAccount()` rotates `activeClaudeIdx` (`0 -> 1 -> 0`) and persists.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/quota-and-media.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/server/bridges/mac-media.ts` and `src/server/quota-service.ts`**

- In `mac-media.ts`: single `osascript` check using `application "Spotify" is running` (else `application "Music" is running`) so it **never** accidentally launches Spotify or Music when querying state!
- In `quota-service.ts`: deep-merge `antigravity` and `claudeAccounts` updates safely, validate percentages `0..100`, and expose `getHydrated()` with computed countdown labels and lowest-quota sidebar badge.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/quota-and-media.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/server/bridges/mac-media.ts src/server/quota-service.ts tests/quota-and-media.test.ts
git commit -m "feat: add Spotify/Music turntable bridge and hybrid AI quota service"
```

---

### Task 5: Claude Code CLI Touch-Permission Hook Queue & Helper Script

**Files:**
- Create: `src/server/claude-hook-queue.ts`
- Create: `bin/claude-permission-hook.mjs`
- Test: `tests/claude-hook-queue.test.ts`

**Interfaces:**
- Consumes: `CliPromptPayload` from `src/shared/types.ts`.
- Produces:
  - `src/server/claude-hook-queue.ts`:
    - `HookDecision = { decision: 'approve' | 'deny' | 'fallback'; reason: string }`
    - `ClaudeHookQueue` class constructed with `(opts: { getClientCount: () => number; onChange: (active: CliPromptPayload | null) => void; defaultTimeoutMs?: number })` exposing:
      - `requestApproval(input: { command: string; cwd: string; account?: string; timeoutMs?: number }): Promise<HookDecision>`
      - `resolvePrompt(id: string, decision: 'approve' | 'deny'): boolean`
      - `getActivePrompt(): CliPromptPayload | null`

- [ ] **Step 1: Write failing tests in `tests/claude-hook-queue.test.ts`**

Assert:
1. **0-client instant fallback (Review Focus #1):** When `getClientCount()` returns `0`, `requestApproval` resolves immediately (`<30ms`) with `{ decision: 'fallback', reason: 'no_cockpit_connected' }` and never queues a stuck prompt.
2. **Touch approval & FIFO queue:** When `getClientCount()` returns `1`, `requestApproval` emits `onChange(prompt1)`, waits until `resolvePrompt(prompt1.id, 'approve')` is called, resolves `{ decision: 'approve' }`, and automatically promotes `prompt2` if another prompt arrived meanwhile.
3. **Timeout safety:** If the user does not tap within `timeoutMs` (e.g. `40ms` in test), `requestApproval` resolves `{ decision: 'fallback', reason: 'timeout' }` and clears `activePrompt`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/claude-hook-queue.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/server/claude-hook-queue.ts` and `bin/claude-permission-hook.mjs`**

- `bin/claude-permission-hook.mjs`: reads Claude Code `PreToolUse` JSON from `stdin` (`tool_input.command`), POSTs `{ command, cwd: process.cwd() }` to `http://127.0.0.1:8788/api/hooks/claude-permission`; on `'approve'` prints Claude Code's `{"permissionDecision":"allow"}` JSON and exits `0`; on `'deny'` prints `{"permissionDecision":"deny"}` and exits `2`; on `'fallback'` or connection refused exits `0` with no override so Claude Code falls back to its normal terminal prompt!

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/claude-hook-queue.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/server/claude-hook-queue.ts bin/claude-permission-hook.mjs tests/claude-hook-queue.test.ts
git commit -m "feat: add Claude Code CLI touch-permission queue and PreToolUse hook"
```

---

### Task 6: HTTP Daemon, WebSocket State Router & `/setup` QR Pairing Companion Page

**Files:**
- Create: `src/server/http-server.ts`
- Create: `src/server/index.ts`
- Test: `tests/http-server.test.ts`

**Interfaces:**
- Consumes: `ConfigStore`, `WsHub`, `renderQrSvg`, `MacSystemBridge`, `MacMediaBridge`, `QuotaService`, `ClaudeHookQueue`.
- Produces:
  - `src/server/http-server.ts`:
    - `createCockpitServer(deps?: Partial<CockpitDeps>): Promise<{ server: http.Server; hub: WsHub; close: () => Promise<void> }>`
  - HTTP & WS endpoints:
    - `GET /` & static `public/*` (with proper MIME types for `.html`, `.css`, `.js`, `.webp`, `.png`, `.webmanifest`).
    - `GET /setup` — Desktop companion page rendering the live LAN `http://<ip>:8788` scannable QR SVG (`renderQrSvg`), iOS `Add to Home Screen` + Guided Access 3-step instructions, and a live form to update Antigravity/Claude quotas & Flip Clock agenda items in 3 seconds.
    - `GET /api/state` — Full `FullCockpitState` snapshot.
    - `POST /api/quota` — Partial quota JSON update -> broadcasts `state_patch` to all iPhone X clients.
    - `POST /api/hooks/claude-permission` — Enqueues CLI prompt -> broadcasts `cli_prompt` to all iPhone X clients.
    - `WS /ws` — Pushes initial `full_state` on connect and handles `tap_app`, `tap_action`, `set_volume`, `set_brightness`, `cycle_claude`, `media_cmd`, `resolve_cli_prompt`, and `copy_ip`.

- [ ] **Step 1: Write failing integration tests in `tests/http-server.test.ts`**

Start `createCockpitServer` on port `0` with mocked `CommandRunner` and temp config files, then assert:
1. `GET /api/state` returns `200` with 8 `macApps`, 8 `actionKeys`, `quota`, `telemetry`, and `media`.
2. `GET /icons/antigravity.webp` returns `200` with `Content-Type: image/webp`.
3. `GET /setup` returns `200` containing an inline `<svg` QR code and LAN pairing URL.
4. Connecting a `WebSocket` client receives `full_state`, and when `POST /api/hooks/claude-permission` is called concurrently, the WebSocket client receives `cli_prompt`, sends `{ type: "resolve_cli_prompt", id, decision: "approve" }`, and the HTTP POST resolves with `{ decision: "approve" }`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/http-server.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/server/http-server.ts` and `src/server/index.ts`**

- Prevent path traversal when serving `public/` (`path.resolve(publicDir, '.' + pathname)` must start with `publicDir`).
- Run a lightweight background ticker (`every 2.5s`, stopped cleanly on `close()`) polling running/frontmost apps, telemetry, and active media, broadcasting diffs only when values change.
- In `src/server/index.ts`: listen on `0.0.0.0:${PORT || 8788}` and print a clean terminal banner showing Local URL (`http://localhost:8788`), Setup & QR Pairing URL (`http://localhost:8788/setup`), and iPhone X Wi-Fi URL (`http://<LAN_IP>:8788`).

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/http-server.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/server/http-server.ts src/server/index.ts tests/http-server.test.ts
git commit -m "feat: add HTTP/WebSocket cockpit server and QR setup companion page"
```

---

### Task 7: iPhone X Full-Screen Safari 16.7 PWA (Locked V.10 UI) & End-to-End Verification

**Files:**
- Create: `public/manifest.webmanifest`
- Create: `public/styles.css`
- Create: `public/app.js`
- Create: `public/index.html`
- Create: `README.md`
- Test: `tests/pwa-assets.test.ts`

**Interfaces:**
- Consumes: `/ws` (`ServerToClientMessage` / `ClientToServerMessage`), `/api/state`, `/icons/*.webp`.
- Produces:
  - Offline-ready, zero-CDN iPhone X Safari 16.7 Home-Screen Web App (`public/index.html`, `public/styles.css`, `public/app.js`, `public/manifest.webmanifest`) matching **Locked V.10** (`docs/mockups/iphone-x-streamdeck-v10.html`) pixel-for-pixel in design language:
    - **Full-Bleed iPhone X Mode (default on mobile / `<= 920px` or standalone PWA):** Fills `100vw × 100dvh` with `env(safe-area-inset-left)` / `right` / `bottom` padding around the iPhone X TrueDepth notch and home bar, plus a subtle `±2px` 60-second OLED pixel-shift offset (`--oled-dx`, `--oled-dy`).
    - **Desktop Chassis Preview Mode (`?frame=1` or toggle button on desktop screens `> 920px`):** Renders the realistic V.10 silver/space-gray iPhone X frame + quick link to `/setup` QR pairing modal.
    - **Touch-Zone & Swipe Collapsible Left Rail (`154px ⇄ 58px`, Zero `«` / `»` Icon):** Direct touch on clock/status header or empty rail background, or horizontal swipe (`|dx| >= 18px`), collapses/expands smoothly while persisting preference in `localStorage`.
    - **All 4 Modes + CLI Interrupt:** `Mac Apps` (`4×2` 1:1 full-bleed 3D keys + 3D pointer glare + spring plunge + sheen sweep + shockwave ring + running/frontmost LED), `Actions` (`4×2` 1:1 full-bleed 3D keys + live Mic/Cam LEDs), 4-bay `System Strip` (`Wi-Fi`, `System`, 60fps throttled scrubbable `AirPods` volume & `Display` brightness), `AI Quota` (`Antigravity` rings + multi-account `Claude` bars + `Info` flip), 3-face `StandBy` (`Flip Clock`, `Braun + Focus` live Pomodoro, `Vinyl` 33⅓ RPM turntable synced with Mac Spotify/Music + `Night Red` 620nm OLED override), and live **Claude CLI Permission (`Deny` / `Approve Run`)** interrupt card.

- [ ] **Step 1: Write failing asset & contract tests in `tests/pwa-assets.test.ts`**

Assert:
1. `GET /` serves `public/index.html` with `apple-mobile-web-app-capable`, `viewport-fit=cover`, `apple-touch-icon`, `manifest.webmanifest`, and **zero** external `https://` script/stylesheet dependencies (offline LAN guarantee).
2. `public/index.html` and `public/app.js` contain **zero** `«` or `»` sidebar chevron buttons while binding rail pointer/swipe gestures, OLED pixel-shift (`--oled-dx`), all 4 modes (`apps`, `macros`, `quota`, `standby`), all 3 StandBy faces (`flip`, `chrono`, `vinyl`), and WebSocket auto-reconnect.
3. Every icon path referenced in `config/deck.json` and `public/app.js` (`nav_apps`, `nav_actions`, `nav_quota`, `nav_standby`, `nav_day`, `nav_night`, 8 Mac apps, 8 Action keys) exists on disk in `public/icons/`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/pwa-assets.test.ts`
Expected: FAIL (`public/index.html` not yet created).

- [ ] **Step 3: Implement `public/manifest.webmanifest`, `public/styles.css`, `public/app.js`, `public/index.html`, and `README.md`**

- Port all hardware CSS variables (`.theme-light`, `.theme-dark`, `.standby-night`, `.lcd-socket`, `.lcd-lens`, `.acrylic-dome`, `.sheen-flash`, `.shock-ring`, `.flip-card`, `.vinyl-disc`, `.tonearm`, `.system-strip`, `.hud-island`) from `docs/mockups/iphone-x-streamdeck-v10.html` into `public/styles.css` alongside clean self-contained layout rules (no Tailwind CDN needed!).
- Wire live WebSocket sync + optimistic 60fps UI updates + `60ms` throttled `set_volume` / `set_brightness` messages + `navigator.wakeLock?.request('screen')` on first touch + `±2px` 60-second OLED pixel-shift loop in `public/app.js`.
- Document 1-command startup (`npm start`), iPhone X Wi-Fi QR pairing (`http://localhost:8788/setup`), iOS Guided Access setup, and optional Claude Code `PreToolUse` hook config in `README.md`.

- [ ] **Step 4: Run full test suite and live server smoke check**

Run: `npm test`
Expected: PASS (all test files green, 0 failures).

- [ ] **Step 5: Commit**

```bash
git add public/ README.md tests/pwa-assets.test.ts
git commit -m "feat: add full-screen iPhone X Safari 16.7 PWA (V.10) and setup docs"
```
