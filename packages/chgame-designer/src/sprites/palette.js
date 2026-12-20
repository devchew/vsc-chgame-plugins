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

/**
 * CHGame's house palette, pal::HOUSE in the CHGame library (pal::init()'s default):
 * the palette when chgame.ini sets none. RGB444, as RGB888.
 */
export const CHGAME_PALETTE = [
  0x000, 0xfff, 0x042, 0x173, 0x4b5, 0xbbc, 0xe12, 0x702, // INK WHITE FELT_DK FELT FELT_LT SILVER RED WINE
  0xfc2, 0x741, 0x26e, 0x125, 0xfb8, 0x6ef, 0xf0f, 0xfc2, // GOLD WOOD BLUE NAVY SKIN CYAN FX_A FX_B
].map((c) => [(c >> 8) & 15, (c >> 4) & 15, c & 15].map((v) => v * 17));

export const toHex = (palette) => palette.map((c) => c.map((v) => v.toString(16).padStart(2, "0")).join(""));
