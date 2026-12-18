# iPhone battery in the rail: design

Mock: `docs/mockups/iphone-x-v15-battery.html` (approach A, plus the three extras).

## Why

The PhoneBox app hides the iOS status bar so the deck can run edge to edge. That also hides the battery. The phone sits on the
desk all day, and the user cannot tell how much charge it has, or whether the cable has worked loose.

## Goals

- The battery percentage is always visible on every screen, in a small corner.
- It sits under the rail clock, in place of the green dot (approach A, the user's pick).
  - In the compact rail: the battery glyph and `78%` under `17:04`.
  - In the expanded rail: the glyph and `78%` in front of "MacBook Pro" on the line under the clock.
- Colour by state:
  - normal: ink colour
  - charging: green, with a bolt
  - under 20%: amber
  - under 10% and unplugged: red
- Extra 1. While charging, a slow light sweep runs across the fill. It stops at 100%, leaving only the green bolt. It is
  disabled under reduced motion.
- Extra 2. When the phone is unplugged, the deck's existing HUD island shows "iPhone đã rút sạc · 78%" once. While unplugged,
  it warns once each when the level crosses 20% and 10%. These warnings re-arm after the phone has charged above the mark
  again.
- Extra 3. Tapping the battery opens a small card for about 2 seconds, in the deck's Bento language: a letterspaced cap, a
  thin big numeral, 20 ticks, and one line of text.
  - Charging: "Đầy sau ~35 phút".
  - Unplugged: "Còn khoảng 3 giờ".
  - Until there is enough data for an estimate: "đang tính…".

## Non-goals

- No battery history, chart, or battery-health information.
- No push notification when the app is in the background. The deck is always in the foreground with the screen awake.
- No battery for the Mac.

## Anti-goals

- It must never show a wrong number confidently. With no data (Safari, an older app build, or the simulator's level of -1),
  the rail keeps today's green dot and shows no battery.
- It must not repeat the warning on every 1% change.

## Constraints

- **Safari cannot read the battery.** Only the native shell (`ios/PhoneBox/App.swift`) can, through `UIDevice`. Using the
  battery therefore needs a rebuild and reinstall of the app. A free Apple ID signature lasts 7 days.
- **iPhone X stops at iOS 16, and on iOS 16 `UIDevice.batteryLevel` moves in 5% steps.** The status bar shows 1%; the app
  only gets 75, 80, 85…
  - So the corner shows 5% steps.
  - Time estimates need at least one 5% step before they appear, roughly 5 to 15 minutes after plugging in or unplugging.

## Approaches

1. **The native app reads `UIDevice` and pushes it to the page.** Chosen.
   - Works over Wi-Fi.
   - Knows the plug state instantly, which is what Extra 2 needs.
   - Cost: 5% steps on iOS 16, and an app rebuild.
2. **The Mac reads the phone over USB** (libimobiledevice `ideviceinfo -q com.apple.mobile.battery`). Rejected.
   - It gives 1% steps.
   - But it only works while the phone is cabled to the Mac.
   - It goes blind exactly when the phone is unplugged, which defeats the main point.
   - It also needs a new Homebrew dependency.
3. **An iOS Shortcuts automation POSTs the level to the daemon.** Rejected.
   - It only fires on fixed triggers.
   - It needs manual setup on the phone.
   - It is no more precise than approach 1.

## How (decided)

- **App side (`App.swift`).**
  - Set `UIDevice.current.isBatteryMonitoringEnabled = true`.
  - Observe `batteryLevelDidChangeNotification` and `batteryStateDidChangeNotification`.
  - On each change, and after every page load (`didFinish`), call
    `evaluateJavaScript("window.pbBattery?.({level: 78, state: 'charging'})")`.
  - `state` is one of `unplugged`, `charging`, `full`, `unknown`.
  - A level below 0 or state `unknown` sends nothing.
- **Page side.**
  - `window.pbBattery` stores `state.battery = { level, state, at }` and re-renders only the rail.
  - It records transitions for the HUD warnings.
  - It keeps level samples since the last plug change, for the estimate.
- **Estimate.**
  - The rate is the level change divided by the time between the first and the latest sample since the last plug change.
  - It needs at least one level step.
  - Charging: minutes to 100. Unplugged: minutes to 0. Rounded to 5 minutes under an hour, otherwise whole hours.
- The daemon and the server are untouched: the data goes from the app straight into its own page.

## Left to the builder

- Exact pixel sizes, within what the mock shows.
- Where the small battery-render helper lives: a new `public/battery.js`, loaded like `pace.js`.
- Unit tests for the pure parts: colour by state, warning thresholds and re-arming, and the estimate formatting.

## Change on 2026-12-18: the source is iOS Shortcuts, not the native app

Xcode 27 cannot pair with or deploy to the iOS 16 iPhone X; the native shell was never actually installed, and the phone runs
the Safari home-screen app. The user chose approach 3.

- Two iPhone shortcuts ("PhoneBox sạc", "PhoneBox rút sạc") run Get Battery Level → Get Contents of URL
  `GET /api/battery?t=<token>&state=charging|unplugged&level=<n>`.
- Personal automations run them on charger connect/disconnect and on battery level crossing marks (e.g. 50/20/10 down,
  50/80/95 up).
- The daemon validates the report, keeps the last one, broadcasts SSE `battery`, and replays it to each new page. The page
  feeds it to the same `pbBattery`.
- The Mac is not signed into iCloud, so shortcuts cannot be signed and sent. Setup is a page, `/battery-setup.html?t=…`,
  opened on the iPhone from a QR code, with copy buttons for both links.
- The level is 1% exact, but it only updates at the chosen triggers.
