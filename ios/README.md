# PhoneBox iOS shell

A full-screen WKWebView on the daemon's page. It exists because iOS 16 launches home-screen web apps in landscape
with a 44px strip at the bottom that the page cannot draw into. The app also keeps the screen awake and stays landscape.

```sh
brew install xcodegen
cd ios
# set DEVELOPMENT_TEAM in project.yml to your Apple team ID (Xcode → Settings → Accounts)
cp PhoneBox/Config.example.xcconfig PhoneBox/Config.xcconfig   # paste the daemon's pairing link
xcodegen
xcodebuild -project PhoneBox.xcodeproj -scheme PhoneBox -destination 'generic/platform=iOS' -allowProvisioningUpdates build
```

Install on the phone with Xcode (Run) or `xcrun devicectl device install app --device <id> <path to PhoneBox.app>`.
With a free Apple ID the signature lasts 7 days; rebuild and reinstall when the app stops opening.
