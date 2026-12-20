// palette.js - the 16-colour palette: a Lospec .hex file, one RRGGBB a line, RGB444 only.

export class PaletteError extends Error {}

/** @returns {number[][]} 16 x [r, g, b] */
export function parsePalette(text, name = "palette") {
  const colours = [];
  String(text).split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim().replace(/^#+/, "");
    if (!line || line.startsWith(";")) return;
    if (!/^[0-9a-fA-F]{6}$/.test(line)) throw new PaletteError(`${name}:${i + 1}: expected RRGGBB, got ${JSON.stringify(line)}`);
    const rgb = [0, 2, 4].map((k) => parseInt(line.slice(k, k + 2), 16));
    if (rgb.some((v) => v % 17))
      throw new PaletteError(`${name}:${i + 1}: ${line} is not an RGB444 colour (every channel must be 00, 11, 22 ... ff)`);
    colours.push(rgb);
  });
  if (colours.length !== 16) throw new PaletteError(`${name}: needs 16 colours, has ${colours.length}`);
  return colours;
}

/** Shown while there is no palette: greys. */
export const GREY_PALETTE = Array.from({ length: 16 }, (_, i) => [i * 17, i * 17, i * 17]);

export const toHex = (palette) => palette.map((c) => c.map((v) => v.toString(16).padStart(2, "0")).join(""));
