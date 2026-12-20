import { test } from "node:test";
import assert from "node:assert/strict";
import { parseIni, section, bool, boardOf, configTemplate } from "../src/index.js";

test("global keys before the first section, sections after", () => {
  const ini = parseIni(`board=rev1
palette=sprites/diamond-mine.hex

[emulator]
rom_path=build/DiamondMine.ino.chg

[Sprites]
Output = DiamondMine/src/sprites
`);
  assert.deepEqual(ini.global, { board: "rev1", palette: "sprites/diamond-mine.hex" });
  assert.deepEqual(section(ini, "emulator"), { rom_path: "build/DiamondMine.ino.chg" });
  assert.deepEqual(section(ini, "sprites"), { output: "DiamondMine/src/sprites" });
  assert.deepEqual(section(ini, "scenes"), {});
});

test("comments: whole lines and after whitespace", () => {
  const ini = parseIni(`# a comment
; another
board=rev0                      ; globalne
palette=a#b.hex   # trailing
[s] ; section comment
k=v;not a comment
`);
  assert.equal(ini.global.board, "rev0");
  assert.equal(ini.global.palette, "a#b.hex");
  assert.equal(section(ini, "s").k, "v;not a comment");
});

test("CRLF, quotes, empty values, lines without =", () => {
  const ini = parseIni('a="x ; y"\r\nb=\r\njunk\r\n=nokey\r\n');
  assert.deepEqual(ini.global, { a: "x ; y", b: "" });
});

test("repeated sections merge, later keys win", () => {
  const ini = parseIni("[a]\nx=1\n[b]\n[a]\nx=2\ny=3\n");
  assert.deepEqual(section(ini, "a"), { x: "2", y: "3" });
});

test("bool and board", () => {
  assert.equal(bool("false", true), false);
  assert.equal(bool(" Yes ", false), true);
  assert.equal(bool("maybe", true), true);
  assert.equal(bool(undefined, false), false);
  assert.equal(boardOf(parseIni("board=REV0")), "rev0");
  assert.equal(boardOf(parseIni("board=rev9")), undefined);
});

test("the template parses into every section", () => {
  const ini = parseIni(configTemplate({ romPath: "build/x.bin", palette: "p.hex" }));
  assert.equal(ini.global.board, "rev1");
  assert.equal(ini.global.palette, "p.hex");
  assert.equal(section(ini, "emulator").rom_path, "build/x.bin");
  assert.equal(section(ini, "sprites").layout, "groups");
  assert.equal(section(ini, "scenes").export_on_save, "true");
});
