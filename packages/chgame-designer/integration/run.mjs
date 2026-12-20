// Smoke test in a real VS Code: node integration/run.mjs [path to VS Code's executable]
//
// Copies DiamondMine (../diamond-mine, or $DIAMOND_MINE; DIAMOND_MINE_REF) to a temporary folder with a
// sectioned chgame.ini and its scene as a .chgscr, then runs integration/suite.cjs in an
// Extension Development Host: PNG import, sprite headers (compared with png2h.py's),
// export on save, a sprite rename followed by the scene, a chgame.ini change.
// Opens a VS Code window for a few seconds.
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { migrateSceneV1, serializeScene } from "../src/scenes/format.js";
import { oldBottomBar, diamondMine } from "../test/helpers.js";

const here = path.dirname(fileURLToPath(import.meta.url));
// --vsix <file>: test the packaged extension (unzipped, without node_modules) instead
const vsixAt = process.argv.indexOf("--vsix");
const vsix = vsixAt > 0 ? path.resolve(process.argv.splice(vsixAt, 2)[1]) : null;
let pkg = path.resolve(here, "..");
// a snapshot of the commit the golden tests use (DIAMOND_MINE_REF), not the working tree
const dm = diamondMine();
const code = process.argv[2] || process.env.VSCODE_EXECUTABLE ||
  (process.platform === "darwin" ? "/Applications/Visual Studio Code.app/Contents/MacOS/Code" : "code");
if (!dm) {
  console.error(`no DiamondMine checkout next to the monorepo (set DIAMOND_MINE)`);
  process.exit(2);
}

const tmp = mkdtempSync(path.join(os.tmpdir(), "chgame-designer-it-"));
const ws = path.join(tmp, "workspace");
for (const d of ["sprites", "DiamondMine"]) cpSync(path.join(dm, d), path.join(ws, d), { recursive: true });
mkdirSync(path.join(ws, "scenes"), { recursive: true });
const v1 = oldBottomBar(dm);
writeFileSync(path.join(ws, "scenes", "bottom_bar.chgscr"), serializeScene(migrateSceneV1(v1)));
writeFileSync(path.join(ws, "chgame.ini"), `board=rev1
palette=sprites/diamond-mine.hex

[emulator]
rom_path=build/DiamondMine.ino.chg

[sprites]
dir=sprites
output=DiamondMine/src/sprites
layout=groups
header=sprites.h

[scenes]
output=DiamondMine/src/ui/scenes
export_on_save=true
`);

if (vsix) {
  const dir = path.join(tmp, "vsix");
  const u = spawnSync("unzip", ["-q", vsix, "-d", dir], { stdio: "inherit" });
  if (u.status !== 0) process.exit(2);
  pkg = path.join(dir, "extension");
  console.log(`testing ${path.basename(vsix)}: ${pkg}`);
}

const result = path.join(tmp, "result.json");
const r = spawnSync(code, [
  "--new-window", "--disable-extensions", "--skip-welcome", "--skip-release-notes", "--disable-workspace-trust",
  `--user-data-dir=${path.join(tmp, "user")}`, `--extensions-dir=${path.join(tmp, "ext")}`,
  `--extensionDevelopmentPath=${pkg}`, `--extensionTestsPath=${path.join(here, "suite.cjs")}`, ws,
], { stdio: "inherit", env: { ...process.env, CHG_RESULT: result, CHG_ORIGINAL: dm, ELECTRON_RUN_AS_NODE: "" }, timeout: 180000 });

const out = existsSync(result) ? JSON.parse(readFileSync(result, "utf8")) : { error: "no result (VS Code exited with " + r.status + ")" };
for (const s of out.steps || []) console.log(`${s.ok ? "ok  " : "FAIL"} ${s.name}${s.detail ? `: ${s.detail}` : ""}`);
if (out.error) console.log("error:", out.error);
if (!process.env.KEEP) rmSync(tmp, { recursive: true, force: true });
else console.log("kept", tmp);
process.exit(out.error || (out.steps || []).some((s) => !s.ok) ? 1 : 0);
