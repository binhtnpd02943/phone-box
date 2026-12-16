# PhoneBox Mac — iPhone X Stream Deck + & AI Desk Cockpit Design Spec

**Date:** 2026-12-16  
**Target Device:** Spare iPhone X (`iOS 16.7.x`, `812 × 375 pt` / `2436 × 1125 px` Super Retina OLED, Landscape)  
**Host Machine:** macOS (Apple Silicon, Node.js `v24.22+`)  
**Approved Visual Reference:** `docs/mockups/iphone-x-streamdeck-v10.html` (**Locked V.10**)

---

## 1. Intent & Why

The owner has a spare **iPhone X** sitting permanently on their desk beside a MacBook Pro and wants to turn it into a dedicated, tactile **macOS Control Deck & AI Quota Cockpit** inspired by `ersinkoc/phonebox` and **Elgato Stream Deck +**, crafted specifically for their daily coding workflow.

Because the iPhone X stops at **iOS 16.7.x**, it missed Apple's native iOS 17 `StandBy` mode by one hardware generation despite having a gorgeous Super Retina OLED screen, and sideloading native `.ipa` apps with a free Apple ID suffers from a 7-day certificate expiration. This project gives the iPhone X a permanent, zero-expiration full-screen desk cockpit with Senior UI/UX hardware craft — launching Mac apps in one tap, controlling Mac audio/brightness, monitoring **Antigravity** and **Claude** usage quotas in real time, approving **Claude Code CLI** commands by touch, and acting as a rich 3-face `StandBy` desk clock/turntable when idle.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
1. **100% Visual & Interactive Fidelity to Locked V.10 (`docs/mockups/iphone-x-streamdeck-v10.html`):**
   - **Dual Native Hardware Themes:** Studio **Light Mode** (frosted porcelain surfaces, pearl-silver key sockets, crisp slate ink) and Obsidian **Dark Mode** (true OLED black, backlit key sockets), switchable in 1 tap.
   - **Touch-Zone & Swipe Collapsible Left Rail (`154px ⇄ 58px`, Zero Chevron Icon):** Touching the clock/`MacBook Pro` header or any empty rail zone (or swiping horizontally left/right) smoothly collapses/expands the sidebar. In Compact (`58px`) mode, only **Real-Life 3D Icons + Corner Badges** + compact live clock + 1-tap 3D Day/Night toggle appear, allowing the main content stage and `1:1` Stream Deck keys to scale up automatically.
   - **Pre-Bundled Static Real-Life 3D Icon Pack:** Uses curated, pre-baked static 3D icons (`public/icons/*.webp` or configured image URLs/files) across Sidebar navigation, Theme switcher, `Mac Apps`, and `Actions` — **no heavy `/Applications` `.icns` scanning at runtime**.
2. **Mac Quick App Launcher (`Mac Apps` — `4 × 2` Full-Bleed `1:1` Keys):**
   - Full-bleed optical acrylic keys with **zero text labels underneath**.
   - Tapping launches or focuses the configured macOS application (`Antigravity`, `Claude`, `VS Code`, `iTerm2`, `Google Chrome`, `Docker`, `Spotify`, `TablePlus` by default, editable via `config/deck.json`).
   - Live running status LED dots (green = running, glowing white ring + color-matched key underglow = frontmost active app on Mac) + Dynamic Island HUD confirmation toast.
3. **Tactile Action Deck (`Actions` — `4 × 2` Full-Bleed `1:1` Keys):**
   - 8 real-life 3D optical keys for frequent developer/desk actions:
     1. **Switch Claude Profile** (cycles active Claude account profile)
     2. **Run Project Command / Test Suite** (configurable terminal/macro trigger)
     3. **Route Audio Output** (cycles or opens audio output routing)
     4. **Kill Port `:3000`** (terminates stuck dev server port on Mac, configurable port list)
     5. **Split Coding Workspace** (arranges frontmost IDE + Terminal windows via AppleScript)
     6. **Capture Retina Region to Clipboard** (`screencapture -ic` interactive region capture on Mac)
     7. **Toggle Microphone Mute** (mutes/unmutes macOS input volume with live red/green LED indicator)
     8. **Toggle Camera / Quick FaceTime Check** (toggles camera preview/app state)
4. **Dedicated 4-Bay Mac `System Strip` (on `Mac Apps` & `Actions`):**
   - Strictly Mac hardware telemetry & touch controls (**no AI metrics in this strip**):
     - **Wi-Fi:** Active SSID/band & local LAN IP suffix (tap copies full LAN IP to Mac clipboard).
     - **System:** Live Apple Silicon CPU load % & thermal indicator.
     - **AirPods / Audio:** Live macOS output device label + smooth **touch-scrubbable volume slider** (`0–100%`).
     - **Display:** Color-temp label + smooth **touch-scrubbable Mac display brightness slider** (`5–100%`).
5. **Full-Height `AI Quota` Tab (`Antigravity` + `Claude`) & Live CLI Permission Interrupt:**
   - **Antigravity Card:** Displays `Gemini Models` (`Weekly limit`, `5h limit`) and `Claude & GPT models` (`Weekly limit`, `5h limit` + weekly-cap lock state) with remaining `%`, circular progress rings, cap-hit count badge, and live ticking reset countdowns; sidebar `AI Quota` corner badge highlights the lowest active critical bucket (e.g. `10%` amber alert).
   - **Claude Card:** Multi-account switcher (`1/N`), `Info` account-details flip (`Sign-in`, `Organization`, `Plan`, `Email`, `Claude CLI` status), and progress bars for `Session (5hr)`, `Weekly (7 day)`, and `Weekly Fable` with reset timestamps.
   - **Claude Code CLI Permission Overlay:** Real HTTP/WebSocket hook endpoint so Claude Code `PreToolUse` prompts immediately pop up on iPhone X with `Deny` and `Approve Run` touch buttons.
6. **3-Face Interactive `StandBy` Mode + `620nm Night Red`:**
   - **Flip Clock:** Split-flap mechanical clock + date/weather header + customizable upcoming agenda items + mini AI fuel summary footer.
   - **Braun + Focus:** Live SVG Swiss Braun analog watch dial + interactive `25m / 50m` Pomodoro countdown timer (`Start / Pause / Reset`).
   - **Vinyl:** `33⅓ RPM` spinning vinyl record + animated pivoting tonearm synced live with **Spotify / Apple Music** on Mac (`Play / Pause`, `Prev`, `Next`, live track title, artist, and progress bar).
   - **Night Red (`620nm`):** One-tap night-vision monochrome red OLED override.
7. **OLED Burn-In Protection:**
   - Subtle, slow periodic pixel-shift (`±2px` multi-minute drift) + pure `#000000` Night Red mode to protect the iPhone X OLED panel during long desk sessions.

### Non-Goals
- Cloud backend, external database, or remote internet access outside local LAN / Tailscale.
- Multi-tenant authentication (a lightweight optional local PIN/token is sufficient if desired, defaulting to frictionless local LAN pairing).
- Building or maintaining a native App Store / Xcode `.ipa` distribution pipeline.
- Heavy runtime scanning/parsing of `/Applications/*.app` `.icns` bundles on startup.

### Anti-Goals (Failure Conditions Even If Functional)
- Any flat "AI-generated SaaS dashboard" look, generic wireframe sidebar icons, or purple-glow slop.
- Text labels placed underneath the `4 × 2` Stream Deck keys.
- Leftover dark cards/strips when switched to **Light Mode**.
- Text wrapping collisions, clipped emails, or horizontal scrollbars on the iPhone X `812 × 375 pt` landscape viewport.
- Requiring the user to plug the iPhone X into Xcode every 7 days to re-sign an expired app.

---

## 3. Constraints

1. **iPhone X Browser Engine (`iOS 16.7.x` Safari / WebKit):**
   - Must run smoothly at 60fps on A11 Bionic Safari 16.7 without relying on CSS/JS APIs added only in iOS 17/18.
   - Must support full-screen Home Screen Web App mode (`apple-mobile-web-app-capable`, `apple-mobile-web-app-status-bar-style="black-translucent"`, `viewport-fit=cover`) and respect `env(safe-area-inset-left)` / `right` / `bottom` around the landscape TrueDepth notch and home indicator.
   - Because iOS 16.4+ PWA Wake Lock support can drop when backgrounded, the UI should request `navigator.wakeLock` when available **and** work seamlessly with **iOS Guided Access** for permanent always-on desk display.
2. **Host macOS Environment:**
   - Runs on the user's Mac using the already-installed **Node.js `v24.22+`** runtime (no `.NET 10` or external database required).
   - Uses built-in macOS tools (`open`, `osascript`, `screencapture`, `ipconfig`, `networksetup`, `pmset`) plus a tiny compiled Swift helper (via `/usr/bin/swiftc`, already installed) if needed for smooth native Apple Silicon display brightness control (`DisplayServices`).
3. **Zero Heavy Asset Scanning:**
   - Icons are served straight from static pre-bundled WebP/PNG assets in `public/icons/` (seeded directly with the 22 real-life 3D icons from V.10 plus common dev apps) or any user-supplied image URL/file in `config/deck.json`.

---

## 4. Approaches Considered

| Approach | Summary | Trade-offs | Decision |
|---|---|---|---|
| **A. Node.js 24 TypeScript Mac Daemon + Full-Screen Safari PWA + Static 3D Icon Pack** | Single lightweight Node 24 server on Mac communicating over WebSocket (`/ws`) with an iOS Home Screen PWA (`Add to Home Screen`) on iPhone X, serving static 3D icons from `public/icons/`. | **Pros:** Zero 7-day expiration, zero Xcode cable maintenance, instant UI updates, uses Node 24 already installed on Mac, fast startup with static icons.<br>**Cons:** Uses iOS Guided Access (or Wake Lock API) to keep the iPhone X screen awake indefinitely. | **Chosen (Approved by User)** |
| **B. Native iOS `SwiftUI + WKWebView` Sideloaded via Xcode + Node.js Mac Daemon** | Wraps the web UI inside an Xcode iOS app bundle setting `isIdleTimerDisabled = true`. | **Pros:** Native idle-timer lock in Swift.<br>**Cons:** Free Apple ID provisioning expires every **7 days**, forcing weekly USB Xcode re-builds — unacceptable for a permanent desk fixture. | Rejected |
| **C. Fork `ersinkoc/phonebox` (`.NET 10` C# Agent + Experimental iOS Shell)** | Installs `.NET 10 SDK`, adapts upstream C# desktop agent and widget system. | **Pros:** Reuses upstream pairing protocol.<br>**Cons:** `.NET 10` not installed on host; upstream targets Android/Windows first and still hits iOS 7-day signing if sideloaded; requires rewriting ~90% of macOS & AI Quota features. | Rejected |

---

## 5. Architecture & Detailed Design

### 5.1 High-Level Component Map

```
┌─────────────────────────────────────────────────────────────────────────┐
│ macOS Host (Node.js 24 TypeScript Daemon — http://0.0.0.0:8788)         │
│                                                                         │
│  ┌─────────────────────┐   ┌─────────────────────────────────────────┐  │
│  │ Static PWA & Icons  │   │ WebSocket Hub (/ws) + REST API (/api/*) │  │
│  │ • public/icons/*.webp│   └───────────────────┬─────────────────────┘  │
│  │ • manifest.webmanifest                       │                        │
│  └─────────────────────┘   ┌────────────────────▼────────────────────┐  │
│                            │ macOS Native Bridges                    │  │
│  ┌─────────────────────┐   │ • AppLauncher (open -a + System Events) │  │
│  │ Config & State      │   │ • AudioMicBridge (osascript CoreAudio)  │  │
│  │ • config/deck.json  │   │ • BrightnessBridge (Swift CoreDisplay)  │  │
│  │ • data/quota.json   │   │ • TelemetryBridge (CPU, Wi-Fi, Temp)    │  │
│  └─────────────────────┘   │ • MediaBridge (Spotify / Music JXA)     │  │
│                            │ • QuotaService (Claude + Antigravity)   │  │
│                            │ • ClaudeHookQueue (PreToolUse approval) │  │
│                            └─────────────────────────────────────────┘  │
└───────────────────────────────────────▲─────────────────────────────────┘
                                        │ Local Wi-Fi LAN WebSocket (ws://)
┌───────────────────────────────────────▼─────────────────────────────────┐
│ iPhone X (iOS 16.7 Safari Home-Screen Full-Bleed PWA — 812 × 375 pt)    │
│                                                                         │
│  ┌──────────────┐  ┌─────────────────────────────────────────────────┐  │
│  │ Touch-Zone   │  │ Dynamic Right Deck Stage                        │  │
│  │ Left Console │  │ • Mac Apps (4×2 1:1 3D Optical Keys + Strip)    │  │
│  │ 154px ⇄ 58px │  │ • Actions  (4×2 1:1 3D Optical Keys + Strip)    │  │
│  │ 3D Icons +   │  │ • AI Quota (Antigravity + Claude + Info/Switch) │  │
│  │ Corner Badges│  │ • StandBy  (Flip Clock | Braun+Focus | Vinyl)   │  │
│  │ Day/Night 3D │  │ • Interrupt: Claude Code CLI Approve / Deny     │  │
│  └──────────────┘  └─────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────────┘
```

### 5.2 Static 3D Icon Library & Deck Configuration (`config/deck.json`)
- **Pre-Bundled Icon Pack (`public/icons/`):**
  - Ships out-of-the-box with all **22 Real-Life 3D WebP icons** crafted and approved in V.10 (`nav_apps`, `nav_actions`, `nav_quota`, `nav_standby`, `nav_day`, `nav_night`, `antigravity`, `claude`, `vscode`, `iterm`, `chrome`, `docker`, `spotify`, `tableplus`, `act_passwords`, `act_automator`, `act_audio`, `act_activity`, `act_mission`, `act_screenshot`, `act_mic`, `act_facetime`), plus optional additional popular Mac dev icons (e.g. `arc`, `cursor`, `postman`, `figma`, `lark`, `xcode`) downloaded/bundled as static WebP assets.
  - Adding or swapping an app or action never scans `/Applications`; the user simply drops an image in `public/icons/` (or sets an HTTPS icon URL) and edits `config/deck.json` (which hot-reloads over WebSocket).

### 5.3 macOS Bridges
1. **App Launcher & Active App Tracker:**
   - **Launch / Focus:** Runs `/usr/bin/open -a "<bundleOrAppName>"` (supports fallback aliases, e.g., `Antigravity` / `Antigravity IDE`).
   - **Running & Frontmost State:** Lightweight background poll (every `2.5s`) via `osascript` (`System Events` foreground background-only=false process list) matching configured `macApps`, pushing diffs over WebSocket so running green LEDs and frontmost key underglow stay synced even when switching apps with `Cmd+Tab` on Mac.
2. **System Strip Bridges (`Wi-Fi`, `System`, `AirPods`, `Display`):**
   - **Wi-Fi:** Reads LAN IPv4 via `ipconfig getifaddr en0` (fallback `en1`) and link info; tapping `Wi-Fi` on iPhone X triggers a copy-IP-to-Mac-clipboard action or network status toast.
   - **System:** Computes real CPU utilization % from `os.cpus()` tick deltas every `2s` alongside thermal/pressure status.
   - **Audio & Mic:** Reads/sets output volume (`0–100`), mute state, and input mic volume (`0` muted vs restored level) via `osascript`, plus detects active Bluetooth/AirPods output device name (`system_profiler SPAudioDataType` cached / CoreAudio helper) to display `AirPods` or `MacBook` dynamically. Slider drags on iPhone X update UI optimistically at 60fps and throttle server commands to `~60ms`.
   - **Display Brightness:** Uses a tiny `30-line` Swift CLI binary (`bin/mac-brightness`, compiled once during setup via `swiftc` linking Apple's `DisplayServices` / `CoreGraphics` framework) to read and smoothly set built-in MacBook Retina display brightness (`0.05–1.0`), falling back gracefully on unsupported external monitors.
3. **Spotify / Apple Music Bridge (for `StandBy` → `Vinyl`):**
   - Polls active player (`Spotify` if running, else `Music`) every `2s` when `StandBy` is active, streaming real `playing` state (spins/pauses the 33⅓ RPM vinyl record and drops/lifts the aluminum tonearm!), `title`, `artist`, `progressPct`, and dominant accent color, while `Prev`, `Play/Pause`, and `Next` buttons control the real Mac player immediately.
4. **AI Quota Service (`Antigravity` + `Claude`):**
   - **Unified Persistent Store (`data/quota.json`) + Live Countdown Engine:** Stores the current snapshot for both **Antigravity** (`model`, `buckets`: `Gemini Models` & `Claude & GPT models` with `left` %, `resetsAt` ISO timestamp or duration, `gated`) and **Claude** (`accounts[]`: `email`, `org`, `plan`, `signIn`, `sessionUsed`, `sessionResetsAt`, `weeklyUsed`, `weeklyResetsAt`, `fableUsed`, `fableResetsAt`). The server and client continuously compute remaining time (`Resets in 1d 5h`, etc.) from `resetsAt`.
   - **Automatic + Frictionless Sync Sources:**
     1. **Claude Auto-Reader:** Optional background poller (`every 3m` + manual refresh) that reads configured Claude session/OAuth credentials (from macOS Keychain `Claude Code-credentials` or `config/claude-accounts.json` if provided) to query Claude's usage endpoint automatically, plus reads `~/.claude.json` / `~/.claude/` active account metadata (`email`, `org`, `plan`). Switching accounts (`1/2` button or `Switch Claude Profile` action key) switches the active profile in PhoneBox (and optionally runs a user-configured profile-switch script).
     2. **Quick-Sync REST API & Web Quick-Editor (`POST /api/quota` + `/setup` page on Mac):** Because internal IDE quota endpoints (like Antigravity's internal popup) may not expose a public third-party API, PhoneBox provides both a 1-line CLI/REST webhook (`curl` / scriptable update) **and** a clean quick-update drawer/page on Mac (`http://localhost:8788/setup`) so updating or calibrating Antigravity / Claude limits takes 3 seconds and broadcasts immediately to the iPhone X.
5. **Claude Code CLI Permission Hook (`POST /api/hooks/claude-permission`):**
   - Ships with a ready-to-use hook script (`bin/claude-permission-hook.mjs`) for `~/.claude/settings.json` (`PreToolUse`).
   - When triggered, broadcasts a `cli_prompt` event over WebSocket (waking the iPhone X stage into the orange-bordered **Claude CLI Permission** card showing the exact command, working directory, and account) and awaits the user's `Approve Run` or `Deny` tap (with automatic safe fallback to terminal prompt if no iPhone client is connected or if a timeout elapses).

### 5.4 iPhone X Full-Screen PWA & Desktop Preview Mode
- **True Full-Screen Viewport on iPhone X:**
  - Adapts V.10's interior layout (`Touch-Zone Left Console` + `Dynamic Right Deck Stage`) to fill `100vw × 100vh` (`100dvh`) edge-to-edge on iPhone X landscape (`812 × 375 pt`), padding strictly by `max(10px, env(safe-area-inset-left))` / `right` / `bottom` so the real hardware iPhone X notch never overlaps the sidebar.
- **Desktop Frame Preview Mode (`?frame=1` or auto on desktop screens `> 950px` toggleable):**
  - When opened in Chrome/Safari on the MacBook itself, offers the realistic V.10 iPhone X hardware chassis preview (plus a Quick Setup / QR Pairing modal showing the `http://<MAC_LAN_IP>:8788` QR code to scan right from the iPhone X camera!).
- **Resilience & OLED Care:**
  - Auto-reconnecting WebSocket client with subtle connection dot indicator (`emerald` = live Mac link, `amber` = reconnecting) — never flashes jarring full-screen error modals during brief Wi-Fi blips.
  - Imperceptible `±2px` CSS transform pixel-shift every 60 seconds to prevent static OLED subpixel wear.
  - agenda items on `StandBy -> Flip Clock` read from `config/deck.json` (editable via `/setup`).

---

## 6. What Is Left to the Builder

- Exact TypeScript project layout (`src/server/`, `src/shared/`, `public/`), dev/start scripts (`npm run dev`, `npm start`), and optional `launchd` (`com.phonebox.daemon.plist`) helper command so the daemon can auto-start on Mac login.
- Exact WebSocket JSON message schema, reconnect backoff timings (`500ms → 3000ms`), and slider throttle intervals.
- Exact compilation/fallback wrapper for `bin/mac-brightness` so the server still starts cleanly even if `DisplayServices` isn't available on an external monitor.
- Visual QR-code generator on `/setup` for 1-scan onboarding from the iPhone X camera.
