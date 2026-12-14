import SwiftUI

/// The whole app is the website (coach-talya.vercel.app) in a WKWebView, so every website deploy reaches the iPhone
/// app by itself. The app adds the home-screen widget, sharing, and deep links from the widget (coachtalya://training).
@main
struct CoachTalyaApp: App {
    @StateObject private var web = WebController()
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            WebContainer(controller: web)
                .background(Palette.bg)
                .onOpenURL { web.open(hash: $0.host) }
                .onChange(of: phase) { _, now in if now == .active { web.resumed() } }
        }
    }
}

struct WebContainer: UIViewRepresentable {
    let controller: WebController
    func makeUIView(context: Context) -> UIView {
        let v = UIView()
        v.backgroundColor = UIColor(Palette.bg)
        controller.view.translatesAutoresizingMaskIntoConstraints = false
        v.addSubview(controller.view)
        NSLayoutConstraint.activate([
            controller.view.leadingAnchor.constraint(equalTo: v.leadingAnchor),
            controller.view.trailingAnchor.constraint(equalTo: v.trailingAnchor),
            controller.view.topAnchor.constraint(equalTo: v.safeAreaLayoutGuide.topAnchor),
            controller.view.bottomAnchor.constraint(equalTo: v.bottomAnchor),
        ])
        return v
    }
    func updateUIView(_ uiView: UIView, context: Context) {}
}
