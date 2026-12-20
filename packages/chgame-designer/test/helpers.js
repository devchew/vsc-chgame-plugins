// Test helpers: a tiny PNG encoder, the DiamondMine checkout for golden tests.
import { deflateSync, crc32 } from "node:zlib";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** The diamond-mine repo next to this one (or $DIAMOND_MINE), or null. */
export function diamondMineRepo() {
  const dir = process.env.DIAMOND_MINE || path.resolve(HERE, "../../../../diamond-mine");
  return existsSync(path.join(dir, ".git")) ? dir : null;
}

let snapshot;
/**
 * DiamondMine as in DIAMOND_MINE_REF (the PNGs, png2h.py's headers, ui-designer and
 * scenes/*.json the golden tests compare with), in a temporary folder; null without
 * a checkout. Not the working tree: that may be converted to .chgspr / .chgscr already.
 */
export function diamondMine() {
  if (snapshot !== undefined) return snapshot;
  const repo = diamondMineRepo();
  snapshot = null;
  if (!repo) return null;
  const dir = mkdtempSync(path.join(os.tmpdir(), "chgame-dm-"));
  checkoutDiamondMine(repo, dir, ["sprites", "DiamondMine", "scenes", "ui-designer"]);
  process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
  return (snapshot = existsSync(path.join(dir, "ui-designer", "codegen.js")) ? dir : null);
}

/** bottom_bar.json, the old scene the golden tests compare with, from a diamondMine() snapshot. */
export function oldBottomBar(dm) {
  return JSON.parse(readFileSync(path.join(dm, "scenes", "bottom_bar.json"), "utf8"));
}

/**
 * The DiamondMine commit the golden tests compare with ($DIAMOND_MINE_REF to change it):
 * "v1", the last one whose PNGs and png2h.py headers agree ("ui v2" changed
 * sprites/ui/button_a.png without making ui.h again), with ui-designer/ and
 * scenes/bottom_bar.json still there.
 */
export const DIAMOND_MINE_REF = process.env.DIAMOND_MINE_REF || "fd6f424";

/**
 * DiamondMine's folders as in DIAMOND_MINE_REF (not the working tree, which may be
 * converted to .chgspr / .chgscr already), copied into dest.
 */
export function checkoutDiamondMine(dm, dest, dirs, ref = DIAMOND_MINE_REF) {
  mkdirSync(dest, { recursive: true });
  const tar = execFileSync("git", ["-C", dm, "archive", "--format=tar", ref, ...dirs], { maxBuffer: 1 << 28 });
  execFileSync("tar", ["-x", "-C", dest], { input: tar });
}

export function walk(dir, ext, out = []) {
  for (const n of readdirSync(dir).sort()) {
    const p = path.join(dir, n);
    if (statSync(p).isDirectory()) walk(p, ext, out);
    else if (n.toLowerCase().endsWith(ext)) out.push(p);
  }
  return out;
}

function chunk(kind, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(kind, "latin1"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body) >>> 0);
  return Buffer.concat([len, body, crc]);
}

/**
 * A PNG from raw scanline bytes (without filter bytes); filter per row from `filters`.
 * rows: Uint8Array per row, already in the target colour type / depth.
 */
export function encodePng({ w, h, depth = 8, ctype = 6, rows, filters = [], plte, trns }) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = depth; ihdr[9] = ctype;
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ctype];
  const bpp = Math.max(1, (channels * depth) >> 3);
  const out = [];
  let prev = new Uint8Array(rows[0].length);
  rows.forEach((row, y) => {
    const f = filters[y % (filters.length || 1)] || 0;
    const enc = new Uint8Array(row.length);
    for (let i = 0; i < row.length; i++) {
      const a = i >= bpp ? row[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      let pred = 0;
      if (f === 1) pred = a;
      else if (f === 2) pred = b;
      else if (f === 3) pred = (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      enc[i] = (row[i] - pred) & 0xff;
    }
    out.push(Buffer.from([f]), Buffer.from(enc));
    prev = row;
  });
  return new Uint8Array(Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    ...(plte ? [chunk("PLTE", Buffer.from(plte))] : []),
    ...(trns ? [chunk("tRNS", Buffer.from(trns))] : []),
    chunk("IDAT", deflateSync(Buffer.concat(out))),
    chunk("IEND", Buffer.alloc(0)),
  ]));
}

/** RGBA pixels (rows of [r,g,b,a]) -> PNG, colour type 6, 8 bit. */
export function rgbaPng(pixels, filters) {
  const rows = pixels.map((row) => Uint8Array.from(row.flat()));
  return encodePng({ w: pixels[0].length, h: pixels.length, rows, filters });
}
