import Darwin
import Foundation

struct LocalProblem: LocalizedError {
  let description: String
  init(_ message: String) { description = message }
  var errorDescription: String? { description }
}

struct Account: Decodable {
  let username: String
  let password: String
}

struct LocalState: Decodable {
  struct Backup: Decodable {
    let id: String
    let files: Int
  }
  let name: String
  let running: Bool
  let postgres: Bool
  let origin: String
  let sourceTime: String
  let revision: String
  let backup: Backup?
}

struct Installation {
  private struct Release: Decodable {
    let format: String
    let revision: String
    let candidate: Bool
  }
  private struct ShipmentSource: Decodable { let capturedAt: String }
  let root: URL
  let release: URL
  let revision: String
  let instance: String
  let port: Int
  var backupDirectory: URL { root.appendingPathComponent("backups") }
  var accountFile: URL { root.appendingPathComponent(instance + "/access.json") }

  init(trial: Int? = nil) throws {
    let fm = FileManager.default
    guard let name = Bundle.main.object(forInfoDictionaryKey: "WOLocalRelease") as? String,
      let commit = Bundle.main.object(forInfoDictionaryKey: "WOLocalCommit") as? String,
      name.range(of: #"^(candidate-)?r-[a-f0-9]{12}-[a-f0-9]{8}$"#, options: .regularExpression)
        != nil,
      commit.range(of: #"^[a-f0-9]{40}$"#, options: .regularExpression) != nil
    else {
      throw LocalProblem("应用缺少有效构建记录。")
    }
    root = fm.homeDirectoryForCurrentUser.appendingPathComponent(
      "Library/Application Support/WeaveOps/Local-20261222")
    revision = commit
    release = root.appendingPathComponent("releases/" + name)
    if let trial {
      guard (1...999).contains(trial) else { throw LocalProblem("演练编号无效。") }
      instance = "trial\(trial)"
      port = 3280 + trial
    } else {
      instance = "edition"
      port = 3217
    }
    try Self.verify(root, directory: true)
    try Self.verify(release, directory: true)
    let details: Release = try Self.read(release.appendingPathComponent("release.json"))
    guard details.format == "weaveops-local-v1", details.revision == commit,
      trial != nil || !details.candidate
    else {
      throw LocalProblem("本机应用与程序包版本不匹配。")
    }
  }

  static func verify(_ path: URL, directory: Bool = false) throws {
    let info = try FileManager.default.attributesOfItem(atPath: path.path)
    guard path.resolvingSymlinksInPath().standardizedFileURL.path == path.standardizedFileURL.path,
      (info[.type] as? FileAttributeType) == (directory ? .typeDirectory : .typeRegular),
      (info[.ownerAccountID] as? NSNumber)?.uint32Value == getuid(),
      let mode = (info[.posixPermissions] as? NSNumber)?.intValue, mode & 0o077 == 0,
      directory || (info[.referenceCount] as? NSNumber)?.intValue == 1
    else {
      throw LocalProblem("目录或文件归属异常，已停止操作。")
    }
  }

  private static func read<T: Decodable>(_ file: URL) throws -> T {
    try verify(file)
    return try JSONDecoder().decode(T.self, from: Data(contentsOf: file, options: .mappedIfSafe))
  }

  func account() throws -> Account {
    try Self.verify(root.appendingPathComponent(instance), directory: true)
    let credentials: Account = try Self.read(accountFile)
    guard credentials.username == "weaveops.local", credentials.password.count >= 20 else {
      throw LocalProblem("本机初始账户记录不完整。")
    }
    return credentials
  }

  func cargoTime() throws -> String {
    let value: ShipmentSource = try Self.read(root.appendingPathComponent(instance + "/cargo.json"))
    return value.capturedAt
  }

  func execute(_ action: String) throws -> LocalState {
    guard ["start", "stop", "status", "backup"].contains(action) else {
      throw LocalProblem("操作无效。")
    }
    let program = root.appendingPathComponent("runtime/node")
    let control = release.appendingPathComponent("control.mjs")
    try Self.verify(program)
    try Self.verify(control)
    let process = Process()
    let output = Pipe()
    let errors = Pipe()
    process.executableURL = program
    process.arguments = [control.path, action, instance]
    process.currentDirectoryURL = release
    process.environment = ["HOME": root.path, "PATH": "/usr/bin:/bin", "LC_ALL": "C"]
    process.standardInput = FileHandle.nullDevice
    process.standardOutput = output
    process.standardError = errors
    try process.run()
    process.waitUntilExit()
    let data = output.fileHandleForReading.readDataToEndOfFile()
    guard process.terminationStatus == 0 else {
      let message = String(
        data: errors.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8)?
        .trimmingCharacters(in: .whitespacesAndNewlines)
      if let message, message.count < 120, !message.contains("\n"), message.hasSuffix("。") {
        throw LocalProblem(message)
      }
      throw LocalProblem("本机操作未完成。请保留数据目录并检查运行记录。")
    }
    let state = try JSONDecoder().decode(LocalState.self, from: data)
    guard state.revision == revision, state.name == instance,
      state.origin == "http://127.0.0.1:\(port)",
      action != "start" || (state.postgres && state.running),
      action != "backup" || (!state.postgres && !state.running && state.backup != nil)
    else {
      throw LocalProblem("运行结果与选定的本机副本不一致。")
    }
    return state
  }
}
