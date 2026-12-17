// Native bits macOS exposes no CLI for. Compiled once to bin/mac-helper by src/server/mac.ts.
//   mac-helper status      -> {"bri":0.8,"thermal":0,"out":"MacBook Pro Speakers"}
//   mac-helper bri 0.64    -> sets built-in display brightness (0...1)
//   mac-helper icon <bundle id> <light|dark> <px> <out.png> -> the app's Dock icon in that appearance, cropped to its shape
import AppKit
import CoreAudio
import CoreGraphics
import Foundation

typealias GetBrightness = @convention(c) (CGDirectDisplayID, UnsafeMutablePointer<Float>) -> Int32
typealias SetBrightness = @convention(c) (CGDirectDisplayID, Float) -> Int32

let ds = dlopen("/System/Library/PrivateFrameworks/DisplayServices.framework/DisplayServices", RTLD_NOW)
func sym<T>(_ name: String, _: T.Type) -> T? {
  guard let ds, let p = dlsym(ds, name) else { return nil }
  return unsafeBitCast(p, to: T.self)
}

func brightness() -> Float? {
  var v: Float = 0
  guard let get = sym("DisplayServicesGetBrightness", GetBrightness.self),
        get(CGMainDisplayID(), &v) == 0 else { return nil }
  return v
}

func outputName() -> String {
  var addr = AudioObjectPropertyAddress(
    mSelector: kAudioHardwarePropertyDefaultOutputDevice,
    mScope: kAudioObjectPropertyScopeGlobal,
    mElement: kAudioObjectPropertyElementMain)
  var dev = AudioDeviceID(0)
  var size = UInt32(MemoryLayout<AudioDeviceID>.size)
  guard AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &addr, 0, nil, &size, &dev) == 0 else { return "Audio" }
  addr.mSelector = kAudioObjectPropertyName
  var name: Unmanaged<CFString>?
  size = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
  guard AudioObjectGetPropertyData(dev, &addr, 0, nil, &size, &name) == 0, let n = name else { return "Audio" }
  return n.takeRetainedValue() as String
}

/// The macOS icon grid draws the shape in the middle 824 of 1024 px; drawing larger than the canvas crops to it.
func writeIcon(bundleId: String, dark: Bool, px: Int, to out: String) -> Bool {
  guard let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: bundleId),
        let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px, bitsPerSample: 8, samplesPerPixel: 4,
                                   hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0),
        let ctx = NSGraphicsContext(bitmapImageRep: rep) else { return false }
  // NSWorkspace applies the system icon style (System Settings › Icon & widget style), which can force dark icons;
  // the light deck wants the app's own artwork, read from its bundle (icns or asset catalog)
  let bundle = Bundle(url: url)
  let name = (bundle?.infoDictionary?["CFBundleIconName"] ?? bundle?.infoDictionary?["CFBundleIconFile"]) as? String
  let own = dark ? nil : name.flatMap { bundle?.image(forResource: $0) }
  let icon = own ?? NSWorkspace.shared.icon(forFile: url.path)
  let side = CGFloat(px) * 1024 / 824
  let inset = (side - CGFloat(px)) / 2
  NSAppearance(named: dark ? .darkAqua : .aqua)!.performAsCurrentDrawingAppearance {
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = ctx
    icon.draw(in: NSRect(x: -inset, y: -inset, width: side, height: side))
    NSGraphicsContext.restoreGraphicsState()
  }
  guard let png = rep.representation(using: .png, properties: [:]) else { return false }
  return (try? png.write(to: URL(fileURLWithPath: out))) != nil
}

let args = CommandLine.arguments
switch args.count > 1 ? args[1] : "" {
case "status":
  var out: [String: Any] = ["thermal": ProcessInfo.processInfo.thermalState.rawValue, "out": outputName()]
  if let b = brightness() { out["bri"] = b }
  let data = try! JSONSerialization.data(withJSONObject: out)
  print(String(data: data, encoding: .utf8)!)
case "bri":
  guard args.count > 2, let v = Float(args[2]), let set = sym("DisplayServicesSetBrightness", SetBrightness.self),
        set(CGMainDisplayID(), min(max(v, 0), 1)) == 0 else { exit(1) }
case "icon":
  guard args.count > 5, let px = Int(args[4]), (16...1024).contains(px),
        writeIcon(bundleId: args[2], dark: args[3] == "dark", px: px, to: args[5]) else { exit(1) }
default:
  FileHandle.standardError.write("usage: mac-helper status | bri <0..1> | icon <bundle id> <light|dark> <px> <out.png>\n".data(using: .utf8)!)
  exit(2)
}
