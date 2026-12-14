import AppKit
import WebKit

final class WorkspaceApp: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    private var origin: URL?
    private var window: NSWindow!
    private let status = NSTextField(labelWithString: "")
    private let web = WKWebView()
    private let fallback = "http://127.0.0.1:4120"
    private var statusHeight: NSLayoutConstraint?
    private var localServer: Process?
    private var startupAttempts = 0

    func applicationDidFinishLaunching(_ notification: Notification) {
        window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1150, height: 790),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.title = "Personal Workspace"
        window.minSize = NSSize(width: 500, height: 360)
        window.center()

        installMenus()
        status.textColor = .secondaryLabelColor
        status.lineBreakMode = .byTruncatingTail
        status.setAccessibilityLabel("Connection status")
        web.navigationDelegate = self
        web.uiDelegate = self

        let content = NSView()
        window.contentView = content
        for view in [web, status] {
            content.addSubview(view)
            view.translatesAutoresizingMaskIntoConstraints = false
        }
        let height = status.heightAnchor.constraint(equalToConstant: 0)
        statusHeight = height
        NSLayoutConstraint.activate([
            web.topAnchor.constraint(equalTo: content.topAnchor),
            web.leadingAnchor.constraint(equalTo: content.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: content.trailingAnchor),
            web.bottomAnchor.constraint(equalTo: status.topAnchor),
            status.leadingAnchor.constraint(equalTo: content.leadingAnchor, constant: 12),
            status.trailingAnchor.constraint(equalTo: content.trailingAnchor, constant: -12),
            status.bottomAnchor.constraint(equalTo: content.bottomAnchor),
            height
        ])
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        connect(UserDefaults.standard.string(forKey: "workspaceOrigin") ?? fallback)
    }

    private func installMenus() {
        let menu = NSMenu()
        NSApp.mainMenu = menu
        let appMenu = NSMenuItem()
        menu.addItem(appMenu)
        appMenu.submenu = NSMenu(title: "Personal Workspace")
        appMenu.submenu?.addItem(withTitle: "Quit Personal Workspace", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")

        let edit = NSMenuItem()
        menu.addItem(edit)
        edit.submenu = NSMenu(title: "Edit")
        for (title, action, key) in [("Undo", "undo:", "z"), ("Cut", "cut:", "x"),
                                     ("Copy", "copy:", "c"), ("Paste", "paste:", "v"),
                                     ("Select All", "selectAll:", "a")] {
            edit.submenu?.addItem(withTitle: title, action: NSSelectorFromString(action), keyEquivalent: key)
        }

        let workspace = NSMenuItem()
        menu.addItem(workspace)
        workspace.submenu = NSMenu(title: "Workspace")
        for (title, action, key) in [("Server Settings…", #selector(settings), ","),
            ("Reload", #selector(reload), "r"), ("Go Back", #selector(goBack), "["),
            ("Open in Browser", #selector(openInBrowser), "")] {
            workspace.submenu?.addItem(withTitle: title, action: action, keyEquivalent: key).target = self
        }
    }

    private func message(_ text: String) {
        status.stringValue = text
        statusHeight?.constant = text.isEmpty ? 0 : 25
    }

    @objc private func settings() {
        let dialog = NSAlert()
        dialog.messageText = "Workspace server"
        dialog.informativeText = "Use the same workspace address on all your devices."
        dialog.addButton(withTitle: "Connect")
        dialog.addButton(withTitle: "Cancel")
        let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 330, height: 24))
        field.stringValue = origin?.absoluteString ?? fallback
        field.setAccessibilityLabel("Workspace address")
        dialog.accessoryView = field
        dialog.window.initialFirstResponder = field
        dialog.beginSheetModal(for: window) { result in
            if result == .alertFirstButtonReturn { self.connect(field.stringValue) }
        }
    }

    private func baseURL(_ raw: String) -> URL? {
        guard var parts = URLComponents(string: raw.trimmingCharacters(in: .whitespacesAndNewlines)),
              let scheme = parts.scheme?.lowercased(),
              let host = parts.host?.lowercased(), !host.isEmpty,
              parts.user == nil, parts.password == nil,
              scheme == "https" || (scheme == "http" && ["localhost", "127.0.0.1", "[::1]", "::1"].contains(host))
        else { return nil }
        parts.scheme = scheme
        parts.host = host
        if parts.port == (scheme == "https" ? 443 : 80) { parts.port = nil }
        parts.path = ""
        parts.query = nil
        parts.fragment = nil
        return parts.url
    }

    private func sameWorkspace(_ url: URL) -> Bool {
        guard let origin, let target = baseURL(url.absoluteString) else { return false }
        return origin == target
    }

    private func connect(_ value: String) {
        guard let target = baseURL(value) else {
            message("Enter an HTTPS workspace address or a loopback address on this Mac.")
            return
        }
        origin = target
        startupAttempts = 0
        UserDefaults.standard.set(target.absoluteString, forKey: "workspaceOrigin")
        message("Opening workspace…")
        web.load(URLRequest(url: target))
    }

    @objc private func goBack() { web.goBack() }
    @objc private func reload() {
        if web.url == nil, let origin { connect(origin.absoluteString) }
        else { web.reload() }
    }
    @objc private func openInBrowser() {
        if let url = web.url ?? origin { openExternal(url) }
    }

    private func openExternal(_ url: URL) {
        guard ["https", "http"].contains(url.scheme?.lowercased() ?? ""),
              url.user == nil, url.password == nil else { return }
        NSWorkspace.shared.open(url)
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url else { decisionHandler(.cancel); return }
        if navigationAction.targetFrame?.isMainFrame == false {
            decisionHandler(.allow)
        } else if sameWorkspace(url) {
            if navigationAction.shouldPerformDownload { decisionHandler(.download) }
            else if navigationAction.targetFrame == nil {
                decisionHandler(.cancel)
                webView.load(navigationAction.request)
            } else { decisionHandler(.allow) }
        } else {
            decisionHandler(.cancel)
            if navigationAction.navigationType == .linkActivated { openExternal(url) }
            else { message("To continue on another site, use Workspace → Open in Browser.") }
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        guard response.isForMainFrame, let url = response.response.url else { decisionHandler(.allow); return }
        guard sameWorkspace(url) else {
            message("To continue on another site, use Workspace → Open in Browser.")
            decisionHandler(.cancel)
            return
        }
        let attachment = (response.response as? HTTPURLResponse)?
            .value(forHTTPHeaderField: "Content-Disposition")?.lowercased().hasPrefix("attachment") == true
        decisionHandler(attachment || !response.canShowMIMEType ? .download : .allow)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        message("")
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        let code = (error as NSError).code
        guard code != NSURLErrorCancelled else { return }
        guard code == NSURLErrorCannotConnectToHost, origin?.absoluteString == fallback,
              startupAttempts < 6,
              let launcher = UserDefaults.standard.string(forKey: "localLauncherPath"),
              FileManager.default.isExecutableFile(atPath: launcher) else {
            message("Could not open the workspace. Check Workspace → Server Settings or try Reload.")
            return
        }
        if startupAttempts == 0, localServer?.isRunning != true {
            let process = Process()
            process.executableURL = URL(fileURLWithPath: launcher)
            process.standardOutput = FileHandle.nullDevice
            process.standardError = FileHandle.nullDevice
            do { try process.run(); localServer = process }
            catch { message("Could not start the local workspace."); return }
        }
        startupAttempts += 1
        message("Starting your workspace…")
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in
            guard let self, self.origin?.absoluteString == self.fallback, let retryURL = self.origin else { return }
            self.web.load(URLRequest(url: retryURL))
        }
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
                  suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = suggestedFilename
        panel.beginSheetModal(for: window) { result in
            completionHandler(result == .OK ? panel.url : nil)
        }
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.beginSheetModal(for: window) { result in
            completionHandler(result == .OK ? panel.urls : nil)
        }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let dialog = NSAlert()
        dialog.messageText = message
        dialog.addButton(withTitle: "Continue")
        dialog.addButton(withTitle: "Cancel")
        dialog.beginSheetModal(for: window) { completionHandler($0 == .alertFirstButtonReturn) }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
}

let delegate = WorkspaceApp()
let application = NSApplication.shared
application.setActivationPolicy(.regular)
application.delegate = delegate
application.run()
