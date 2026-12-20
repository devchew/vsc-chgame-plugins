// png-import.js - PNG -> .chgspr (a port of read_png / to_indices from png2h.py).
// Non-interlaced PNGs of any colour type, bit depth 1..16. A pixel with alpha below
// 128 becomes index 15 (transparent); every other pixel must be a palette colour, or,
// with nearest, the closest one.
//
// File names say the kind, as png2h.py read them:
//     drill.png        -> drill.chgspr, single
//     conveyor.r4.png  -> conveyor.chgspr, r4 (square; turned in the header)
//     belt.f8.png      -> belt.chgspr, frames: the strip cut left to right into 8
import { inflateSync } from "node:zlib";
import { TRANSPARENT, framesToRows, serializeSprite } from "./format.js";

export class PngError extends Error {}

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

/**
 * @param {Uint8Array} data
 * @returns {{ w: number, h: number, rows: number[][][] }} rows[y][x] = [r, g, b, a]
 */
export function readPng(data, name = "PNG") {
  const buf = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  if (buf.length < 8 || SIGNATURE.some((v, i) => buf[i] !== v)) throw new PngError(`${name}: not a PNG file`);
  let pos = 8, hdr = null, plte = null, trns = null;
  const idat = [];
  while (pos + 8 <= buf.length) {
    const length = buf.readUInt32BE(pos);
    const kind = buf.toString("latin1", pos + 4, pos + 8);
    const chunk = buf.subarray(pos + 8, pos + 8 + length);
    pos += 12 + length;
    if (kind === "IHDR") {
      hdr = { w: chunk.readUInt32BE(0), h: chunk.readUInt32BE(4), depth: chunk[8], ctype: chunk[9], interlace: chunk[12] };
    } else if (kind === "PLTE") plte = chunk;
    else if (kind === "tRNS") trns = chunk;
    else if (kind === "IDAT") idat.push(chunk);
    else if (kind === "IEND") break;
  }
  if (!hdr) throw new PngError(`${name}: no IHDR chunk`);
  const { w, h, depth, ctype, interlace } = hdr;
  if (interlace) throw new PngError(`${name}: interlaced PNG, save it without interlacing`);
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ctype];
  if (!channels) throw new PngError(`${name}: unknown PNG colour type ${ctype}`);
  if (ctype === 3 && !plte) throw new PngError(`${name}: indexed PNG without a palette`);

  const bitsPx = channels * depth;
  const stride = (w * bitsPx + 7) >> 3;
  const bpp = Math.max(1, bitsPx >> 3);
  let raw;
  try {
    raw = inflateSync(Buffer.concat(idat));
  } catch (e) {
    throw new PngError(`${name}: broken image data (${e.message})`);
  }
  const rows = [];
  let prev = new Uint8Array(stride);
  for (let y = 0; y < h; y++) {
    const start = y * (stride + 1);
    const ftype = raw[start];
    const line = Uint8Array.from(raw.subarray(start + 1, start + 1 + stride));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? line[i - bpp] : 0;
      const b = prev[i];
      const c = i >= bpp ? prev[i - bpp] : 0;
      if (ftype === 1) line[i] = (line[i] + a) & 0xff;
      else if (ftype === 2) line[i] = (line[i] + b) & 0xff;
      else if (ftype === 3) line[i] = (line[i] + ((a + b) >> 1)) & 0xff;
      else if (ftype === 4) line[i] = (line[i] + paeth(a, b, c)) & 0xff;
      else if (ftype !== 0) throw new PngError(`${name}: bad PNG filter ${ftype}`);
    }
    prev = line;

    // samples; 16-bit ones keep their high byte
    let samples;
    if (depth === 8) samples = Array.from(line);
    else if (depth === 16) samples = Array.from(line.filter((_, i) => i % 2 === 0));
    else {
      const perByte = 8 / depth, mask = (1 << depth) - 1;
      samples = [];
      for (const byte of line) for (let k = 0; k < perByte; k++) samples.push((byte >> (8 - depth * (k + 1))) & mask);
    }
    const row = [];
    for (let x = 0; x < w; x++) {
      const s = samples.slice(x * channels, (x + 1) * channels);
      let r, g, b, al;
      if (ctype === 3) {
        const i = s[0];
        [r, g, b] = [plte[i * 3], plte[i * 3 + 1], plte[i * 3 + 2]];
        al = trns && i < trns.length ? trns[i] : 255;
      } else if (ctype === 0 || ctype === 4) {
        const v = depth < 8 ? Math.floor((s[0] * 255) / ((1 << depth) - 1)) : s[0];
        r = g = b = v;
        al = ctype === 4 ? s[1] : 255;
      } else {
        [r, g, b] = s;
        al = ctype === 6 ? s[3] : 255;
      }
      row.push([r, g, b, al]);
    }
    rows.push(row);
  }
  return { w, h, rows };
}

/**
 * Pixels -> palette indices. Colours not in the palette are collected in `off`;
 * with nearest they take the closest colour, else the result is null.
 * @returns {{ pixels: number[][] | null, off: string[] }}
 */
export function toIndices(rows, palette, nearest, name = "PNG") {
  const lookup = new Map(palette.map((c, i) => [c.join(","), i])); // a repeated colour: the last index, as png2h.py
  const bad = new Map();
  const pixels = rows.map((row, y) => row.map(([r, g, b, a], x) => {
    if (a < 128) return TRANSPARENT;
    let idx = lookup.get(`${r},${g},${b}`);
    if (idx === undefined) {
      let best = 0, bd = Infinity;
      for (let i = 0; i < 16; i++) {
        const d = (palette[i][0] - r) ** 2 + (palette[i][1] - g) ** 2 + (palette[i][2] - b) ** 2;
        if (d < bd) { bd = d; best = i; }
      }
      idx = best;
      const k = `${r},${g},${b}`;
      if (!bad.has(k)) bad.set(k, []);
      bad.get(k).push([x, y, idx]);
    }
    return idx;
  }));
  const hx = (v) => v.toString(16).padStart(2, "0");
  const off = [...bad].map(([k, where]) => {
    const [r, g, b] = k.split(",").map(Number);
    const [x, y, idx] = where[0];
    const p = palette[idx];
    return `${name}: colour #${hx(r)}${hx(g)}${hx(b)} is not in the palette (${where.length} px, first at x=${x} y=${y}); ` +
      `nearest is index ${idx} #${hx(p[0])}${hx(p[1])}${hx(p[2])}`;
  });
  return { pixels: off.length && !nearest ? null : pixels, off };
}

/** "conveyor.r4.png" -> { stem: "conveyor", kind: "r4", count: 4 } */
export function kindFromName(file) {
  let stem = String(file).split(/[\\/]/).pop().replace(/\.png$/i, "");
  let kind = "single", count = 1;
  let m = /^(.+)\.r4$/i.exec(stem);
  if (m) { stem = m[1]; kind = "r4"; count = 4; }
  m = /^(.+)\.f([0-9]+)$/i.exec(stem);
  if (m) { stem = m[1]; kind = "frames"; count = Math.max(1, parseInt(m[2], 10)); }
  return { stem, kind, count };
}

/**
 * A PNG file -> the .chgspr object.
 * @returns {{ stem: string, sprite: object | null, off: string[] }}  sprite is null when
 *   colours are off the palette and nearest is false.
 */
export function pngToSprite(data, file, palette, { nearest = false } = {}) {
  const { stem, kind, count } = kindFromName(file);
  const { w, h, rows } = readPng(data, file);
  const { pixels, off } = toIndices(rows, palette, nearest, file);
  if (!pixels) return { stem, sprite: null, off };
  let frames, fw = w;
  if (kind === "frames" && count > 1) {
    if (w % count) throw new PngError(`${file}: ${w} px wide does not split into ${count} frames`);
    fw = w / count;
    frames = [];
    for (let f = 0; f < count; f++) frames.push(pixels.map((row) => row.slice(f * fw, (f + 1) * fw)));
  } else {
    if (kind === "r4" && w !== h) throw new PngError(`${file}: .r4 needs a square sprite, this one is ${w}x${h}`);
    frames = [pixels];
  }
  const sprite = { version: 1, kind: kind === "frames" && count === 1 ? "single" : kind, w: fw, h, frames: framesToRows(frames) };
  return { stem, sprite, off };
}

export { serializeSprite };
