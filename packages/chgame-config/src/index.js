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
 * The VS Code settings that stand in for keys chgame.ini does not set (or for the whole
 * file when there is none): "section.key" ("key" for the global ones) -> setting under
 * "chgame.". Each extension contributes the settings of the keys it reads.
 */
export const SETTINGS = {
  board: "board",
  palette: "palette",
  chgfx_path: "chgfxPath",
  "emulator.rom_path": "emulator.romPath",
  "emulator.auto_reload": "emulator.autoReload",
  "emulator.pause_when_hidden": "emulator.pauseWhenHidden",
  "emulator.swap_ab": "emulator.swapAB",
  "sprites.dir": "sprites.dir",
  "sprites.output": "sprites.output",
  "sprites.layout": "sprites.layout",
  "sprites.header": "sprites.header",
  "scenes.dir": "scenes.dir",
  "scenes.output": "scenes.output",
  "scenes.export_on_save": "scenes.exportOnSave",
};

/**
 * The settings, as ini keys: only those set to something (an empty string is unset).
 * @param {typeof import("vscode")} vscode
 * @param {import("vscode").Uri} folderUri
 * @returns {Record<string, string>} "section.key" or "key" -> value
 */
export function settingValues(vscode, folderUri) {
  const conf = vscode.workspace.getConfiguration("chgame", folderUri);
  /** @type {Record<string, string>} */
  const out = {};
  for (const [id, name] of Object.entries(SETTINGS)) {
    const v = conf.get(name);
    if (v === undefined || v === null || v === "") continue;
    out[id] = String(v);
  }
  return out;
}

/**
 * Settings under what the file says: a key chgame.ini sets wins.
 * @param {Ini} ini
 * @param {Record<string, string>} values  from settingValues
 * @returns {Ini}
 */
export function withDefaults(ini, values) {
  /** @type {Ini} */
  const out = { global: { ...ini.global }, sections: {} };
  for (const [n, sec] of Object.entries(ini.sections)) out.sections[n] = { ...sec };
  for (const [id, v] of Object.entries(values)) {
    const dot = id.indexOf(".");
    const sec = dot < 0 ? out.global : (out.sections[id.slice(0, dot)] ||= {});
    const key = dot < 0 ? id : id.slice(dot + 1);
    if (sec[key] === undefined) sec[key] = v;
  }
  return out;
}

/**
 * chgame.ini of a workspace folder, parsed, with the chgame.* settings for what it
 * does not set; only the settings when there is no file (exists: false).
 * @param {typeof import("vscode")} vscode
 * @param {import("vscode").Uri} folderUri
 * @returns {Promise<Ini & { exists: boolean }>}
 */
export async function readConfig(vscode, folderUri) {
  /** @type {Ini} */
  let ini = { global: {}, sections: {} };
  let exists = false;
  try {
    const raw = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(folderUri, CONFIG_FILE));
    ini = parseIni(new TextDecoder().decode(raw));
    exists = true;
  } catch { /* no file: the settings alone */ }
  return { ...withDefaults(ini, settingValues(vscode, folderUri)), exists };
}

/**
 * Calls cb whenever chgame.ini of the folder is created, changed or deleted, or a
 * chgame.* setting changes.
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
  const folderUri = "uri" in folder ? folder.uri : folder;
  const conf = vscode.workspace.onDidChangeConfiguration((e) => { if (e.affectsConfiguration("chgame", folderUri)) cb(); });
  return vscode.Disposable.from(w, conf);
}

/**
 * @typedef {{ romPath?: string, palette?: string, values?: Record<string, string> }} TemplateOptions
 *   values: "section.key" / "key" -> value, over the template's own (the chgame.* settings)
 * @typedef {{ key: string, help: string[], value: (o: TemplateOptions) => string | undefined,
 *             fallback?: string, legacyGlobal?: boolean }} TemplateKey
 *   value undefined: the key is written commented out, with fallback as its example.
 *   legacyGlobal: older chgame.ini files had this key at the top; it is moved here.
 * @typedef {{ section: string, help?: string[], keys: TemplateKey[] }} TemplateBlock
 */

const HEADER = [
  "CHGame project configuration, read by the CHGame VS Code extensions.",
  "Keys before the first [section] are shared; each extension has its own section.",
  "Paths are relative to the workspace root, or absolute. Comments start with # or ;.",
];

/** @type {TemplateBlock[]} section "" = the global keys */
const BLOCKS = [
  { section: "", keys: [
    { key: "board", value: () => "rev1",
      help: ["board: the CHGame board. rev1 = CHGame Rev1 / Rev 1.5 (default), rev0 = CHGame Rev0."] },
    { key: "palette", value: (o) => o.palette, fallback: "sprites/palette.hex",
      help: ["palette: the 16-colour palette of the sprites, a Lospec .hex file (one RRGGBB a line,", "  RGB444 colours only). Index 15 is transparent. Without it: CHGame's house palette", "  (pal::HOUSE)."] },
    { key: "chgfx_path", value: () => undefined, fallback: "",
      help: ["chgfx_path: the CHGfx library sources, for the fonts in the UI Designer. Only needed", "  when they are not found in Arduino15, PlatformIO or lib/ of the project."] },
  ] },
  { section: "emulator", keys: [
    { key: "rom_path", value: (o) => o.romPath || "build/CHGame.ch32v.CHGame/sketch.ino.bin", legacyGlobal: true,
      help: ["rom_path: the program to run: .bin, .hex, .elf, .chg or .chgame. The emulator", "  watches it for new builds. Without rom_path the newest *.ino.bin (Arduino)", "  or .pio/build/*/firmware.bin (PlatformIO) in the workspace is used.", "  A .chg / .chgame names its own board."] },
    { key: "auto_reload", value: () => "false",
      help: ["auto_reload: true = run every new build as soon as it is written (the game starts", "  over); false = say in the emulator that there is one and wait for Reload (default)."] },
    { key: "pause_when_hidden", value: () => "true",
      help: ["pause_when_hidden: pause the game while the emulator tab is not visible (default true)."] },
    { key: "swap_ab", value: () => "false",
      help: ["swap_ab: true = A and B change places on the keyboard: Z / J press A, X / Space / K", "  press B (default false). A gamepad stays as it is."] },
  ] },
  { section: "sprites", keys: [
    { key: "dir", value: () => "sprites",
      help: ["dir: where \"New Sprite\" puts .chgspr files. Sprites right in this folder go into", "  the main header; sprites anywhere else are grouped by their \"group\" field, or", "  by the name of their folder."] },
    { key: "output", value: () => undefined, fallback: "src/sprites",
      help: ["output: the folder for the generated C headers. Without it no headers are written."] },
    { key: "layout", value: () => "groups",
      help: ["layout: single = everything in one header; files = one header a sprite;", "  groups = one header a group (default)."] },
    { key: "header", value: () => "sprites.h",
      help: ["header: the main header, with the palette and SPRITE_TRANSPARENT."] },
  ] },
  { section: "scenes", keys: [
    { key: "dir", value: () => "scenes", help: ["dir: where \"New Scene\" puts .chgscr files."] },
    { key: "output", value: () => undefined, fallback: "src/ui/scenes",
      help: ["output: the folder for the generated scene headers (default: next to the .chgscr)."] },
    { key: "export_on_save", value: () => "true",
      help: ["export_on_save: write <output>/<scene>.h every time a scene is saved."] },
  ] },
];

/** The sections of the template, without the global keys. */
export const SECTIONS = BLOCKS.filter((b) => b.section).map((b) => b.section);

/** @param {string} section @param {TemplateKey} k @param {TemplateOptions} o */
function valueOf(section, k, o) {
  return o.values?.[section ? `${section}.${k.key}` : k.key] ?? k.value(o);
}

/** @param {TemplateKey} k @param {TemplateOptions} o @param {string} [value] */
function renderKey(k, o, value = k.value(o)) {
  const line = value === undefined ? `# ${k.key}=${k.fallback ?? ""}` : `${k.key}=${value}`;
  return [...k.help.map((h) => `# ${h}`), line];
}

/** @param {TemplateBlock} b @param {TemplateOptions} o */
function renderBlock(b, o) {
  const keys = b.keys.map((k) => renderKey(k, o, valueOf(b.section, k, o)));
  // the global keys are spaced out, the keys of a section are not
  const body = b.section ? keys.flat() : keys.flatMap((k, i) => (i ? ["", ...k] : k));
  return [...(b.section ? [`[${b.section}]`] : []), ...body];
}

/**
 * A new chgame.ini with every section, commented.
 * @param {TemplateOptions} [opts]
 */
export function configTemplate(opts = {}) {
  const parts = [HEADER.map((h) => `# ${h}`), ...BLOCKS.map((b) => renderBlock(b, opts))];
  return parts.map((p) => p.join("\n")).join("\n\n") + "\n";
}

/**
 * What an existing chgame.ini is missing for some extension, filled in without touching
 * anything else in the file (comments, order, values).
 *   - a missing section is added at the end, every key with its help;
 *   - a missing key of a section that is there is added at the end of that section,
 *     unless the file has it commented out (# key=...): left out on purpose. Keys the
 *     template itself has commented out are not added to an existing section;
 *   - a legacyGlobal key at the top of the file (rom_path of older files) moves into its
 *     section, when that section does not set it already.
 * @param {string} text  the chgame.ini as it is
 * @param {{ sections: string[], opts?: TemplateOptions }} want  "" for the global keys
 * @returns {{ text: string, changes: string[] }}  changes: what was added or moved, for people
 */
export function completeConfig(text, { sections, opts = {} }) {
  const eol = /\r\n/.test(text) ? "\r\n" : "\n";
  const lines = String(text).split(/\r?\n/);
  if (lines.length && lines[lines.length - 1] === "") lines.pop();
  /** @type {string[]} */
  const changes = [];

  /** regions: "" = global, then one per section header (repeated sections: the last one gets new keys) */
  const regions = () => {
    /** @type {Map<string, { start: number, end: number }>} start: first line after the header, end: after the last non-blank line */
    const map = new Map();
    let name = "", start = 0;
    const close = (/** @type {number} */ end) => {
      let e = end;
      while (e > start && !lines[e - 1].trim()) e--;
      map.set(name, { start, end: e });
    };
    lines.forEach((l, i) => {
      const m = /^\s*\[\s*([^\]]*?)\s*\]/.exec(l);
      if (!m) return;
      close(i);
      name = m[1].toLowerCase();
      start = i + 1;
    });
    close(lines.length);
    return map;
  };
  const keyLine = (/** @type {string} */ key, /** @type {boolean} */ commented) =>
    new RegExp(`^\\s*${commented ? "[#;]\\s*" : ""}${key}\\s*=`, "i");
  const findLine = (/** @type {{ start: number, end: number }} */ r, /** @type {string} */ key, /** @type {boolean} */ commented) => {
    for (let i = r.start; i < r.end; i++) if (keyLine(key, commented).test(lines[i])) return i;
    return -1;
  };

  // legacy keys at the top move into their sections
  const values = { ...opts };
  /** @type {Map<string, string>} section.key -> value taken from the top */
  const moved = new Map();
  for (const b of BLOCKS) {
    if (!b.section || !sections.includes(b.section)) continue;
    for (const k of b.keys) {
      if (!k.legacyGlobal) continue;
      const ini = parseIni(lines.join("\n"));
      if (ini.global[k.key] === undefined || section(ini, b.section)[k.key] !== undefined) continue;
      const at = findLine(regions().get("") || { start: 0, end: 0 }, k.key, false);
      if (at < 0) continue;
      moved.set(`${b.section}.${k.key}`, ini.global[k.key]);
      lines.splice(at, 1);
      changes.push(`${k.key} moved into [${b.section}]`);
    }
  }

  for (const b of BLOCKS) {
    if (!sections.includes(b.section)) continue;
    const ini = parseIni(lines.join("\n"));
    const has = b.section ? ini.sections[b.section] : ini.global;
    const r = regions().get(b.section);
    if (!has || !r) {
      // a new section at the end
      while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
      const block = b.keys.map((k) => renderKey(k, values, moved.get(`${b.section}.${k.key}`) ?? valueOf(b.section, k, values)));
      lines.push(...(lines.length ? [""] : []), `[${b.section}]`, ...block.flat());
      if (!moved.has(`${b.section}.rom_path`)) changes.push(`[${b.section}] section`);
      continue;
    }
    /** @type {string[]} */
    const add = [];
    for (const k of b.keys) {
      const value = moved.get(`${b.section}.${k.key}`) ?? valueOf(b.section, k, values);
      if (has[k.key] !== undefined || value === undefined || findLine(r, k.key, true) >= 0) continue;
      add.push(...renderKey(k, values, value));
      if (!moved.has(`${b.section}.${k.key}`)) changes.push(b.section ? `[${b.section}] ${k.key}` : k.key);
    }
    if (!add.length) continue;
    // global keys: a blank line between them and what is above or below
    const before = !b.section && r.end > r.start ? [""] : [];
    const after = !b.section && r.end === r.start && r.end < lines.length ? [""] : [];
    lines.splice(r.end, 0, ...before, ...add, ...after);
  }
  return { text: lines.join(eol) + eol, changes };
}

/**
 * chgame.ini with one key set, the rest of the file as it is: the key's line is
 * replaced; else a commented-out "# key=..." of that section becomes it; else the key
 * goes at the end of its section, or a new section at the end of the file.
 * @param {string} text
 * @param {string} sectionName  "" for a global key
 * @param {string} key
 * @param {string} value
 */
export function setConfigValue(text, sectionName, key, value) {
  const eol = /\r\n/.test(text) ? "\r\n" : "\n";
  const lines = String(text).split(/\r?\n/);
  if (lines.length && lines[lines.length - 1] === "") lines.pop();
  const want = sectionName.toLowerCase();
  let cur = "", start = 0, end = -1, found = want === "";
  let active = -1, commented = -1;
  const esc = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  for (let i = 0; i <= lines.length; i++) {
    const m = i < lines.length ? /^\s*\[\s*([^\]]*?)\s*\]/.exec(lines[i]) : null;
    if (m || i === lines.length) {
      if (cur === want && end < 0) end = i;
      if (m) { cur = m[1].toLowerCase(); if (cur === want && !found) { found = true; start = i + 1; end = -1; } }
      continue;
    }
    if (cur !== want) continue;
    if (new RegExp(`^\\s*${esc}\\s*=`, "i").test(lines[i])) active = i;
    else if (commented < 0 && new RegExp(`^\\s*[#;]\\s*${esc}\\s*=`, "i").test(lines[i])) commented = i;
  }
  const line = `${key}=${value}`;
  if (active >= 0) lines[active] = line;
  else if (commented >= 0) lines[commented] = line;
  else if (found) {
    let at = end < 0 ? lines.length : end;
    while (at > start && !lines[at - 1].trim()) at--;
    lines.splice(at, 0, line);
  } else {
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    lines.push(...(lines.length ? [""] : []), `[${sectionName}]`, line);
  }
  return lines.join(eol) + eol;
}

/**
 * Sets one key for good: in chgame.ini when the folder has one (into the open
 * document, then saved, so unsaved changes there are kept), else in the workspace
 * setting that stands in for it.
 * @param {typeof import("vscode")} vscode
 * @param {import("vscode").Uri} folderUri
 * @param {string} sectionName  "" for a global key
 * @param {string} key
 * @param {string} value
 * @returns {Promise<"chgame.ini" | "settings">}
 */
export async function writeConfigValue(vscode, folderUri, sectionName, key, value) {
  const uri = vscode.Uri.joinPath(folderUri, CONFIG_FILE);
  let there = true;
  try { await vscode.workspace.fs.stat(uri); } catch { there = false; }
  if (!there) {
    const name = /** @type {Record<string, string>} */ (SETTINGS)[sectionName ? `${sectionName}.${key}` : key];
    if (!name) throw new Error(`no setting for ${sectionName ? `[${sectionName}] ` : ""}${key}`);
    await vscode.workspace.getConfiguration("chgame", folderUri).update(name, value, vscode.ConfigurationTarget.WorkspaceFolder);
    return "settings";
  }
  const doc = await vscode.workspace.openTextDocument(uri);
  const edit = new vscode.WorkspaceEdit();
  edit.replace(uri, new vscode.Range(0, 0, doc.lineCount, 0), setConfigValue(doc.getText(), sectionName, key, value));
  await vscode.workspace.applyEdit(edit);
  await doc.save();
  return CONFIG_FILE;
}

/** First lines of headers the UI Designer (or DiamondMine's png2h.py) wrote. */
const SPRITE_HEADER_MARKS = ["GENERATED by CHGame UI Designer (sprites)", "GENERATED by scripts/png2h.py"];
const SCENE_HEADER_MARK = "GENERATED by CHGame UI Designer from";

/**
 * A palette the UI Designer takes: a Lospec .hex of exactly 16 lines of RRGGBB, every
 * channel on the RGB444 grid (00, 11 ... ff). Intel HEX firmware starts with ":".
 */
export function looksLikePalette(/** @type {string} */ text) {
  const lines = text.split(/\r?\n/).map((l) => l.trim().replace(/^#/, "")).filter(Boolean);
  return lines.length === 16 && lines.every((l) => /^([0-9a-f])\1([0-9a-f])\2([0-9a-f])\3$/i.test(l));
}

const EXCLUDE = "{**/node_modules/**,**/.git/**,**/.pio/libdeps/**}";
const ROM_GLOB = "{**/*.ino.bin,**/.pio/build/*/firmware.bin}";

/**
 * What a new chgame.ini can say from what is in the workspace: the newest build
 * (rom_path), the palette, when there is exactly one palette .hex, and the folders
 * that already hold generated sprite / scene headers (output). Only for
 * generating chgame.ini: the extensions never look for a palette on their own.
 * @param {typeof import("vscode")} vscode
 * @param {import("vscode").Uri} folderUri
 * @returns {Promise<TemplateOptions>}
 */
export async function detectOptions(vscode, folderUri) {
  const rel = (/** @type {import("vscode").Uri} */ u) => vscode.workspace.asRelativePath(u, false);
  /** @type {TemplateOptions} */
  const opts = { values: settingValues(vscode, folderUri) };
  let best = -1;
  for (const uri of await vscode.workspace.findFiles(new vscode.RelativePattern(folderUri, ROM_GLOB), EXCLUDE, 200)) {
    if (/\.with_bootloader\.bin$/i.test(uri.path)) continue;
    try {
      const st = await vscode.workspace.fs.stat(uri);
      if (st.mtime > best) { best = st.mtime; opts.romPath = rel(uri); }
    } catch { /* gone */ }
  }
  const palettes = [];
  for (const uri of await vscode.workspace.findFiles(new vscode.RelativePattern(folderUri, "**/*.hex"), EXCLUDE, 50)) {
    try { if (looksLikePalette(new TextDecoder().decode(await vscode.workspace.fs.readFile(uri)))) palettes.push(rel(uri)); } catch { /* gone */ }
  }
  if (palettes.length === 1) opts.palette = palettes[0];
  // where generated headers already are: [sprites] / [scenes] output
  /** @type {Record<string, Map<string, number>>} */
  const dirs = { "sprites.output": new Map(), "scenes.output": new Map() };
  for (const uri of await vscode.workspace.findFiles(new vscode.RelativePattern(folderUri, "**/*.h"), EXCLUDE, 2000)) {
    let first = "";
    try { first = new TextDecoder().decode((await vscode.workspace.fs.readFile(uri)).subarray(0, 200)).split("\n")[0]; } catch { continue; }
    const id = SPRITE_HEADER_MARKS.some((m) => first.includes(m)) ? "sprites.output" : first.includes(SCENE_HEADER_MARK) ? "scenes.output" : null;
    if (!id) continue;
    const dir = rel(uri).split("/").slice(0, -1).join("/");
    dirs[id].set(dir, (dirs[id].get(dir) || 0) + 1);
  }
  for (const [id, m] of Object.entries(dirs)) {
    const best = [...m].sort((a, b) => b[1] - a[1])[0];
    if (best && best[0] && opts.values && opts.values[id] === undefined) opts.values[id] = best[0];
  }
  return opts;
}

/**
 * The "Generate chgame.ini" command, the same in every CHGame extension: creates the
 * file with every section, or, when there is one, offers to add every section and key
 * it lacks (see completeConfig) - for all the extensions, so one run is enough.
 * Values come from the chgame.* settings, then from what is in the workspace.
 * Unsaved changes of an open chgame.ini are kept: the edit goes into that document,
 * then it is saved. Opens the file in the end.
 * @param {typeof import("vscode")} vscode
 * @param {import("vscode").Uri} folderUri
 * @returns {Promise<"created" | "completed" | "complete" | "cancelled">}
 */
export async function generateConfig(vscode, folderUri) {
  const uri = vscode.Uri.joinPath(folderUri, CONFIG_FILE);
  const show = async () => vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri));
  let there = true;
  try { await vscode.workspace.fs.stat(uri); } catch { there = false; }
  const opts = await detectOptions(vscode, folderUri);
  if (!there) {
    await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(configTemplate(opts)));
    await show();
    vscode.window.showInformationMessage(`Created ${CONFIG_FILE}.`);
    return "created";
  }
  const doc = await vscode.workspace.openTextDocument(uri);
  const { text, changes } = completeConfig(doc.getText(), { sections: ["", ...SECTIONS], opts });
  if (!changes.length) {
    await show();
    vscode.window.showInformationMessage(`${CONFIG_FILE} already has every section.`);
    return "complete";
  }
  const ADD = "Add", OPEN = "Just Open";
  const pick = await vscode.window.showInformationMessage(
    `${CONFIG_FILE} already exists. Add what is missing?`,
    { modal: true, detail: `${changes.join("\n")}\n\nNothing else in the file changes.` },
    ADD, OPEN
  );
  if (pick === OPEN) await show();
  if (pick !== ADD) return "cancelled";
  const edit = new vscode.WorkspaceEdit();
  edit.replace(uri, new vscode.Range(0, 0, doc.lineCount, 0), text);
  await vscode.workspace.applyEdit(edit);
  await doc.save();
  await show();
  return "completed";
}
