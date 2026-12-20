// @ts-check
// chgame.ini: the project configuration shared by the CHGame VS Code extensions.
//
//   board=rev1                  ; keys before the first [section] are global
//   palette=sprites/game.hex
//
//   [emulator]                  ; one section per extension
//   rom_path=build/Game.ino.chg
//
// Comments start with # or ; at the start of a line, or after whitespace
// inside a line. Keys and section names are case-insensitive.

export const CONFIG_FILE = "chgame.ini";
export const BOARDS = ["rev1", "rev0"];

/**
 * @typedef {Record<string, string>} IniSection
 * @typedef {{ global: IniSection, sections: Record<string, IniSection> }} Ini
 */

/** @param {string} line */
function stripComment(line) {
  /** @type {string | null} */
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) { if (ch === quote) quote = null; continue; }
    if ((ch === '"' || ch === "'") && /=\s*$/.test(line.slice(0, i))) { quote = ch; continue; }
    if ((ch === "#" || ch === ";") && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i);
  }
  return line;
}

/** @param {string} v */
function unquote(v) {
  if (v.length >= 2 && ((v[0] === '"' && v.endsWith('"')) || (v[0] === "'" && v.endsWith("'")))) return v.slice(1, -1);
  return v;
}

/**
 * @param {string} text
 * @returns {Ini}
 */
export function parseIni(text) {
  /** @type {Ini} */
  const ini = { global: {}, sections: {} };
  let cur = ini.global;
  for (const raw of String(text).split(/\r?\n/)) {
    const t = stripComment(raw).trim();
    if (!t) continue;
    const sec = /^\[\s*([^\]]*?)\s*\]$/.exec(t);
    if (sec) {
      const name = sec[1].toLowerCase();
      cur = ini.sections[name] ||= {};
      continue;
    }
    const eq = t.indexOf("=");
    if (eq < 0) continue;
    const key = t.slice(0, eq).trim().toLowerCase();
    if (!key) continue;
    cur[key] = unquote(t.slice(eq + 1).trim());
  }
  return ini;
}

/**
 * A section, or {} when the file has none of that name.
 * @param {Ini} ini
 * @param {string} name
 * @returns {IniSection}
 */
export function section(ini, name) {
  return ini.sections[name.toLowerCase()] || {};
}

/**
 * "true"/"yes"/"on"/"1" and "false"/"no"/"off"/"0"; anything else gives def.
 * @param {string | undefined} v
 * @param {boolean} def
 */
export function bool(v, def) {
  if (v === undefined) return def;
  const s = v.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(s)) return true;
  if (["0", "false", "no", "off"].includes(s)) return false;
  return def;
}

/**
 * The board from the global keys, if it is a known one.
 * @param {Ini} ini
 */
export function boardOf(ini) {
  const b = (ini.global.board || "").toLowerCase();
  return BOARDS.includes(b) ? b : undefined;
}

/**
 * chgame.ini of a workspace folder, parsed; empty when there is none.
 * @param {typeof import("vscode")} vscode
 * @param {import("vscode").Uri} folderUri
 * @returns {Promise<Ini & { exists: boolean }>}
 */
export async function readConfig(vscode, folderUri) {
  try {
    const raw = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(folderUri, CONFIG_FILE));
    return { ...parseIni(new TextDecoder().decode(raw)), exists: true };
  } catch {
    return { global: {}, sections: {}, exists: false };
  }
}

/**
 * Calls cb whenever chgame.ini of the folder is created, changed or deleted.
 * @param {typeof import("vscode")} vscode
 * @param {import("vscode").WorkspaceFolder | import("vscode").Uri} folder
 * @param {() => void} cb
 * @returns {import("vscode").Disposable}
 */
export function watchConfig(vscode, folder, cb) {
  const w = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(folder, CONFIG_FILE));
  w.onDidChange(cb);
  w.onDidCreate(cb);
  w.onDidDelete(cb);
  return w;
}

/**
 * A new chgame.ini with every section, commented.
 * @param {{ romPath?: string, palette?: string }} [opts]
 */
export function configTemplate(opts = {}) {
  const rom = opts.romPath || "build/CHGame.ch32v.CHGame/sketch.ino.bin";
  const palette = opts.palette ? `palette=${opts.palette}` : "# palette=sprites/palette.hex";
  return `# CHGame project configuration, read by the CHGame VS Code extensions.
# Keys before the first [section] are shared; each extension has its own section.
# Paths are relative to the workspace root, or absolute. Comments start with # or ;.

# board: the CHGame board. rev1 = CHGame Rev1 / Rev 1.5 (default), rev0 = CHGame Rev0.
board=rev1

# palette: the 16-colour palette of the sprites, a Lospec .hex file (one RRGGBB a line,
#   RGB444 colours only). Index 15 is transparent.
${palette}

# chgfx_path: the CHGfx library sources, for the fonts in the UI Designer. Only needed
#   when they are not found in Arduino15, PlatformIO or lib/ of the project.
# chgfx_path=

[emulator]
# rom_path: the program to run: .bin, .hex, .elf, .chg or .chgame. The emulator
#   reloads it every time it changes. Without rom_path the newest *.ino.bin (Arduino)
#   or .pio/build/*/firmware.bin (PlatformIO) in the workspace is used.
#   A .chg / .chgame names its own board.
rom_path=${rom}

[sprites]
# dir: where "New Sprite" puts .chgspr files. Sprites right in this folder go into
#   the main header; sprites anywhere else are grouped by their "group" field, or
#   by the name of their folder.
dir=sprites
# output: the folder for the generated C headers. Without it no headers are written.
# output=src/sprites
# layout: single = everything in one header; files = one header a sprite;
#   groups = one header a group (default).
layout=groups
# header: the main header, with the palette and SPRITE_TRANSPARENT.
header=sprites.h

[scenes]
# dir: where "New Scene" puts .chgscr files.
dir=scenes
# output: the folder for the generated scene headers (default: next to the .chgscr).
# output=src/ui/scenes
# export_on_save: write <output>/<scene>.h every time a scene is saved.
export_on_save=true
`;
}
