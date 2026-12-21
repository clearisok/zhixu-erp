// Repackage the already-built Next client and its local service into a new private directory.
// This tool cannot initialize, connect to or replace any database. No network or dependency installation.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { constants } from "node:fs";
import {
  chmod,
  copyFile,
  lstat,
  mkdir,
  readFile,
  readdir,
  realpath,
} from "node:fs/promises";
import { isBuiltin } from "node:module";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";
import ts from "typescript";
import {
  exists,
  fileDigest,
  privateDirectory,
  privatePath,
  requireCondition,
  writeNew,
} from "./private-files.mjs";
process.umask(0o077);
const base = process.cwd();
const root = process.argv[2];
const candidate = process.argv[3] === "--candidate";
requireCondition(
  isAbsolute(root) && process.argv.length === (candidate ? 4 : 3),
  "需要本机独立目录。",
);
await privatePath(root, true);
requireCondition(
  !root.startsWith(base + sep) && root !== base && !base.startsWith(root + sep),
  "运行目录须与源码分离。",
);
for (const dir of ["runtime", "runtime/pg", "runtime/client"])
  await privatePath(join(root, dir), true);
for (const name of [
  "runtime/node",
  "runtime/pg/bin/pg_ctl",
  "runtime/client/pginstall/bin/pg_checksums",
])
  await privatePath(join(root, name));
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const revision = git("rev-parse", "HEAD");
requireCondition(
  candidate || !git("status", "--porcelain"),
  "交付版本必须使用干净的工作树。",
);
const readJson = async (name) => JSON.parse(await readFile(name, "utf8"));
const info = await readJson("dist/client/build-info.json");
requireCondition(
  info.environment === "production" &&
    info.gitCommit === revision.slice(0, 8) &&
    info.buildId === "weaveops-next-v5" &&
    info.orderRead === "snapshot" &&
    info.identityMode === "session" &&
    info.quoteAuthority === "server" &&
    info.masterSettingsAuthority === "server" &&
    info.quoteWriterMode === "writable",
  "必须先构建当前版本的 Next 客户端。",
);
const scripts = ["backup", "control", "postgres", "private-files"];
const modules = new Set(),
  packages = new Set();
async function trace(file) {
  if (modules.has(file)) return;
  requireCondition(
    file.startsWith(base + "/dist/server/") &&
      (file.endsWith(".js") || file === resolve("dist/server/tools/ainuoke-bridge/ainuoke_bridge/pagination-policy.json")) &&
      !file.includes(".test."),
    "服务端依赖超出范围。",
  );
  modules.add(file);
  if (file.endsWith(".json")) return;
  const source = ts.createSourceFile(
    file,
    await readFile(file, "utf8"),
    ts.ScriptTarget.Latest,
  );
  const requests = [];
  function scan(node) {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier
    )
      requests.push(node.moduleSpecifier.text);
    if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        node.expression.getText(source) === "require")
    ) {
      requireCondition(
        node.arguments[0] && ts.isStringLiteral(node.arguments[0]),
        "不支持动态选择依赖。",
      );
      requests.push(node.arguments[0].text);
    }
    ts.forEachChild(node, scan);
  }
  scan(source);
  for (const name of requests) {
    if (name.startsWith(".")) await trace(resolve(dirname(file), name));
    else if (!isBuiltin(name)) {
      requireCondition(
        ["exceljs", "jszip", "pg", "sharp"].includes(name),
        "未审查的本机运行依赖。",
      );
      await dependency(base, name, false);
    }
  }
}
async function dependency(from, name, optional) {
  requireCondition(
    /^(?:@[\w.-]+\/)?[\w.-]+$/.test(name) && !name.includes(".."),
    "依赖路径异常。",
  );
  let dir = from;
  while (dir === base || dir.startsWith(base + sep)) {
    const path = join(dir, "node_modules", name);
    if (
      basename(dir) !== "node_modules" &&
      (await exists(join(path, "package.json")))
    ) {
      if (packages.has(path)) return;
      requireCondition(
        (await realpath(path)) === path,
        "请使用实际安装的依赖。",
      );
      packages.add(path);
      const pkg = await readJson(join(path, "package.json"));
      const extra = pkg.optionalDependencies ?? {};
      for (const dep of Object.keys({ ...pkg.dependencies, ...extra }))
        await dependency(path, dep, Object.hasOwn(extra, dep));
      return;
    }
    dir = dirname(dir);
  }
  requireCondition(optional, "找不到所需的本机运行依赖 " + name);
}
await trace(resolve("dist/server/server/local-edition/server.js"));
await trace(resolve("dist/server/server/attachments/thumbnail-worker.js"));

const releases = join(root, "releases");
await privateDirectory(releases);
const name =
  (candidate ? "candidate-" : "") +
  "r-" +
  revision.slice(0, 12) +
  "-" +
  randomBytes(4).toString("hex");
const release = join(releases, name),
  app = join(release, "app");
await mkdir(release, { mode: 0o700 });
await mkdir(app, { mode: 0o700 });
const inventory = [];
async function transfer(path, target) {
  const stat = await lstat(path);
  requireCondition(
    stat.isFile() && (await realpath(path)) === resolve(path),
    "只可复制普通文件。",
  );
  await mkdir(dirname(target), { recursive: true, mode: 0o700 });
  await copyFile(
    path,
    target,
    constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE,
  );
  await chmod(target, 0o600);
  inventory.push({
    path: relative(release, target),
    sha256: await fileDigest(target),
  });
}
async function tree(path, vendor = false) {
  for (const item of await readdir(path, { withFileTypes: true })) {
    if (
      item.name === "node_modules" ||
      item.name === ".git" ||
      item.name.endsWith(".map") ||
      (vendor &&
        [
          "test",
          "__tests__",
          "tests",
          "examples",
          ".github",
          "coverage",
        ].includes(item.name))
    )
      continue;
    requireCondition(
      !item.name.startsWith(".env") &&
        !item.name.endsWith(".pem") &&
        !item.name.endsWith(".key"),
      "目录包含不应打包的文件。",
    );
    const file = join(path, item.name);
    if (item.isDirectory()) await tree(file, vendor);
    else await transfer(file, join(app, relative(base, file)));
  }
}
for (const s of scripts)
  await transfer(
    resolve("scripts/local-edition/" + s + ".mjs"),
    join(release, s + ".mjs"),
  );
await tree(resolve("dist/client"));
for (const file of modules)
  await transfer(file, join(app, relative(base, file)));
for (const dep of packages) await tree(dep, true);
for (const file of git(
  "ls-files",
  "database/migrations/*.sql",
  "templates/quote-export-template-v1.xlsx",
).split("\n")) {
  await transfer(resolve(file), join(app, file));
}
await writeNew(
  join(app, "package.json"),
  JSON.stringify({ private: true, type: "module" }),
);
inventory.push({
  path: "app/package.json",
  sha256: await fileDigest(join(app, "package.json")),
});
await writeNew(join(release, "files.json"), JSON.stringify(inventory));
await writeNew(
  join(release, "release.json"),
  JSON.stringify({
    format: "weaveops-local-v1",
    candidate,
    revision,
    info,
    files: inventory.length,
    manifest: await fileDigest(join(release, "files.json")),
  }),
);
console.log(
  JSON.stringify({
    name,
    revision,
    modules: modules.size,
    packages: packages.size,
    files: inventory.length,
  }),
);
