import { test } from "node:test";
import assert from "node:assert/strict";
import { readPng, toIndices, kindFromName, pngToSprite, PngError } from "../src/sprites/png-import.js";
import { parseSprite, serializeSprite } from "../src/sprites/format.js";
import { encodePng, rgbaPng } from "./helpers.js";

const PALETTE = Array.from({ length: 16 }, (_, i) => [i * 17, i * 17, i * 17]);
const px = (i, a = 255) => [i * 17, i * 17, i * 17, a];

test("RGBA with every filter type", () => {
  const pixels = [
    [px(1), px(2), px(3), px(0, 0)],
    [px(4), px(5), px(6), px(7)],
    [px(8), px(9), px(10), px(11)],
    [px(12), px(13), px(14), px(15)],
    [px(3), px(1), px(4), px(1)],
  ];
  const { w, h, rows } = readPng(rgbaPng(pixels, [0, 1, 2, 3, 4]));
  assert.equal(w, 4);
  assert.equal(h, 5);
  assert.deepEqual(rows, pixels);
});

test("indexed 4 bit with tRNS, grey 2 bit, RGB 16 bit", () => {
  const plte = PALETTE.flat();
  const idx = encodePng({ w: 3, h: 1, depth: 4, ctype: 3, plte, trns: [0, 255], rows: [Uint8Array.from([0x01, 0x20])] });
  assert.deepEqual(readPng(idx).rows[0], [[0, 0, 0, 0], [17, 17, 17, 255], [34, 34, 34, 255]]);
  // 2 bit grey: 0, 1, 2, 3 -> 0, 85, 170, 255
  const grey = encodePng({ w: 4, h: 1, depth: 2, ctype: 0, rows: [Uint8Array.from([0b00011011])] });
  assert.deepEqual(readPng(grey).rows[0].map((p) => p[0]), [0, 85, 170, 255]);
  const rgb16 = encodePng({ w: 1, h: 1, depth: 16, ctype: 2, rows: [Uint8Array.from([0x11, 0xff, 0x22, 0x00, 0x33, 0x80])] });
  assert.deepEqual(readPng(rgb16).rows[0][0], [0x11, 0x22, 0x33, 255]);
});

test("not a PNG, interlaced", () => {
  assert.throws(() => readPng(new Uint8Array([1, 2, 3])), PngError);
  const png = rgbaPng([[px(1)]]);
  png[8 + 8 + 12] = 1; // IHDR interlace byte (the CRC is not checked)
  assert.throws(() => readPng(png), /interlaced/);
});

test("colours off the palette: refused, or the nearest with a note", () => {
  const rows = [[[0, 0, 0, 255], [20, 20, 20, 255], [0, 0, 0, 10]]];
  const strict = toIndices(rows, PALETTE, false, "x.png");
  assert.equal(strict.pixels, null);
  assert.match(strict.off[0], /x\.png: colour #141414 is not in the palette \(1 px, first at x=1 y=0\); nearest is index 1 #111111/);
  assert.deepEqual(toIndices(rows, PALETTE, true).pixels, [[0, 1, 15]]);
});

test("kinds from file names", () => {
  assert.deepEqual(kindFromName("sprites/conveyor.r4.png"), { stem: "conveyor", kind: "r4", count: 4 });
  assert.deepEqual(kindFromName("belt.F8.PNG"), { stem: "belt", kind: "frames", count: 8 });
  assert.deepEqual(kindFromName("drill.png"), { stem: "drill", kind: "single", count: 1 });
});

test("a strip becomes frames, a .chgspr that parses", () => {
  const strip = [[px(1), px(2), px(3), px(4)], [px(5), px(6), px(7), px(15, 0)]];
  const { stem, sprite } = pngToSprite(rgbaPng(strip), "belt.f2.png", PALETTE);
  assert.equal(stem, "belt");
  assert.deepEqual(sprite, { version: 1, kind: "frames", w: 2, h: 2, frames: [["12", "56"], ["34", "7f"]] });
  const parsed = parseSprite(serializeSprite(sprite), "belt.chgspr");
  assert.equal(parsed.sprite.cname, "SPR_BELT");
  assert.equal(parsed.sprite.frames.length, 2);
  assert.throws(() => pngToSprite(rgbaPng(strip), "x.f3.png", PALETTE), /does not split into 3/);
  assert.throws(() => pngToSprite(rgbaPng(strip), "x.r4.png", PALETTE), /square/);
});
