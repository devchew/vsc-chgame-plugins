import { test } from "node:test";
import assert from "node:assert/strict";
import { parseIni, section, bool, boardOf, configTemplate, completeConfig, SECTIONS, withDefaults, looksLikePalette, setConfigValue } from "../src/index.js";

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

test("completeConfig: a complete file stays as it is", () => {
  const text = configTemplate({ palette: "p.hex" });
  const r = completeConfig(text, { sections: ["", ...SECTIONS], opts: { palette: "q.hex" } });
  assert.deepEqual(r.changes, []);
  assert.equal(r.text, text);
});

test("completeConfig: adds missing sections and keys, keeps everything else", () => {
  const text = "; mine\nboard=rev0\n\n[emulator] ; emu\nrom_path=a.bin\n\n[sprites]\noutput=src/sprites\n# layout=single\n";
  const r = completeConfig(text, { sections: ["", "sprites", "scenes"], opts: { palette: "sprites/a.hex" } });
  assert.deepEqual(r.changes, ["palette", "[sprites] dir", "[sprites] header", "[scenes] section"]);
  for (const line of text.trim().split("\n")) assert.ok(r.text.includes(line), line);
  const ini = parseIni(r.text);
  assert.equal(ini.global.board, "rev0");
  assert.equal(ini.global.palette, "sprites/a.hex");
  assert.equal(ini.global.chgfx_path, undefined);
  assert.deepEqual(section(ini, "sprites"), { output: "src/sprites", dir: "sprites", header: "sprites.h" });
  assert.equal(section(ini, "scenes").export_on_save, "true");
  assert.equal(section(ini, "emulator").rom_path, "a.bin");
  // what was added goes into its own section, not after the next one
  assert.ok(r.text.indexOf("palette=") < r.text.indexOf("[emulator]"));
  assert.ok(r.text.indexOf("header=sprites.h") < r.text.indexOf("[scenes]"));
});

test("completeConfig: rom_path at the top moves into [emulator]", () => {
  const r = completeConfig("rom_path=build/x.chg\nboard=rev1\n", { sections: ["", "emulator"], opts: { romPath: "other.bin" } });
  assert.deepEqual(r.changes, ["rom_path moved into [emulator]"]);
  const ini = parseIni(r.text);
  assert.equal(ini.global.rom_path, undefined);
  assert.equal(section(ini, "emulator").rom_path, "build/x.chg");
});

test("completeConfig: a file that starts with a section, CRLF", () => {
  const r = completeConfig("[scenes]\r\ndir=ui\r\n", { sections: [""], opts: {} });
  assert.deepEqual(r.changes, ["board"]);
  assert.match(r.text, /^# board:.*\r\nboard=rev1\r\n\r\n\[scenes\]\r\ndir=ui\r\n$/);
});

test("withDefaults: the file wins, settings fill the rest", () => {
  const ini = withDefaults(parseIni("palette=a.hex\n[sprites]\nlayout=single\n"),
    { palette: "b.hex", board: "rev0", "sprites.layout": "files", "sprites.output": "src/s", "scenes.export_on_save": "false" });
  assert.equal(ini.global.palette, "a.hex");
  assert.equal(ini.global.board, "rev0");
  assert.deepEqual(section(ini, "sprites"), { layout: "single", output: "src/s" });
  assert.equal(bool(section(ini, "scenes").export_on_save, true), false);
});

test("template values from the settings", () => {
  const ini = parseIni(configTemplate({ palette: "p.hex", values: { "sprites.output": "src/s", palette: "q.hex" } }));
  assert.equal(ini.global.palette, "q.hex");
  assert.equal(section(ini, "sprites").output, "src/s");
});

test("looksLikePalette", () => {
  const sixteen = Array.from({ length: 16 }, (_, i) => (i * 0x111111).toString(16).padStart(6, "0")).join("\n");
  assert.ok(looksLikePalette(sixteen));
  assert.ok(!looksLikePalette("000000\nffffff\n"));
  assert.ok(!looksLikePalette(sixteen.replace("111111", "123456")));
  assert.ok(!looksLikePalette(":100000000C9434000C944A000C944A000C944A00B6\n"));
  assert.ok(!looksLikePalette(""));
});

test("setConfigValue: replaces, uncomments, appends, adds the section", () => {
  const ini = "board=rev1\n\n[sprites]\ndir=sprites\n# output=src/sprites\nlayout=groups\n\n[scenes]\ndir=scenes\n";
  assert.equal(setConfigValue(ini, "sprites", "output", "A/src/sprites"), ini.replace("# output=src/sprites", "output=A/src/sprites"));
  assert.equal(setConfigValue(ini, "sprites", "layout", "single"), ini.replace("layout=groups", "layout=single"));
  assert.equal(setConfigValue(ini, "scenes", "output", "x"), ini + "output=x\n");
  assert.equal(setConfigValue(ini, "sprites", "header", "s.h"), ini.replace("layout=groups\n", "layout=groups\nheader=s.h\n"));
  assert.equal(setConfigValue(ini, "", "palette", "p.hex"), ini.replace("board=rev1\n", "board=rev1\npalette=p.hex\n"));
  assert.equal(setConfigValue("board=rev1\n", "emulator", "rom_path", "a.bin"), "board=rev1\n\n[emulator]\nrom_path=a.bin\n");
  assert.equal(parseIni(setConfigValue(ini, "sprites", "output", "o")).sections.scenes.output, undefined);
});
