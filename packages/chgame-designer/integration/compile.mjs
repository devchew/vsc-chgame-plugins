// Compile test: node integration/compile.mjs [groups|single|files ...]
//
// Copies DiamondMine (../diamond-mine, or $DIAMOND_MINE; DIAMOND_MINE_REF), imports its PNGs to .chgspr,
// writes the sprite headers in each layout, exports scenes/bottom_bar as a scene header
// that one .cpp calls, and builds the sketch with arduino-cli (CHGame:ch32v:rev1).
// The sketch includes the group headers (ui.h, map.h, ...); for single and files the
// includes are pointed at what that layout makes.
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, writeFileSync, readFileSync, readdirSync, rmSync, mkdirSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pngToSprite } from "../src/sprites/png-import.js";
import { parseSprite, serializeSprite, displayFrames } from "../src/sprites/format.js";
import { buildHeaders } from "../src/sprites/headers.js";
import { parsePalette, toHex } from "../src/sprites/palette.js";
import { migrateSceneV1, parseScene, serializeScene } from "../src/scenes/format.js";
import { projectForExport, sceneHeader } from "../src/scenes/export.js";
import { findChgfx, libraryFonts } from "../src/fonts.js";
import { oldBottomBar, diamondMine } from "../test/helpers.js";

const here = path.dirname(fileURLToPath(import.meta.url));
// a snapshot of the commit the golden tests use (DIAMOND_MINE_REF), not the working tree
const dm = diamondMine();
if (!dm) {
  console.error("no DiamondMine checkout next to the monorepo (set DIAMOND_MINE)");
  process.exit(2);
}
const layouts = process.argv.slice(2).length ? process.argv.slice(2) : ["groups", "single", "files"];

function walk(dir, ext, out = []) {
  for (const n of readdirSync(dir).sort()) {
    const p = path.join(dir, n);
    if (statSync(p).isDirectory()) walk(p, ext, out);
    else if (n.endsWith(ext)) out.push(p);
  }
  return out;
}

let failed = false;
for (const layout of layouts) {
  const tmp = mkdtempSync(path.join(os.tmpdir(), `chgame-compile-${layout}-`));
  for (const d of ["sprites", "DiamondMine"]) cpSync(path.join(dm, d), path.join(tmp, d), { recursive: true });
  const hex = readdirSync(path.join(tmp, "sprites")).find((n) => n.endsWith(".hex"));
  const palette = parsePalette(readFileSync(path.join(tmp, "sprites", hex), "utf8"));

  const sprites = walk(path.join(tmp, "sprites"), ".png").map((png) => {
    const rel = path.relative(tmp, png).split(path.sep).join("/");
    const { stem, sprite } = pngToSprite(readFileSync(png), rel, palette);
    const file = rel.replace(/[^/]+$/, stem + ".chgspr");
    writeFileSync(path.join(tmp, file), serializeSprite(sprite));
    return { ...parseSprite(serializeSprite(sprite), file).sprite, file };
  });
  const out = path.join(tmp, "DiamondMine/src/sprites");
  rmSync(out, { recursive: true });
  mkdirSync(out);
  const { headers, headerOf, errors } = buildHeaders({ sprites, palette, palettePath: `sprites/${hex}`, layout, header: "sprites.h", dir: "sprites" });
  if (errors.length) throw new Error(JSON.stringify(errors));
  for (const [n, { text }] of headers) writeFileSync(path.join(out, n), text);

  // what the sketch includes -> what this layout made
  const groupOf = (h) => sprites.filter((s) => s.file.split("/")[1] === h.replace(/\.h$/, "") && s.file.split("/").length === 3);
  for (const f of walk(path.join(tmp, "DiamondMine"), ".cpp").concat(walk(path.join(tmp, "DiamondMine"), ".h"))) {
    if (f.startsWith(out)) continue;
    const text = readFileSync(f, "utf8").replace(/#include "((?:\.\.\/|src\/)sprites\/)(\w+)\.h"/g, (m, dir, name) => {
      if (layout === "groups" || name === "sprites") return m;
      if (layout === "single") return `#include "${dir}sprites.h"`;
      return groupOf(name + ".h").map((s) => `#include "${dir}${headerOf.get(s.file)}"`).join("\n");
    });
    writeFileSync(f, text);
  }

  // the scene header, called from one .cpp
  const chgfx = findChgfx({ root: tmp });
  const base = {
    screen: { w: 128, h: 128 }, palette: toHex(palette), transparent: 15, errors: [], fonts: chgfx.dir ? libraryFonts(chgfx.dir) : [],
    sprites: sprites.map((s) => ({ name: s.cname, file: s.file, header: headerOf.get(s.file), w: s.w, h: s.h, kind: s.kind, frames: displayFrames(s) })),
  };
  const v1 = oldBottomBar(dm);
  const { scene } = parseScene(serializeScene(migrateSceneV1(v1)), "bottom_bar");
  mkdirSync(path.join(tmp, "DiamondMine/src/ui/scenes"), { recursive: true });
  const project = projectForExport(base, { exportDir: "DiamondMine/src/ui/scenes", spritesOut: "DiamondMine/src/sprites" });
  writeFileSync(path.join(tmp, "DiamondMine/src/ui/scenes/bottom_bar.h"), sceneHeader(project, { ...scene, file: "scenes/bottom_bar.chgscr" }));
  writeFileSync(path.join(tmp, "DiamondMine/src/ui/scene_test.cpp"), '#include "scenes/bottom_bar.h"\nvoid sceneTest() { drawBar(); }\n');

  const r = spawnSync("arduino-cli", ["compile", "--fqbn", "CHGame:ch32v:rev1", "--output-dir", path.join(tmp, "build"), path.join(tmp, "DiamondMine")], { encoding: "utf8" });
  const ok = r.status === 0;
  failed ||= !ok;
  console.log(`${ok ? "ok  " : "FAIL"} layout=${layout}: ${headers.size} header${headers.size === 1 ? "" : "s"}${ok ? "" : "\n" + (r.stderr || r.stdout).slice(-3000)}`);
  if (!process.env.KEEP) rmSync(tmp, { recursive: true, force: true });
  else console.log("kept", tmp);
}
process.exit(failed ? 1 : 0);
