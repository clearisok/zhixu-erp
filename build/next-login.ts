import { cleanBuiltinTemplate } from "../server/quotes/builtin-template";
import { build, type Plugin } from "vite";
import { resolve } from "node:path";

export function nextLogin(): Plugin {
  return {
    name: "weaveops-next-login",
    apply: "build",
    applyToEnvironment: (environment) => environment.name === "client",
    async generateBundle(_, bundle) {
      let templates = 0;
      for (const asset of Object.values(bundle)) {
        if (asset.type !== "asset" || !asset.fileName.endsWith(".xlsx")) continue;
        asset.source = await cleanBuiltinTemplate(asset.source);
        templates++;
      }
      if (templates !== 2) throw new Error("Expected both built-in quote templates");

      // An independent entry excludes the app layout, route manifests and permission catalogue.
      const output = await build({
        configFile: false, envFile: false, publicDir: false, logLevel: "error",
        root: resolve("features/server-auth/entry"),
        build: {
          write: false, assetsInlineLimit: 0,
          rolldownOptions: { output: { entryFileNames: "entry/login.js", assetFileNames: "entry/login[extname]" } },
        },
      });
      if (!("output" in output)) throw new Error("Unexpected login build");
      for (const item of output.output) {
        const fileName = item.fileName === "index.html" ? "entry/index.html" : item.fileName;
        if (!["entry/index.html", "entry/login.js", "entry/login.css"].includes(fileName))
          throw new Error("Unexpected login dependency");
        this.emitFile({ type: "asset", fileName, source: item.type === "chunk" ? item.code : item.source });
      }
    },
  };
}
