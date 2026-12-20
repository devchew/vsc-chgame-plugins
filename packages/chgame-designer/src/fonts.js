// fonts.js - the fonts the scenes can use: Adafruit GFXfont headers of the CHGfx library
// and of the project, plus CHGfx's built-in 5x7 (a port of load_fonts() in server.py).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

function numbers(text) {
  return (String(text).match(/-?(?:0[xX][0-9a-fA-F]+|\d+)/g) || []).map((n) => {
    const neg = n.startsWith("-");
    const v = neg ? n.slice(1) : n;
    const x = /^0[xX]/.test(v) ? parseInt(v, 16) : parseInt(v, 10);
    return neg ? -x : x;
  });
}

const stripComments = (text) => String(text).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "");

/** A header with one GFXfont -> { name, bitmap, glyphs, first, last, yAdvance }, or null. */
export function parseGfxFont(source) {
  const text = stripComments(source);
  const m = /GFXfont\s+(\w+)\s*(?:PROGMEM\s*)?=\s*\{([\s\S]*?)\}\s*;/.exec(text);
  if (!m) return null;
  const [, name, body] = m;
  const tail = numbers(body.replace(/\([^)]*\)\s*\w+/g, "")); // drop the two pointer casts
  if (tail.length < 3) return null;
  const [first, last, yAdvance] = tail.slice(-3);
  const bm = /uint8_t\s+\w+\s*\[\s*\]\s*(?:PROGMEM\s*)?=\s*\{([\s\S]*?)\}\s*;/.exec(text);
  const gl = /GFXglyph\s+\w+\s*\[\s*\]\s*(?:PROGMEM\s*)?=\s*\{([\s\S]*)\}\s*;/.exec(text.slice(0, m.index));
  if (!bm || !gl) return null;
  const glyphs = [...gl[1].matchAll(/\{([^{}]*)\}/g)].map((g) => numbers(g[1]));
  return { name, bitmap: numbers(bm[1]), glyphs, first, last, yAdvance };
}

/** CHGfx_font.h -> the columns of the built-in 5x7, or null. */
export function parseBuiltinFont(source) {
  const m = /chgfx_font5x7\s*\[[^\]]*\]\s*=\s*\{([\s\S]*?)\}\s*;/.exec(stripComments(source));
  return m ? numbers(m[1]) : null;
}

const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const list = (p) => { try { return fs.readdirSync(p).sort(); } catch { return []; } };

function versionKey(v) {
  return v.split(/[.-]/).map((x) => (/^\d+$/.test(x) ? parseInt(x, 10) : 0));
}
function cmpVersion(a, b) {
  const x = versionKey(a), y = versionKey(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
}

/** A CHGfx folder: the library root or its src/ -> src/, or null. */
function chgfxSrc(dir) {
  if (fs.existsSync(path.join(dir, "CHGfx_font.h")) || isDir(path.join(dir, "fonts")) && fs.existsSync(path.join(dir, "CHGfx.h"))) return dir;
  if (isDir(path.join(dir, "src"))) return chgfxSrc(path.join(dir, "src"));
  return null;
}

/**
 * Where the CHGfx sources are, in this order:
 *   1. chgfx_path from chgame.ini (relative to the workspace root, or absolute)
 *   2. Arduino15: packages/CHGame/hardware/ch32v/<newest version>/libraries/CHGfx/src
 *   3. PlatformIO: <core dir>/packages/<any>/libraries/CHGfx/src
 *   4. the project: lib/**\/CHGfx/src
 * @returns {{ dir: string | null, tried: string[] }}
 */
export function findChgfx({ root, chgfxPath, env = process.env, home = os.homedir() }) {
  const tried = [];
  if (chgfxPath) {
    const p = path.isAbsolute(chgfxPath) ? chgfxPath : path.join(root || "", chgfxPath);
    tried.push(p);
    const src = chgfxSrc(p);
    if (src) return { dir: src, tried };
  }
  const arduino = [path.join(home, "Library", "Arduino15"), path.join(home, ".arduino15")];
  if (env.LOCALAPPDATA) arduino.push(path.join(env.LOCALAPPDATA, "Arduino15"));
  if (env.ARDUINO_DATA_DIR) arduino.unshift(env.ARDUINO_DATA_DIR);
  const found = [];
  for (const d of arduino) {
    const base = path.join(d, "packages", "CHGame", "hardware", "ch32v");
    tried.push(base);
    for (const v of list(base)) {
      const src = path.join(base, v, "libraries", "CHGfx", "src");
      if (isDir(src)) found.push({ v, src });
    }
  }
  if (found.length) return { dir: found.sort((a, b) => cmpVersion(a.v, b.v)).pop().src, tried };

  const pio = env.PLATFORMIO_CORE_DIR || path.join(home, ".platformio");
  for (const sub of ["packages", "platforms"]) {
    const base = path.join(pio, sub);
    tried.push(base);
    for (const pkg of list(base)) {
      const src = path.join(base, pkg, "libraries", "CHGfx", "src");
      if (isDir(src)) return { dir: src, tried };
    }
  }

  if (root) {
    const lib = path.join(root, "lib");
    tried.push(lib);
    const stack = [[lib, 0]];
    while (stack.length) {
      const [d, depth] = stack.pop();
      if (path.basename(d) === "CHGfx" && isDir(path.join(d, "src"))) return { dir: path.join(d, "src"), tried };
      if (depth < 4) for (const n of list(d)) if (!n.startsWith(".") && isDir(path.join(d, n))) stack.push([path.join(d, n), depth + 1]);
    }
  }
  return { dir: null, tried };
}

/**
 * The fonts of the CHGfx library: the built-in 5x7 first ({ name: null }), then fonts/*.h.
 * @returns {object[]}
 */
export function libraryFonts(src) {
  const fonts = [];
  try {
    const cols = parseBuiltinFont(fs.readFileSync(path.join(src, "CHGfx_font.h"), "utf8"));
    if (cols) fonts.push({ name: null, label: "built-in 5x7", include: null, columns: cols });
  } catch { /* no built-in font */ }
  for (const n of list(path.join(src, "fonts")).filter((n) => n.endsWith(".h"))) {
    try {
      const f = parseGfxFont(fs.readFileSync(path.join(src, "fonts", n), "utf8"));
      if (f) fonts.push({ ...f, label: f.name, include: `<fonts/${n}>` });
    } catch { /* unreadable */ }
  }
  return fonts;
}
