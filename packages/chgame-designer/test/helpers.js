// Test helpers: a tiny PNG encoder, the DiamondMine checkout for golden tests.
import { deflateSync, crc32 } from "node:zlib";
import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** The diamond-mine repo next to this one (or $DIAMOND_MINE), or null. */
export function diamondMine() {
  const dir = process.env.DIAMOND_MINE || path.resolve(HERE, "../../../../diamond-mine");
  return existsSync(path.join(dir, "ui-designer", "codegen.js")) ? dir : null;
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
