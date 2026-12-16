// Native bits macOS exposes no CLI for. Compiled once to bin/mac-helper by src/server/mac.ts.
//   mac-helper status      -> {"bri":0.8,"thermal":0,"out":"MacBook Pro Speakers"}
//   mac-helper bri 0.64    -> sets built-in display brightness (0...1)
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
default:
  FileHandle.standardError.write("usage: mac-helper status | bri <0..1>\n".data(using: .utf8)!)
  exit(2)
}
