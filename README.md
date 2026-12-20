# PhoneBox Mac

A spare iPhone X as a Stream Deck for your Mac. It connects over Wi-Fi and needs no app install and no cloud.

## Requirements

- macOS with Node 24+ (`node --version`); it runs the `.ts` files directly, so there is nothing to `npm install`.
- Xcode Command Line Tools (`xcode-select --install`) for `swiftc`, which builds the brightness helper.

## Run

```sh
git clone https://github.com/binhtnpd02943/phone-box.git
cd phone-box
npm start
```

The terminal prints a link like `http://192.168.x.x:8788/?t=<token>`.

1. Make sure the iPhone is on the same Wi-Fi as the Mac.
2. On the iPhone, open the link in Safari, then choose **Share → Add to Home Screen**.
3. Go to **Settings → Display & Brightness → Auto-Lock → Never** and stand the phone in landscape.

The token is stored in `data/token`. If you delete that file, a new token is created and every paired phone has to open the new link.

To preview with the iPhone frame on the Mac, open `http://localhost:8788/?frame=1&t=<token>`.

On iOS 16 the home-screen web app leaves a 44px strip at the bottom in landscape. The optional native shell in [`ios/`](ios/README.md) fixes that.

## Start at login

```sh
npm run autostart:install     # launchd agent com.phonebox.daemon, logs in data/daemon.log
npm run autostart:uninstall
```

Run it again after switching Node versions, because the agent points at the current `node` binary.

## Claude Code approvals

`npm run hook:install` adds the PhoneBox hooks to `~/.claude/settings.json` and backs up the old file to `settings.json.phonebox.bak`. After that, Claude Code permission prompts show up on the iPhone while PhoneBox is open there. If the phone isn't connected, Claude asks in the terminal as usual. To remove the hooks, run `npm run hook:uninstall`.

## Configure

Edit `config/deck.json` and restart the daemon.

- `apps`: the `bundleId` comes from `osascript -e 'id of app "Name"'`. Every 8 apps form one page; swipe to switch pages.
- `actions`: each action has a `kind`:

| kind | What it does |
|---|---|
| `lock` | Sleeps the display, which locks the Mac if a password is required on wake |
| `shell` | Runs `command` in `cwd` and shows a pass/fail toast |
| `kill-port` | Kills the process listening on `port` |
| `screenshot` | Region capture to the clipboard; you drag the region on the Mac |
| `mic` | Mutes the microphone, and restores the previous level when unmuted |
| `shortcut` | Runs an Apple Shortcut named `shortcut`, which you create in the Shortcuts app |
| `open` | Opens a URL or file in `target` |
| `sound-settings` | Opens Sound settings |

- `agenda`: the two items shown on the StandBy flip clock: `{ "title", "time", "accent" }`.
- `weather` (optional): `{ "lat": 10.78, "lon": 106.70 }`. When set, the flip clock shows the temperature from Open-Meteo.

## macOS permissions

- **Brightness** works only on the built-in display. It uses `bin/mac-helper`, which is compiled from `src/server/mac/helper.swift` on the first run.
- **Spotify / Music**: the first time the Vinyl face reads or controls the player, macOS asks to allow automation. Click Allow.
- **Shortcuts** that control other apps ask for permission the first time they run.

## Test

```sh
npm test
```
