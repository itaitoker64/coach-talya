import SwiftUI
import WebKit
import WidgetKit

final class WebController: NSObject, ObservableObject, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate {
    static let host = "coach-talya.vercel.app"
    private static let hash = try! NSRegularExpression(pattern: "^[a-z0-9-]{1,40}$")
    let view: WKWebView

    override init() {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.websiteDataStore = .default()
        config.applicationNameForUserAgent = "CoachTalyaiOS/1"
        // App-bound domain (Info.plist WKAppBoundDomains): needed for the site's service worker, i.e. offline use.
        config.limitsNavigationsToAppBoundDomains = true
        let content = WKUserContentController()
        config.userContentController = content
        view = WKWebView(frame: .zero, configuration: config)
        super.init()
        content.add(WeakHandler(self), name: "widget")
        content.add(WeakHandler(self), name: "share")
        if let url = Bundle.main.url(forResource: "bridge", withExtension: "js"), let js = try? String(contentsOf: url, encoding: .utf8) {
            content.addUserScript(WKUserScript(source: js, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        view.navigationDelegate = self
        view.uiDelegate = self
        view.allowsBackForwardNavigationGestures = true
        view.scrollView.contentInsetAdjustmentBehavior = .never
        view.isOpaque = false
        view.backgroundColor = UIColor(Palette.bg)
        view.load(URLRequest(url: URL(string: "https://\(Self.host)/")!))
    }

    private var loaded = false
    private var pendingHash: String?

    /// From the widgets (coachtalya://training, coachtalya://quick-water-250 …). On a cold start the page is not there
    /// yet, so the hash waits for the first page load.
    func open(hash: String?) {
        guard let h = hash, Self.hash.firstMatch(in: h, range: NSRange(h.startIndex..., in: h)) != nil else { return }
        if loaded { view.evaluateJavaScript("location.hash='#\(h)'") } else { pendingHash = h }
    }

    func webView(_ w: WKWebView, didFinish navigation: WKNavigation!) {
        loaded = true
        if let h = pendingHash {
            pendingHash = nil
            view.evaluateJavaScript("location.hash='#\(h)'")
        }
    }

    /// Back in the app: ask the site for its newest version (the service worker then switches, as in the browser).
    func resumed() {
        view.evaluateJavaScript("navigator.serviceWorker&&navigator.serviceWorker.getRegistration().then(function(r){r&&r.update()}).catch(function(){})")
    }

    // MARK: messages from the page

    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        guard m.frameInfo.isMainFrame, m.frameInfo.securityOrigin.host == Self.host else { return }
        switch m.name {
        case "widget":
            if let s = m.body as? String, WidgetStore.save(s) { WidgetCenter.shared.reloadAllTimelines() }
        case "share":
            if let b = m.body as? [String: Any] { share(b) }
        default:
            break
        }
    }

    private func share(_ b: [String: Any]) {
        var items: [Any] = []
        if let data = b["data"] as? String, !data.isEmpty, let bytes = Data(base64Encoded: data), bytes.count <= 15_000_000,
           let name = b["name"] as? String, !name.isEmpty {
            let safe = String(name.map { $0.isLetter || $0.isNumber || ".-_".contains($0) ? $0 : "_" }.prefix(80))
            let dir = FileManager.default.temporaryDirectory.appendingPathComponent("shared", isDirectory: true)
            try? FileManager.default.removeItem(at: dir)
            try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            let url = dir.appendingPathComponent(safe)
            if (try? bytes.write(to: url)) != nil { items.append(url) }
        }
        if let t = b["text"] as? String, !t.isEmpty { items.append(t) }
        guard !items.isEmpty, let top = topController() else { return }
        let vc = UIActivityViewController(activityItems: items, applicationActivities: nil)
        vc.popoverPresentationController?.sourceView = view
        vc.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
        top.present(vc, animated: true)
    }

    private func topController() -> UIViewController? {
        var c = view.window?.rootViewController
        while let p = c?.presentedViewController { c = p }
        return c
    }

    // MARK: navigation — the site stays in the app, everything else opens outside

    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = a.request.url else { return decisionHandler(.cancel) }
        if url.host == Self.host || ["about", "blob", "data"].contains(url.scheme ?? "") { return decisionHandler(.allow) }
        UIApplication.shared.open(url)
        decisionHandler(.cancel)
    }

    func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = a.request.url { UIApplication.shared.open(url) }
        return nil
    }

    // The page uses alert() and confirm() (e.g. "Reset workout"); a WKWebView shows nothing unless the app does.
    func webView(_ w: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        guard let top = topController() else { return completionHandler() }
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        top.present(a, animated: true)
    }

    func webView(_ w: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        guard let top = topController() else { return completionHandler(false) }
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: String(localized: "cancel"), style: .cancel) { _ in completionHandler(false) })
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        top.present(a, animated: true)
    }

    func webView(_ w: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        guard let top = topController() else { return completionHandler(nil) }
        let a = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
        a.addTextField { $0.text = defaultText }
        a.addAction(UIAlertAction(title: String(localized: "cancel"), style: .cancel) { _ in completionHandler(nil) })
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(a.textFields?.first?.text) })
        top.present(a, animated: true)
    }
}

/// WKUserContentController keeps its handlers strongly; this avoids a retain cycle with the controller.
private final class WeakHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ t: WKScriptMessageHandler) { target = t }
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        target?.userContentController(c, didReceive: m)
    }
}
