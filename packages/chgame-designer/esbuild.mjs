// Builds the extension: the host code (dist/extension.cjs, CommonJS for VS Code) and
// the two webviews (dist/webview/{scene,sprite}.{js,css}). `--watch` rebuilds on change.
import * as esbuild from "esbuild";

const watch = process.argv.includes("--watch");
const common = { bundle: true, sourcemap: false, logLevel: "info", legalComments: "none" };

const builds = [
  {
    ...common,
    entryPoints: ["src/extension.js"],
    outfile: "dist/extension.cjs",
    platform: "node",
    format: "cjs",
    target: "node18",
    external: ["vscode"],
  },
  {
    ...common,
    entryPoints: { scene: "webview/scene/main.js", sprite: "webview/sprite/main.js" },
    outdir: "dist/webview",
    platform: "browser",
    format: "iife",
    target: "es2022",
  },
];

if (watch) {
  for (const b of builds) await (await esbuild.context(b)).watch();
} else {
  await Promise.all(builds.map((b) => esbuild.build(b)));
}
