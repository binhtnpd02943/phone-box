# PhoneBox Mac: iPhone X Desk Cockpit (As-Built Spec)

**Updated:** 2026-12-16. This spec describes what was built and merged to `main` (v0.1–v0.4).
**Device:** spare iPhone X running iOS 16.7.10 in landscape (812 × 375 pt), connected over Wi-Fi.
**Host:** MacBook (Apple Silicon) with Node.js 24.
**Visual reference:** `docs/mockups/iphone-x-streamdeck-v11.html` (V.11 = locked V.10 plus the post-research changes listed in §8).
**Superseded:** the first version of this spec and `docs/superpowers/plans/2026-12-16-iphone-x-desk-cockpit.md`. They are kept in git history only.

---

## 1. Intent

The owner keeps a spare iPhone X on the desk next to a MacBook and wants it to work as a Stream Deck–style control surface and AI desk cockpit. That covers launching Mac apps, running dev actions, controlling volume and brightness, watching Claude and Antigravity quota, approving Claude Code commands by touch, and showing a StandBy clock or music face when idle.

The iPhone X can't go past iOS 16. It missed StandBy, and sideloaded apps expire after 7 days. So the phone runs a **Home Screen web app**, which never expires, and a small daemon on the Mac does all the work.

## 2. Goals, non-goals, anti-goals

**Goals (all shipped):**
1. **Mac Apps:** paged 4 × 2 grid of borderless 3D keys with no labels. Tapping a key launches or focuses the app. Each key shows whether its app is running or frontmost.
2. **Actions:** paged 4 × 2 dev keys. The available kinds are lock, shell command, kill port, region screenshot, mic mute, Apple Shortcut, open URL, and Sound settings.
3. **System Strip:** network latency + LAN IP, CPU % + thermal state, output device + volume slider, and built-in display brightness slider.
4. **Claude Code approvals:** permission prompts show up on the iPhone with Deny / Approve Run buttons. When the phone is not connected, Claude asks in the terminal as usual, so it never blocks waiting for the phone.
5. **AI Quota:** live Claude usage (5-hour session, weekly, model-scoped weekly) and live Antigravity buckets (Gemini, Claude/GPT; 5-hour and weekly, including "locked by weekly"). The sidebar badge shows the lowest remaining percentage.
6. **StandBy:** three faces.
   - Flip Clock: live date, agenda, optional temperature, and the quota footer.
   - Braun + Pomodoro: works on the phone only.
   - Now Playing: spinning album art and the live track from Spotify / Music, with prev / play-pause / next.
   - Night Red mode on top of these.
7. **OLED care:** the whole UI drifts ±2 px every 60 s.
8. **Zero-friction daily use:** the daemon starts at login, the phone app reconnects by itself, and pairing never requires typing.

**Non-goals:** cloud backend, multi-user accounts, App Store/Xcode builds, scanning `/Applications` for icons, a Spotify library browser (Liked Songs / Home need the Spotify Web API plus Premium), lyrics, and toggling the camera (macOS has no API for it).

**Anti-goals (count as failure even when the feature technically works):** a generic SaaS look; labels under the keys; dark leftovers in Light mode; horizontal scroll or clipped text at 812 × 375; anything that needs re-signing every 7 days; a Claude prompt that blocks because the phone is asleep; buttons that look like actions but do nothing.

## 3. Constraints

- **Phone:** Safari / WebKit on iOS 16.7, run as a Home Screen web app.
  - No reliable Wake Lock from the Home Screen on iOS 16, so the user sets Auto-Lock to Never.
  - Home Screen apps keep their own storage, separate from Safari's.
- **Mac:** Node 24, which runs `.ts` files natively with type stripping. That means erasable syntax only: no parameter properties and no enums.
  - Zero runtime npm dependencies.
  - Native tools: `lsappinfo`, `open`, `osascript`, `pmset`, `lsof`, `screencapture`, `shortcuts`, `security`, `ps`, and `swiftc` for the helper.
- **Network:** same Wi-Fi LAN. No TLS on the LAN, which avoids the self-signed-certificate problems on iOS. Security comes from a pairing token instead (§6).

## 4. Approaches considered

| Approach | Verdict |
|---|---|
| **A. Grow the V.10/V.11 mockup into the PWA + a small Node daemon, porting the proven parts of `ersinkoc/phonebox` (MIT)** | **Chosen.** The two things that make this project worth building are pixel-exact V.11 design and approvals from Safari alone. Upstream offers neither, while its quota and hook logic is proven. |
| B. Run upstream PhoneBox as-is and build the design out of Custom HTML widgets | Rejected. Its browser panel only gets Claude prompts while the native app is connected (`ApprovalStore.cs`: phone seen within 5 s). Its LAN endpoint is HTTPS with a self-signed certificate. A real nav rail or StandBy would need a fork, the panel ships about 8.7 MB of script for an A11, and several Mac features are missing (brightness, mic, per-app running state). |
| C. Fork upstream (.NET 10 + panel) | Rejected. It means carrying a large codebase that changes daily in order to serve one phone. |
| Original plan (hand-written RFC 6455 WebSocket + QR encoder, 7 big tasks) | Replaced. SSE + POST covers the traffic in a few lines. That plan also had a wrong Claude hook format and no authentication. |

Rollout was phased, and each phase was verified on the real iPhone before moving on: v0.1 deck, v0.2 approvals, v0.3 quota, v0.4 StandBy.

## 5. Architecture

```
iPhone X (Safari Home Screen app)                 MacBook (launchd: com.phonebox.daemon)
public/index.html (V.11 + live wiring)            src/server/index.ts  http://0.0.0.0:8788
  GET  /api/config        ───────────────────▶      deck.json → apps, actions, agenda
  GET  /api/events (SSE)  ◀──── state/prompts/quota/toast
  POST /api/cmd           ───────────────────▶      mac.ts (lsappinfo, open, osascript, …)
                                                    approvals.ts ◀── Claude Code hooks (loopback)
                                                    quota.ts ──▶ api.anthropic.com / Antigravity LS
                                                    bin/mac-helper (Swift: brightness, thermal, output)
```

### 5.1 Files

| Path | Role |
|---|---|
| `src/server/index.ts` | HTTP server: static files, token check, SSE hub, command dispatch, pollers, hook endpoints |
| `src/server/mac.ts` | macOS bridges and parsers (apps, volume/mic, CPU, network, actions, media) |
| `src/server/mac-helper.swift` | Native helper compiled to `bin/mac-helper` on first run. It reads/sets brightness through DisplayServices, reads thermal state, and reads the default output name via CoreAudio |
| `src/server/approvals.ts` | FIFO queue of Claude permission cards; `PermissionRequest` output shape |
| `src/server/quota.ts` | Claude usage reader and Antigravity reader (ported from upstream) |
| `src/server/install-hook.ts` | Adds or removes the hooks in `~/.claude/settings.json`, with a backup |
| `src/server/autostart.ts` | Installs or removes the launchd agent |
| `public/index.html` | V.11 UI: kiosk scaling, SSE client, all faces |
| `public/vendor/tailwind.js` | Tailwind 3.4 play runtime, vendored so the app works offline |
| `config/deck.json` | Apps (bundle IDs), actions, agenda, optional weather lat/lon |
| `data/` (gitignored) | `token`, `daemon.log` |

### 5.2 Protocol

- **SSE `/api/events?t=TOKEN`** carries four event types:
  - `state`: a patch with only the changed fields of `{ running[], front, vol, micMuted, bri, thermal, out, cpu, ip, ms, media, tempC }`.
  - `prompts`: the full card list.
  - `quota`: `{ claude, antigravity }`.
  - `toast`.
  - The server pings every 15 s. The client reconnects on its own after 1.5 s.
- **POST `/api/cmd`** with header `X-PB-Token` and one of these bodies:
  - `{type:'app', id}`
  - `{type:'action', id}`
  - `{type:'volume'|'brightness', value}`
  - `{type:'prompt', id, decision:'allow'|'deny'}`
  - `{type:'media', cmd:'toggle'|'next'|'prev'}`
  - IDs must exist in `deck.json` and values are clamped. Anything else gets a 400.
- **Polling** runs only while a phone is connected:

| Source | Interval |
|---|---|
| Apps | 1 s |
| System | 2 s |
| Media | 2 s |
| Network | 5 s |
| Antigravity | 60 s |
| Claude | 3 min, honouring Retry-After |
| Weather | 15 min |

  The first phone to connect triggers an immediate refresh.

### 5.3 Key behaviours

- **App state:** `lsappinfo list` / `lsappinfo front` are fast (about 20 ms) and need no permission prompts. Apps are matched by bundle ID, and a tap runs `open -b`.
- **Mic mute:** mute sets the input volume to 0. Unmute restores the last non-zero level.
- **Media:** only a player that `lsappinfo` already shows as running gets queried, because `tell application` would launch it.
  - Spotify needs `get player position` before rounding.
  - On the phone, progress-only updates touch just the progress bar, so the spinning art doesn't restart every 2 s.
- **Approvals:**
  - A `PermissionRequest` hook posts the request with curl to `/api/hooks/claude/permission`, which accepts loopback connections only.
  - With no phone connected, the response is empty and sent at once. Otherwise the server waits up to 120 s for a tap.
  - The output is `{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"allow"|"deny"}}}`. An empty response means "ask in the terminal".
  - `PostToolUse` / `Stop` / `UserPromptSubmit` hooks post to `/continued`, which withdraws cards the user already answered in the terminal.
  - The installed hooks sit next to the user's existing iTerm2 `cc-status` hooks.
- **Claude quota:**
  - The token is read-only, from the `Claude Code-credentials` Keychain item (or `~/.claude/.credentials.json`) and is never refreshed or logged.
  - Request: `GET https://api.anthropic.com/api/oauth/usage` with `anthropic-beta: oauth-2025-04-20`.
  - The `limits[]` kinds `session` / `weekly_all` / `weekly_scoped` are read first, with legacy `five_hour` / `seven_day` as fallback.
  - The account (email, org) comes from `~/.claude.json`.
- **Antigravity quota:**
  - The server finds `language_server` processes with `antigravity` in their arguments.
  - The CSRF token comes from `--csrf_token`, or on 2.4x from the `ANTIGRAVITY_SERVER_CSRF_TOKEN` environment variable (read via `ps eww`).
  - For the HTTPS port it uses `--https_server_port`, or, when that is 0, the ports the process listens on.
  - It POSTs `RetrieveUserQuotaSummary` / `GetUserStatus` to `127.0.0.1` over HTTPS with the self-signed certificate allowed (loopback only).
  - A disabled bucket shows as "Locked by weekly".
- **Kiosk scaling:** the 316 px-tall V.11 screen is scaled to the safe area, between the notch and the home bar. `?frame=1` shows the chassis preview instead.

## 6. Security

- A random 128-bit token is stored in `data/token` (mode 600). It travels as `?t=` for SSE and as the `X-PB-Token` header for commands, and is compared in constant time. Without it the API answers 401. Static files stay public because they contain no secrets.
- Claude hook endpoints accept loopback connections only. A LAN client can't create prompts or answer them without the token.
- Commands are allow-listed: only IDs defined in `deck.json`, and only numeric values clamped to range. The phone can't send arbitrary shell commands.
- Static file serving is guarded against path traversal. Request bodies are capped at 4 KB (8 MB for hook input). Any untrusted text that reaches `innerHTML` (commands, track titles, device names) is escaped.
- Pairing: the link with the token is shown as a QR code to scan with the iPhone camera, because typing the token proved impractical. After that the token lives in the Home Screen URL plus `localStorage`.

## 7. Operations

- `npm start` runs the daemon by hand. `npm run autostart:install` / `:uninstall` manage the launchd agent; it pins the current `node` path, so re-run it after an nvm switch.
- `npm run hook:install` / `:uninstall` manage the Claude Code hooks in `~/.claude/settings.json`, keeping `.phonebox.bak`.
- `npm test` runs 34 `node:test` tests covering the parsers, token and command validation, path traversal, the approval queue, a full hook → SSE → decision round trip, the hook installer and the launchd plist.
- Logs: `data/daemon.log` records phone link changes and approval decisions.
- macOS may ask once for permission to automate Spotify / Music / Shortcuts. That prompt can come back when the process that runs the daemon changes (terminal vs launchd).

## 8. Differences from V.10 (decided during research)

| V.10 | As built | Why |
|---|---|---|
| Wi-Fi bay shows SSID / band | Network latency + LAN IP | macOS returns `<redacted>` for the SSID |
| System bay shows °C | Thermal state (Cool / Warm / Hot / Critical) | Temperature needs `sudo powermetrics` |
| Display bay shows Kelvin | "Built-in" | Not readable; brightness only works on the built-in panel |
| Switch Claude Profile key | Lock Mac | Claude Code's active login can't be switched from outside |
| Toggle Camera key | Apple Shortcut key | macOS has no camera toggle API |
| Antigravity cap-hit count | Live / Offline badge | Not exposed by the API |
| Pomodoro "DND on" | Removed | Not wired to macOS Focus, so it would be a false claim |
| Vinyl turntable | Spotify-style "Now Playing" card with spinning album art | The owner's design request; display only |
| Fixed 8 keys | Paged keys, swipe with scroll-snap | More than 8 apps / actions |

## 9. Known limits and next steps

- The Sound key opens Sound settings rather than switching the output device (a CoreAudio setter in `mac-helper` would fix that).
- Agenda comes from `deck.json`, not from the macOS Calendar. Weather only appears when `weather.lat/lon` is set.
- Only one Claude account is shown. Upstream supports extra accounts through `CLAUDE_CONFIG_DIR` folders.
- Tailwind runs as a runtime script. If first paint on the A11 feels slow, precompile it to static CSS.
- Page-2 apps without 3D icons use placeholder tiles. Dropping images into `public/icons/` is not wired yet (icons are inline in `index.html`).
- Not verified with a real interactive Claude session: a card being withdrawn after the prompt is answered in the terminal. Unit tests cover it.
