#if PREVIEW
  import AppKit
  import SwiftUI
  @MainActor func renderPreview(path: String, state: String) {
    let model = Controller()
    model.orderTime = "2026-12-22  00:15"
    model.cargoTime = "2026-12-22  00:32"
    if state == "on" {
      model.running = true
      model.copied = true
    }
    if state == "error" { model.issue = "本机端口正被其他服务使用，已保留原进程。" }
    if state == "busy" { model.busy = "正在校验和备份" }
    let view = NSHostingView(rootView: ControlPanel(controller: model))
    view.appearance = NSAppearance(named: .aqua)
    view.setFrameSize(view.fittingSize)
    view.layoutSubtreeIfNeeded()
    let rep = view.bitmapImageRepForCachingDisplay(in: view.bounds)!
    view.cacheDisplay(in: view.bounds, to: rep)
    try! rep.representation(using: .png, properties: [:])!.write(
      to: URL(fileURLWithPath: path), options: .withoutOverwriting)
    print("\(Int(view.bounds.width))x\(Int(view.bounds.height))")
  }
#endif

#if PREVIEW
  @MainActor func checkLayout() {
    let model = Controller()
    let panel = NSHostingView(rootView: ControlPanel(controller: model))
    panel.sizingOptions = [.minSize, .maxSize, .intrinsicContentSize]
    let window = NSWindow(
      contentRect: NSRect(x: 0, y: 0, width: 444, height: 385),
      styleMask: [.titled, .closable, .miniaturizable], backing: .buffered, defer: false)
    window.contentView = panel
    window.setContentSize(panel.fittingSize)
    for state in ["initial", "running", "error", "normal"] {
      model.running = state == "running"
      model.issue = state == "error" ? "本机端口正被其他服务使用，已保留原进程。" : nil
      RunLoop.main.run(until: Date().addingTimeInterval(0.2))
      panel.layoutSubtreeIfNeeded()
      print(state, Int(panel.frame.height), Int(panel.fittingSize.height))
      guard panel.frame.height >= panel.fittingSize.height - 1 else { exit(2) }
    }
  }
#endif

#if PREVIEW
  @MainActor func checkClipboard() {
    // Test the real timer with synthetic text and a private pasteboard. Never access the user's clipboard.
    let scratch = NSPasteboard.withUniqueName()
    defer { scratch.releaseGlobally() }
    let model = Controller(clipboard: scratch)
    do {
      try model.placePassword("synthetic-A")
      guard model.copied, scratch.string(forType: .string) == "synthetic-A",
        scratch.types?.contains(.init("org.nspasteboard.ConcealedType")) == true,
        scratch.types?.contains(.init("org.nspasteboard.TransientType")) == true
      else { exit(1) }
      scratch.clearContents()
      scratch.setString("replacement", forType: .string)
      model.clearPassword()
      guard scratch.string(forType: .string) == "replacement" else { exit(2) }
      try model.placePassword("synthetic-B")
      model.clearPassword()
      guard scratch.string(forType: .string) == nil else { exit(3) }
      try model.placePassword("synthetic-C")
      let start = Date()
      RunLoop.main.run(until: start.addingTimeInterval(55))
      guard model.copied, scratch.string(forType: .string) == "synthetic-C" else { exit(6) }
      RunLoop.main.run(until: start.addingTimeInterval(63))
      print(
        "Clipboard expiry status", Int(Date().timeIntervalSince(start)), !model.copied,
        scratch.string(forType: .string) == nil)
      guard !model.copied && scratch.string(forType: .string) == nil else { exit(4) }
      print("Transient copy, replacement protection, cleanup and timer OK")
    } catch { exit(5) }
  }
#endif
