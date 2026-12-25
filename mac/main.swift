import AppKit
import AVFoundation
import Speech

func join(_ a: String, _ b: String) -> String {
    let x = a.trimmingCharacters(in: .whitespacesAndNewlines)
    let y = b.trimmingCharacters(in: .whitespacesAndNewlines)
    if x.isEmpty { return y }
    if y.isEmpty { return x }
    return x + " " + y
}

// Keeps the reason for any failure in ~/Library/Logs/Talkbox.log (never what was said).
func log(_ message: String) {
    let url = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Logs/Talkbox.log")
    let line = Data("\(Date()) \(message)\n".utf8)
    if let file = try? FileHandle(forWritingTo: url) {
        file.seekToEndOfFile()
        file.write(line)
        file.closeFile()
    } else {
        try? line.write(to: url)
    }
}

// Audio interfaces can have many inputs; mix them all into one channel so none is missed.
func mono(_ buffer: AVAudioPCMBuffer) -> (AVAudioPCMBuffer, Float)? {
    guard let input = buffer.floatChannelData,
          let format = AVAudioFormat(standardFormatWithSampleRate: buffer.format.sampleRate, channels: 1),
          let out = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: buffer.frameLength),
          let target = out.floatChannelData?[0] else { return nil }
    out.frameLength = buffer.frameLength
    let channels = Int(buffer.format.channelCount)
    var peak: Float = 0
    for i in 0..<Int(buffer.frameLength) {
        var sum: Float = 0
        for c in 0..<channels {
            sum += buffer.format.isInterleaved ? input[0][i * channels + c] : input[c][i]
        }
        target[i] = max(-1, min(1, sum))
        peak = max(peak, abs(sum))
    }
    return (out, peak)
}

// Panels that float over everything without taking over from the app you're in.
final class FloatingPanel: NSPanel {
    var takesKeyboard = false
    override var canBecomeKey: Bool { takesKeyboard }

    init(frame: NSRect, style: NSWindow.StyleMask) {
        super.init(contentRect: frame, styleMask: style.union(.nonactivatingPanel), backing: .buffered, defer: false)
        isFloatingPanel = true
        level = .statusBar
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        hidesOnDeactivate = false
        isReleasedWhenClosed = false
    }
}

final class MicButton: NSView {
    var onClick: () -> Void = {}
    var onMoved: () -> Void = {}
    var listening = false { didSet { needsDisplay = true } }
    private var start = NSPoint.zero
    private var origin = NSPoint.zero
    private var dragged = false

    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    override func draw(_ dirtyRect: NSRect) {
        (listening ? NSColor.systemRed : NSColor(white: 0.12, alpha: 0.92)).setFill()
        NSBezierPath(ovalIn: bounds.insetBy(dx: 2, dy: 2)).fill()
        let config = NSImage.SymbolConfiguration(pointSize: 22, weight: .medium)
        if let icon = NSImage(systemSymbolName: "mic.fill", accessibilityDescription: "Mic")?
            .withSymbolConfiguration(config) {
            let s = icon.size
            let white = NSImage(size: s, flipped: false) { rect in
                icon.draw(in: rect)
                NSColor.white.set()
                rect.fill(using: .sourceAtop)
                return true
            }
            white.draw(in: NSRect(x: (bounds.width - s.width) / 2, y: (bounds.height - s.height) / 2,
                                 width: s.width, height: s.height))
        }
    }

    override func mouseDown(with event: NSEvent) {
        start = NSEvent.mouseLocation
        origin = window?.frame.origin ?? .zero
        dragged = false
    }

    override func mouseDragged(with event: NSEvent) {
        let now = NSEvent.mouseLocation
        let dx = now.x - start.x, dy = now.y - start.y
        if !dragged && hypot(dx, dy) < 5 { return }
        dragged = true
        window?.setFrameOrigin(NSPoint(x: origin.x + dx, y: origin.y + dy))
    }

    override func mouseUp(with event: NSEvent) {
        if dragged { onMoved() } else { onClick() }
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate, NSTextViewDelegate, NSWindowDelegate {
    let size: CGFloat = 60
    var bubble: FloatingPanel!
    var button: MicButton!
    var box: FloatingPanel!
    var textView: NSTextView!
    var micButton: NSButton!
    var copyButton: NSButton!
    var langButton: NSButton!
    var cleanButton: NSButton!
    var settings: FloatingPanel?
    var keysView: NSTextView?
    var keysFound: NSTextField?
    var cleaning = false
    var loginItem: NSMenuItem?

    let engine = AVAudioEngine()
    var request: SFSpeechAudioBufferRecognitionRequest?
    var task: SFSpeechRecognitionTask?
    var listening = false
    var generation = 0
    var failures = 0
    var peak: Float = 0
    var gotText = false
    var watchdog: Timer?
    var lang = UserDefaults.standard.string(forKey: "lang") ?? "es-ES"

    func applicationDidFinishLaunching(_ notification: Notification) {
        buildMenu()
        buildBubble()
        buildBox()
        NotificationCenter.default.addObserver(self, selector: #selector(screensChanged),
            name: NSApplication.didChangeScreenParametersNotification, object: nil)
    }

    // Clicking the Dock icon again opens the box.
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        openBox()
        return false
    }

    // Needed so ⌘C, ⌘V, ⌘A, ⌘Z and ⌘Q work inside the box.
    func buildMenu() {
        let main = NSMenu()
        let appItem = NSMenuItem()
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "Salir", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu
        main.addItem(appItem)
        let editItem = NSMenuItem()
        let edit = NSMenu(title: "Edición")
        edit.addItem(withTitle: "Deshacer", action: Selector(("undo:")), keyEquivalent: "z")
        edit.addItem(withTitle: "Cortar", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        edit.addItem(withTitle: "Copiar", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        edit.addItem(withTitle: "Pegar", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        edit.addItem(withTitle: "Seleccionar todo", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editItem.submenu = edit
        main.addItem(editItem)
        NSApp.mainMenu = main
    }

    func buildBubble() {
        let area = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1280, height: 800)
        var origin = NSPoint(x: area.maxX - size - 8, y: area.midY - size / 2)
        if let saved = UserDefaults.standard.string(forKey: "position") {
            origin = NSPointFromString(saved)
        }
        bubble = FloatingPanel(frame: NSRect(origin: origin, size: NSSize(width: size, height: size)), style: [.borderless])
        bubble.isOpaque = false
        bubble.backgroundColor = .clear
        bubble.hasShadow = true
        button = MicButton(frame: NSRect(x: 0, y: 0, width: size, height: size))
        button.onClick = { [weak self] in self?.toggleBox() }
        button.onMoved = { [weak self] in self?.keepOnScreen() }

        let menu = NSMenu()
        let item = NSMenuItem(title: "Abrir al encender el Mac", action: #selector(toggleLogin), keyEquivalent: "")
        item.target = self
        item.state = opensAtLogin ? .on : .off
        menu.addItem(item)
        loginItem = item
        menu.addItem(withTitle: "Salir", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "")
        button.menu = menu

        bubble.contentView = button
        keepOnScreen()
        bubble.orderFrontRegardless()
    }

    func keepOnScreen() {
        var f = bubble.frame
        let center = NSPoint(x: f.midX, y: f.midY)
        let screen = NSScreen.screens.first { $0.frame.contains(center) } ?? NSScreen.main
        guard let area = screen?.visibleFrame else { return }
        f.origin.x = min(max(f.origin.x, area.minX), area.maxX - f.width)
        f.origin.y = min(max(f.origin.y, area.minY), area.maxY - f.height)
        bubble.setFrameOrigin(f.origin)
        UserDefaults.standard.set(NSStringFromPoint(f.origin), forKey: "position")
    }

    @objc func screensChanged() { keepOnScreen() }

    var loginFile: URL {
        FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/LaunchAgents/com.nachostax.talkbox.plist")
    }
    var opensAtLogin: Bool { FileManager.default.fileExists(atPath: loginFile.path) }

    @objc func toggleLogin() {
        do {
            if opensAtLogin {
                try FileManager.default.removeItem(at: loginFile)
            } else {
                let job: [String: Any] = [
                    "Label": "com.nachostax.talkbox",
                    "ProgramArguments": ["/usr/bin/open", Bundle.main.bundlePath],
                    "RunAtLoad": true
                ]
                try FileManager.default.createDirectory(at: loginFile.deletingLastPathComponent(),
                                                        withIntermediateDirectories: true)
                try PropertyListSerialization.data(fromPropertyList: job, format: .xml, options: 0).write(to: loginFile)
            }
        } catch { NSSound.beep() }
        loginItem?.state = opensAtLogin ? .on : .off
    }

    func buildBox() {
        box = FloatingPanel(frame: NSRect(x: 0, y: 0, width: 556, height: 260),
                            style: [.titled, .closable, .resizable, .utilityWindow])
        box.takesKeyboard = true
        box.title = "Talkbox"
        box.minSize = NSSize(width: 556, height: 180)
        box.delegate = self
        let content = box.contentView!

        let scroll = NSScrollView(frame: NSRect(x: 12, y: 56, width: 532, height: 192))
        scroll.autoresizingMask = [.width, .height]
        scroll.hasVerticalScroller = true
        scroll.borderType = .bezelBorder
        textView = NSTextView(frame: NSRect(origin: .zero, size: scroll.contentSize))
        textView.autoresizingMask = [.width]
        textView.isRichText = false
        textView.allowsUndo = true
        textView.font = NSFont.systemFont(ofSize: 15)
        textView.textContainerInset = NSSize(width: 4, height: 6)
        textView.delegate = self
        textView.string = UserDefaults.standard.string(forKey: "text") ?? ""
        scroll.documentView = textView
        content.addSubview(scroll)

        func make(_ title: String, _ action: Selector, x: CGFloat, width: CGFloat) -> NSButton {
            let b = NSButton(title: title, target: self, action: action)
            b.frame = NSRect(x: x, y: 12, width: width, height: 32)
            content.addSubview(b)
            return b
        }
        langButton = make(String(lang.prefix(2)).uppercased(), #selector(switchLanguage), x: 8, width: 56)
        _ = make("Borrar", #selector(clearText), x: 62, width: 78)
        micButton = make("Micro", #selector(toggleMic), x: 138, width: 84)
        cleanButton = make("Limpiar", #selector(cleanText), x: 220, width: 88)
        _ = make("⚙", #selector(openSettings), x: 306, width: 50)
        _ = make("Salir", #selector(quit), x: 354, width: 72)
        copyButton = make("Copiar", #selector(copyText), x: 446, width: 102)
        copyButton.autoresizingMask = [.minXMargin]
        copyButton.bezelColor = .controlAccentColor
    }

    @objc func quit() { NSApp.terminate(nil) }

    func toggleBox() {
        if box.isVisible { closeBox() } else { openBox() }
    }

    func openBox() {
        if !box.isVisible {
            let b = bubble.frame
            let area = (bubble.screen ?? NSScreen.main)?.visibleFrame ?? b
            var f = box.frame
            f.origin.x = b.midX > area.midX ? b.minX - f.width - 8 : b.maxX + 8
            f.origin.y = min(max(b.midY - f.height / 2, area.minY), area.maxY - f.height)
            box.setFrame(f, display: true)
        }
        box.makeKeyAndOrderFront(nil)
        box.makeFirstResponder(textView)
        startListening()
    }

    func closeBox() {
        stopListening()
        box.orderOut(nil)
    }

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        closeBox()
        return false
    }

    // Cleans the selected text, or everything if nothing is selected.
    @objc func cleanText() {
        if cleaning { return }
        stopListening()
        let all = textView.string as NSString
        let selected = textView.selectedRange()
        let range = selected.length > 0 ? selected : NSRange(location: 0, length: all.length)
        let old = all.substring(with: range)
        if old.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return }
        cleaning = true
        cleanButton.isEnabled = false
        box.title = "Limpiando…"
        clean(old) { result in
            self.cleaning = false
            self.cleanButton.isEnabled = true
            switch result {
            case .error(let message):
                log("clean: " + message)
                self.box.title = message
            case .text(let new):
                self.box.title = "Talkbox"
                let now = self.textView.string as NSString
                guard NSMaxRange(range) <= now.length, now.substring(with: range) == old else {
                    self.box.title = "El texto ha cambiado"
                    return
                }
                // Goes through the text view so ⌘Z brings the original back.
                if self.textView.shouldChangeText(in: range, replacementString: new) {
                    self.textView.textStorage?.replaceCharacters(in: range, with: new)
                    self.textView.didChangeText()
                }
            }
        }
    }

    @objc func openSettings() {
        if settings == nil {
            let panel = FloatingPanel(frame: NSRect(x: 0, y: 0, width: 420, height: 220), style: [.titled, .closable, .utilityWindow])
            panel.takesKeyboard = true
            panel.title = "API keys"
            let scroll = NSScrollView(frame: NSRect(x: 12, y: 40, width: 396, height: 168))
            scroll.hasVerticalScroller = true
            scroll.borderType = .bezelBorder
            let view = NSTextView(frame: NSRect(origin: .zero, size: scroll.contentSize))
            view.isRichText = false
            view.allowsUndo = true
            view.font = NSFont.userFixedPitchFont(ofSize: 12)
            view.isAutomaticQuoteSubstitutionEnabled = false
            view.isAutomaticDashSubstitutionEnabled = false
            view.isAutomaticTextReplacementEnabled = false
            view.isAutomaticSpellingCorrectionEnabled = false
            view.isContinuousSpellCheckingEnabled = false
            view.string = Keys.load()
            view.delegate = self
            scroll.documentView = view
            let found = NSTextField(labelWithString: "")
            found.frame = NSRect(x: 12, y: 12, width: 396, height: 18)
            found.textColor = .secondaryLabelColor
            panel.contentView!.addSubview(scroll)
            panel.contentView!.addSubview(found)
            settings = panel
            keysView = view
            keysFound = found
            showKeys()
        }
        settings?.setFrameOrigin(NSPoint(x: box.frame.midX - 210, y: box.frame.midY - 110))
        settings?.makeKeyAndOrderFront(nil)
        settings?.makeFirstResponder(keysView)
    }

    func showKeys() {
        let names = parseKeys(keysView?.string ?? "").map { provider(of: $0)?.name ?? "no reconocida" }
        keysFound?.stringValue = names.isEmpty ? "Una por línea" : names.joined(separator: " · ")
    }

    func saveText() { UserDefaults.standard.set(textView.string, forKey: "text") }

    func textDidChange(_ notification: Notification) {
        if let view = keysView, notification.object as? NSTextView === view {
            Keys.save(view.string)
            showKeys()
            return
        }
        saveText()
        if listening { stopListening(); startListening() }
    }

    @objc func toggleMic() {
        if listening { stopListening() } else { startListening() }
    }

    @objc func switchLanguage() {
        lang = lang.hasPrefix("es") ? "en-GB" : "es-ES"
        UserDefaults.standard.set(lang, forKey: "lang")
        langButton.title = String(lang.prefix(2)).uppercased()
        if listening { stopListening(); startListening() }
    }

    @objc func clearText() {
        let was = listening
        stopListening()
        textView.string = ""
        saveText()
        if was { startListening() }
    }

    @objc func copyText() {
        stopListening()
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(textView.string, forType: .string)
        copyButton.title = "Copiado"
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) { self.copyButton.title = "Copiar" }
    }

    func showListening(_ on: Bool) {
        listening = on
        button.listening = on
        micButton.title = on ? "Parar" : "Micro"
        box.title = "Talkbox"
    }

    func fail(_ message: String) {
        log("fail: " + message)
        stopListening()
        box.title = message
    }

    func startListening() {
        if listening { return }
        showListening(true)
        failures = 0
        peak = 0
        gotText = false
        box.title = "Esperando permiso"
        if SFSpeechRecognizer.authorizationStatus() == .notDetermined
            || AVCaptureDevice.authorizationStatus(for: .audio) == .notDetermined {
            NSApp.activate(ignoringOtherApps: true) // so macOS shows its question in front
        }
        generation += 1
        let gen = generation
        SFSpeechRecognizer.requestAuthorization { status in
            AVCaptureDevice.requestAccess(for: .audio) { micAllowed in
                DispatchQueue.main.async {
                    log("speech permission \(status.rawValue), mic \(micAllowed)")
                    guard gen == self.generation else { return }
                    if status != .authorized { self.fail("Permite el reconocimiento de voz en Ajustes") }
                    else if !micAllowed { self.fail("Permite el micrófono en Ajustes") }
                    else { self.watch(); self.session() }
                }
            }
        }
    }

    // Says what's wrong instead of staying red in silence.
    func watch() {
        let mic = AVCaptureDevice.default(for: .audio)?.localizedName ?? "?"
        box.title = mic
        log("start \(lang), input: \(mic)")
        var seconds = 0
        watchdog?.invalidate()
        watchdog = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { _ in
            seconds += 1
            if self.gotText {
                self.box.title = mic
                self.watchdog?.invalidate()
            } else if seconds == 4 && self.peak < 0.002 {
                log("silence, peak \(self.peak)")
                self.box.title = "No llega sonido de: " + mic
            } else if seconds == 10 && self.peak >= 0.002 {
                log("sound but no text, peak \(self.peak)")
                self.box.title = "Te oigo, pero Apple no transcribe"
            }
        }
    }

    func stopAudio() {
        engine.stop()
        engine.inputNode.removeTap(onBus: 0)
        request?.endAudio()
        task?.cancel()
        request = nil
        task = nil
    }

    func stopListening() {
        generation += 1   // late results are ignored from here on
        watchdog?.invalidate()
        stopAudio()
        showListening(false)
    }

    // One recognition session. It restarts itself for as long as the mic is on.
    func session() {
        generation += 1
        let gen = generation
        stopAudio()
        guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: lang)), recognizer.isAvailable else {
            fail("Reconocimiento no disponible")
            return
        }
        let req = SFSpeechAudioBufferRecognitionRequest()
        req.shouldReportPartialResults = true
        // Set by name so this also builds with SDKs older than macOS 13.
        if req.responds(to: Selector(("setAddsPunctuation:"))) { req.setValue(true, forKey: "addsPunctuation") }

        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else {
            fail("No encuentro el micrófono")
            return
        }
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in
            guard let (audio, level) = mono(buffer) else { req.append(buffer); return }
            req.append(audio)
            DispatchQueue.main.async { self.peak = max(self.peak, level) }
        }
        engine.prepare()
        do { try engine.start() } catch {
            fail("No puedo abrir el micrófono")
            return
        }
        request = req

        var base = textView.string
        var segment = ""
        var segmentEnded = false

        task = recognizer.recognitionTask(with: req) { result, error in
            DispatchQueue.main.async {
                guard gen == self.generation else { return }
                if let result = result {
                    let heard = result.bestTranscription.formattedString
                    // After a pause macOS can start the transcript again from zero: keep what came before.
                    if segmentEnded && !heard.lowercased().hasPrefix(String(segment.lowercased().prefix(8))) {
                        base = join(base, segment)
                    }
                    if !heard.isEmpty {
                        segment = heard
                        segmentEnded = result.speechRecognitionMetadata != nil
                        self.failures = 0
                        self.gotText = true
                        self.textView.string = join(base, segment)
                        self.textView.scrollToEndOfDocument(nil)
                        self.saveText()
                    }
                }
                if error != nil || result?.isFinal == true {
                    if let e = error as NSError? {
                        log("recognition: \(e.domain) \(e.code) \(e.localizedDescription)")
                        // These only mean nothing was said.
                        if !(e.domain == "kAFAssistantErrorDomain" && [203, 1110].contains(e.code)) { self.failures += 1 }
                    }
                    if self.failures >= 3 {
                        self.fail(error?.localizedDescription ?? "Error de voz")
                        return
                    }
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) {
                        if gen == self.generation { self.session() }
                    }
                }
            }
        }
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
