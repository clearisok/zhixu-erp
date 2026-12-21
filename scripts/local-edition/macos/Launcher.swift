import AppKit
import SwiftUI

@MainActor
final class Controller: NSObject, ObservableObject {
  @Published var busy: String?
  @Published var issue: String?
  @Published var notice: String?
  @Published var running = false
  @Published var database = false
  @Published var copied = false
  @Published var orderTime = "—"
  @Published var cargoTime = "—"
  private var ownClipboard: Int?
  private var expiry: Timer?
  private let clipboard: NSPasteboard

  init(clipboard: NSPasteboard = .general) {
    self.clipboard = clipboard
    super.init()
  }

  private static func timestamp(_ text: String) -> String {
    let iso = ISO8601DateFormatter()
    guard let time = iso.date(from: text) else { return "待核对" }
    let format = DateFormatter()
    format.locale = Locale(identifier: "zh_Hans_CN")
    format.timeZone = TimeZone(identifier: "Asia/Shanghai")
    format.dateFormat = "yyyy-MM-dd  HH:mm"
    return format.string(from: time)
  }

  var stateTitle: String {
    if let busy { return busy }
    if issue != nil { return "待检查" }
    if running { return "运行中" }
    return database ? "数据库已启动" : "已停止"
  }

  func run(_ action: String) {
    guard busy == nil else { return }
    if action == "backup", running {
      let dialog = NSAlert()
      dialog.messageText = "停止服务并备份本机数据？"
      dialog.informativeText = "请先保存浏览器中的编辑。备份完成后服务保持停止。"
      dialog.addButton(withTitle: "停止并备份")
      dialog.addButton(withTitle: "取消")
      guard dialog.runModal() == .alertFirstButtonReturn else { return }
    }
    busy = ["start": "正在启动", "stop": "正在停止", "backup": "正在校验和备份"][action] ?? "检查中"
    issue = nil
    notice = nil
    Task {
      defer { busy = nil }
      do {
        let (result, cargo) = try await Task.detached(priority: .userInitiated) {
          let installation = try Installation()
          let state = try installation.execute(action)
          return (state, try? installation.cargoTime())
        }.value
        running = result.running
        database = result.postgres
        orderTime = Self.timestamp(result.sourceTime)
        cargoTime = cargo.map(Self.timestamp) ?? "待核对"
        if let copy = result.backup {
          notice = "备份已核验，共 \(copy.files) 个文件。"
        }
        if action == "start" {
          guard let url = URL(string: result.origin + "/workbench"), NSWorkspace.shared.open(url)
          else {
            throw LocalProblem("服务已启动，请在浏览器中打开 " + result.origin + "/workbench")
          }
        }
      } catch {
        issue = (error as? LocalProblem)?.description ?? "未找到可用的本机安装记录，请保留数据目录。"
      }
    }
  }

  func copyPassword() {
    do {
      try placePassword(Installation().account().password)
    } catch {
      issue = (error as? LocalProblem)?.description ?? "无法读取本机初始密码。"
    }
  }

  func placePassword(_ value: String) throws {
    let item = NSPasteboardItem()
    guard
      item.setData(Data(), forType: NSPasteboard.PasteboardType("org.nspasteboard.ConcealedType")),
      item.setData(Data(), forType: NSPasteboard.PasteboardType("org.nspasteboard.TransientType")),
      item.setString(value, forType: .string)
    else { throw LocalProblem("无法准备初始密码。") }
    clipboard.prepareForNewContents(with: .currentHostOnly)
    guard clipboard.writeObjects([item]) else { throw LocalProblem("未能复制初始密码。") }
    ownClipboard = clipboard.changeCount
    copied = true
    expiry?.invalidate()
    let timer = Timer(
      timeInterval: 60, target: self, selector: #selector(clearPassword), userInfo: nil,
      repeats: false)
    timer.tolerance = 0
    expiry = timer
    RunLoop.main.add(timer, forMode: .common)
  }

  @objc func clearPassword() {
    expiry?.invalidate()
    expiry = nil
    if let count = ownClipboard, clipboard.changeCount == count {
      clipboard.prepareForNewContents(with: .currentHostOnly)
    }
    ownClipboard = nil
    copied = false
  }

  func openBackups() {
    do {
      let path = try Installation().backupDirectory
      try Installation.verify(path, directory: true)
      if !NSWorkspace.shared.open(path) { throw LocalProblem("未能打开备份目录。") }
    } catch { issue = "尚未找到可打开的备份目录。" }
  }

  func openGuide() {
    guard let file = Bundle.main.url(forResource: "QuickStart", withExtension: "html"),
      NSWorkspace.shared.open(file)
    else {
      issue = "未能打开使用说明。"
      return
    }
  }
}

struct ControlPanel: View {
  @ObservedObject var controller: Controller
  private var mark: NSImage {
    if let icon = Bundle.main.url(forResource: "Mark", withExtension: "png"),
      let image = NSImage(contentsOf: icon)
    {
      return image
    }
    return NSApp.applicationIconImage
  }
  var body: some View {
    VStack(alignment: .leading, spacing: 18) {
      HStack(spacing: 12) {
        Image(nsImage: mark).resizable().frame(width: 48, height: 48)
        VStack(alignment: .leading, spacing: 2) {
          Text("WeaveOps").font(.system(size: 24, weight: .semibold, design: .rounded))
          Text("本机整合版").font(.callout).foregroundStyle(.secondary)
        }
        Spacer()
        if controller.busy != nil {
          ProgressView().controlSize(.small)
        } else {
          Circle().fill(
            controller.issue != nil ? Color.orange : controller.running ? .green : .secondary
          )
          .frame(width: 8, height: 8)
        }
        Text(controller.stateTitle).font(.callout)
      }
      Divider()
      HStack {
        VStack(alignment: .leading, spacing: 5) {
          Text("本机账号").font(.callout).foregroundStyle(.secondary)
          Text("weaveops.local").textSelection(.enabled).font(.system(.body, design: .monospaced))
        }
        Spacer()
        Button(action: controller.copyPassword) {
          Label(
            controller.copied ? "已复制 · 60 秒后清除" : "复制初始密码",
            systemImage: controller.copied ? "checkmark" : "doc.on.doc")
        }.help("仅复制到这台 Mac，60 秒后自动清除未被替换的密码。")
      }
      Button {
        controller.run("start")
      } label: {
        Label(
          controller.running ? "打开工作台" : "启动并打开工作台",
          systemImage: "arrow.up.right.square"
        )
        .font(.body.weight(.medium)).frame(maxWidth: .infinity).padding(.vertical, 3)
      }.buttonStyle(.borderedProminent).controlSize(.large).keyboardShortcut(.defaultAction)
      VStack(spacing: 9) {
        HStack {
          Text("数据副本").font(.callout.weight(.medium))
          Spacer()
          Text("北京时间 · 自动同步关闭").font(.callout).foregroundStyle(.secondary)
        }
        HStack {
          Text("WeaveOps").foregroundStyle(.secondary)
          Spacer()
          Text(controller.orderTime).monospacedDigit()
        }
        HStack {
          Text("Cargo-GPS").foregroundStyle(.secondary)
          Spacer()
          Text(controller.cargoTime).monospacedDigit()
        }
      }
      if let issue = controller.issue {
        Label(issue, systemImage: "exclamationmark.triangle").foregroundStyle(.primary)
          .fixedSize(horizontal: false, vertical: true)
      } else if let notice = controller.notice {
        Label(notice, systemImage: "checkmark.circle").fixedSize(horizontal: false, vertical: true)
      } else if controller.running {
        Text("关闭此窗口后服务继续运行。").font(.callout).foregroundStyle(.secondary)
      }
      Divider()
      HStack {
        Button("停止服务") { controller.run("stop") }
          .disabled(!controller.running && !controller.database && controller.issue == nil)
        Button(controller.running || controller.database ? "停止并备份" : "备份数据") {
          controller.run("backup")
        }
        Spacer()
        Button("备份目录", action: controller.openBackups).buttonStyle(.link)
        Button("使用说明", action: controller.openGuide).buttonStyle(.link)
      }
    }
    .disabled(controller.busy != nil)
    .padding(.horizontal, 26).padding(.top, 12).padding(.bottom, 24)
    .frame(width: 444)
    .background(Color(nsColor: .windowBackgroundColor))
  }
}

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate {
  let controller = Controller()
  private var window: NSWindow!
  func applicationDidFinishLaunching(_ notification: Notification) {
    let panel = NSHostingView(rootView: ControlPanel(controller: controller))
    panel.sizingOptions = [.minSize, .maxSize, .intrinsicContentSize]
    let window = NSWindow(
      contentRect: NSRect(x: 0, y: 0, width: 444, height: 385),
      styleMask: [.titled, .closable, .miniaturizable],
      backing: .buffered, defer: false)
    self.window = window
    window.isReleasedWhenClosed = false
    window.title = "WeaveOps"
    window.titleVisibility = .hidden
    window.titlebarAppearsTransparent = true
    window.contentView = panel
    window.setContentSize(panel.fittingSize)
    window.center()
    window.makeKeyAndOrderFront(nil)
    let main = NSMenu()
    let item = NSMenuItem()
    let menu = NSMenu()
    main.addItem(item)
    item.submenu = menu
    menu.addItem(withTitle: "使用说明", action: #selector(guide), keyEquivalent: "?").target = self
    menu.addItem(.separator())
    menu.addItem(
      withTitle: "关闭控制台", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
    NSApp.mainMenu = main
    NSApp.activate()
    controller.run("status")
  }
  @objc func guide() { controller.openGuide() }
  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
  func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
    if controller.busy != nil {
      window?.makeKeyAndOrderFront(nil)
      return .terminateCancel
    }
    controller.clearPassword()
    return .terminateNow
  }
}

@main struct Launcher {
  @MainActor static func main() {
    let arguments = Array(CommandLine.arguments.dropFirst())
    if arguments == ["--check-installation"] || arguments.first == "--check-trial" {
      do {
        let checkTrial = arguments.first == "--check-trial"
        let trial = checkTrial && arguments.count == 2 ? Int(arguments[1]) : nil
        guard !checkTrial || trial != nil else { throw LocalProblem("需要隔离试验目录。") }
        let installation = try Installation(trial: trial)
        _ = try installation.account()
        _ = try installation.cargoTime()
        let state = try installation.execute("status")
        print(
          "WeaveOps \(state.revision.prefix(8)) • \(state.name) • \(state.running ? "running" : "stopped")"
        )
        return
      } catch {
        fputs("WeaveOps installation check failed\n", stderr)
        exit(1)
      }
    }
    let app = NSApplication.shared
    #if PREVIEW
      if arguments == ["--clipboard-test"] {
        checkClipboard()
        return
      }
      if arguments == ["--layout"] {
        checkLayout()
        return
      }
      if arguments.count == 3, arguments.first == "--trial", let number = Int(arguments[1]) {
        do {
          let installation = try Installation(trial: number)
          let state = try installation.execute(arguments[2])
          print("trial \(number) running=\(state.running) database=\(state.postgres)")
        } catch {
          fputs("Isolated trial failed\n", stderr)
          exit(1)
        }
        return
      }
      if arguments.first == "--preview", arguments.count == 3 {
        renderPreview(path: arguments[1], state: arguments[2])
        return
      }
    #endif
    let delegate = AppDelegate()
    app.setActivationPolicy(.regular)
    app.delegate = delegate
    withExtendedLifetime(delegate) { app.run() }
  }
}
