import UIKit
import WebKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
  var window: UIWindow?

  func application(_ app: UIApplication, didFinishLaunchingWithOptions opts: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
    window = UIWindow(frame: UIScreen.main.bounds)
    window?.rootViewController = DeckViewController()
    window?.makeKeyAndVisible()
    app.isIdleTimerDisabled = true // a desk deck should never dim or lock
    return true
  }
}

/// The daemon's page edge to edge. The page reads the notch and home-bar insets itself (viewport-fit=cover).
final class DeckViewController: UIViewController, WKNavigationDelegate {
  private static let retryDelay: TimeInterval = 3
  private let web = WKWebView(frame: .zero, configuration: WKWebViewConfiguration())
  private lazy var deckURL: URL? = (Bundle.main.object(forInfoDictionaryKey: "PBURL") as? String).flatMap(URL.init(string:))

  override var prefersStatusBarHidden: Bool { true }
  override var prefersHomeIndicatorAutoHidden: Bool { true }
  override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .landscape }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .black
    web.isOpaque = false
    web.backgroundColor = .black
    web.scrollView.isScrollEnabled = false
    web.scrollView.bounces = false
    web.scrollView.contentInsetAdjustmentBehavior = .never
    web.navigationDelegate = self
    web.frame = view.bounds
    web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    view.addSubview(web)
    NotificationCenter.default.addObserver(self, selector: #selector(reloadIfBlank), name: UIApplication.willEnterForegroundNotification, object: nil)
    // the status bar is hidden, so the page draws the battery itself (window.pbBattery)
    UIDevice.current.isBatteryMonitoringEnabled = true
    NotificationCenter.default.addObserver(self, selector: #selector(reportBattery), name: UIDevice.batteryLevelDidChangeNotification, object: nil)
    NotificationCenter.default.addObserver(self, selector: #selector(reportBattery), name: UIDevice.batteryStateDidChangeNotification, object: nil)
    load()
  }

  private func load() {
    guard let url = deckURL else { showError("PB_URL is missing: set it in ios/PhoneBox/Config.xcconfig and rebuild."); return }
    web.load(URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 10))
  }

  @objc private func reloadIfBlank() {
    if web.url == nil || web.isLoading == false && web.title?.isEmpty != false { load() }
  }

  /// iOS 16 reports the level in 5% steps. Unknown state or level (simulator) sends nothing, and the page keeps its green dot.
  @objc private func reportBattery() {
    let device = UIDevice.current
    let level = Int((device.batteryLevel * 100).rounded())
    let state: String
    switch device.batteryState {
    case .unplugged: state = "unplugged"
    case .charging: state = "charging"
    case .full: state = "full"
    default: return
    }
    guard level >= 0 else { return }
    web.evaluateJavaScript("window.pbBattery?.({level: \(level), state: '\(state)'})")
  }

  func webView(_ webView: WKWebView, didFinish nav: WKNavigation!) { reportBattery() }

  // The Mac may be asleep or on another network: keep trying instead of showing a dead screen.
  func webView(_ webView: WKWebView, didFailProvisionalNavigation nav: WKNavigation!, withError error: Error) { retry(error) }
  func webView(_ webView: WKWebView, didFail nav: WKNavigation!, withError error: Error) { retry(error) }
  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { load() }

  private func retry(_ error: Error) {
    showError("Waiting for the Mac… (\(error.localizedDescription))")
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.retryDelay) { [weak self] in self?.load() }
  }

  private func showError(_ text: String) {
    let safe = text.replacingOccurrences(of: "<", with: "&lt;")
    web.loadHTMLString("<body style='margin:0;background:#000;color:#8e8e93;font:15px -apple-system;display:grid;place-items:center;height:100vh'>\(safe)</body>", baseURL: nil)
  }
}
