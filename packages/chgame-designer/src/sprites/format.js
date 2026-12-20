// format.js - .chgspr files: one sprite, its frames as rows of palette indices in hex.
//
//   { "version": 1, "name": "button_a", "group": "ui", "kind": "single" | "r4" | "frames",
//     "w": 16, "h": 10, "frames": [["ffff44..", ...], ...] }
//
// "name" (optional) replaces the file name as the source of the C name (SPR_BUTTON_A).
// "group" (optional) picks the header in layout=groups; without it the folder's name.
// Index 15 is transparent (SPRITE_TRANSPARENT). An r4 sprite has one frame, as drawn;
// the header holds it turned 0, 90, 180 and 270 degrees clockwise.
import { stringify } from "../common/json.js";

export const SPRITE_EXT = ".chgspr";
export const TRANSPARENT = 15;
export const KINDS = ["single", "r4", "frames"];
export const MAX_SIZE = 256;

/** "button_a" -> "SPR_BUTTON_A" (as png2h.py). */
export function cName(stem) {
  let n = String(stem).replace(/[^0-9A-Za-z]+/g, "_").replace(/^_+|_+$/g, "").toUpperCase();
  if (!n || /^[0-9]/.test(n)) n = "_" + n;
  return "SPR_" + n;
}

/** File name (or path) -> stem: "sprites/ui/button_a.chgspr" -> "button_a". */
export function stemOf(file) {
  const base = String(file).split(/[\\/]/).pop() || "";
  return base.toLowerCase().endsWith(SPRITE_EXT) ? base.slice(0, -SPRITE_EXT.length) : base;
}

/** The C name: from "name" when set (as is when it already is SPR_...), else from the file. */
export function spriteCName(data, file) {
  const n = typeof data?.name === "string" ? data.name.trim() : "";
  if (n) return /^SPR_[A-Z0-9_]+$/.test(n) ? n : cName(n);
  return cName(stemOf(file));
}

/** "Some Folder" -> "some_folder" (the header of a group, as png2h.py named folder headers). */
export function headerStem(group) {
  return String(group).replace(/[^0-9A-Za-z]+/g, "_").replace(/^_+|_+$/g, "").toLowerCase();
}

export function rotateCw(pixels) {
  const h = pixels.length, w = pixels[0].length;
  const out = [];
  for (let y = 0; y < w; y++) {
    const row = [];
    for (let x = 0; x < h; x++) row.push(pixels[h - 1 - x][y]);
    out.push(row);
  }
  return out;
}

/**
 * Parses and checks a .chgspr. Returns { sprite } or { error }.
 * sprite: { cname, name, group, kind, w, h, frames: number[][][] (frame, row, x) }
 */
export function parseSprite(text, file = "") {
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    return { error: `not valid JSON: ${e.message}` };
  }
  return checkSprite(data, file);
}

export function checkSprite(data, file = "") {
  if (!data || typeof data !== "object" || Array.isArray(data)) return { error: "expected a JSON object" };
  const kind = data.kind ?? "single";
  if (!KINDS.includes(kind)) return { error: `kind must be one of ${KINDS.join(", ")}, not ${JSON.stringify(kind)}` };
  const w = data.w, h = data.h;
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || w > MAX_SIZE || h > MAX_SIZE)
    return { error: `w and h must be whole numbers 1..${MAX_SIZE}` };
  if (!Array.isArray(data.frames) || !data.frames.length) return { error: "frames must be a list of at least one frame" };
  if (kind === "r4" && w !== h) return { error: `an r4 sprite must be square, this one is ${w}x${h}` };
  if (data.group !== undefined && data.group !== null && typeof data.group !== "string") return { error: "group must be a string" };
  if (data.name !== undefined && data.name !== null && typeof data.name !== "string") return { error: "name must be a string" };
  const frames = [];
  const list = kind === "r4" ? data.frames.slice(0, 1) : kind === "single" ? data.frames.slice(0, 1) : data.frames;
  for (let f = 0; f < list.length; f++) {
    const rows = list[f];
    if (!Array.isArray(rows) || rows.length !== h) return { error: `frame ${f}: expected ${h} rows` };
    const px = [];
    for (let y = 0; y < h; y++) {
      const row = rows[y];
      if (typeof row !== "string" || row.length !== w || !/^[0-9a-fA-F]*$/.test(row))
        return { error: `frame ${f}, row ${y}: expected ${w} hex digits (palette indices, f = transparent)` };
      px.push([...row].map((c) => parseInt(c, 16)));
    }
    frames.push(px);
  }
  const extra = kind !== "frames" && data.frames.length > 1 ? `${kind} uses only the first of ${data.frames.length} frames` : null;
  return {
    sprite: {
      cname: spriteCName(data, file),
      name: typeof data.name === "string" && data.name.trim() ? data.name.trim() : null,
      group: typeof data.group === "string" ? data.group : null,
      kind, w, h, frames,
    },
    warning: extra,
  };
}

/** Pixels (frame, row, x) -> the "frames" of a .chgspr. */
export function framesToRows(frames) {
  return frames.map((f) => f.map((row) => row.map((v) => v.toString(16)).join("")));
}

/** A .chgspr object -> its file text. Keys in a fixed order. */
export function serializeSprite(data) {
  const out = { version: 1 };
  if (data.name) out.name = data.name;
  if (data.group !== undefined && data.group !== null && data.group !== "") out.group = data.group;
  out.kind = data.kind || "single";
  out.w = data.w;
  out.h = data.h;
  out.frames = data.frames;
  for (const k of Object.keys(data)) if (!(k in out) && !["version", "name", "group"].includes(k)) out[k] = data[k];
  return stringify(out);
}

export function blankSprite(w = 16, h = 16) {
  return { version: 1, kind: "single", w, h, frames: [Array.from({ length: h }, () => "f".repeat(w))] };
}

/** The frames as drawn on screen: r4 turned 4 times. Each a hex string, w*h digits. */
export function displayFrames(sprite) {
  let frames = sprite.frames;
  if (sprite.kind === "r4") {
    frames = [];
    let p = sprite.frames[0];
    for (let t = 0; t < 4; t++) { frames.push(p); p = rotateCw(p); }
  }
  return frames.map((f) => f.map((row) => row.map((v) => v.toString(16)).join("")).join(""));
}
