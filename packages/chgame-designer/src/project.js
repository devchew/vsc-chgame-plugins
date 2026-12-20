// @ts-check
// project.js - one workspace folder: chgame.ini, the palette, every .chgspr, the fonts.
// A port of project_info() / load_sprites() / load_fonts() from server.py.
import * as vscode from "vscode";
import path from "node:path";
import { readConfig, section, bool, writeConfigValue, CONFIG_FILE } from "@chgame/config";
import { parseSprite, displayFrames, SPRITE_EXT } from "./sprites/format.js";
import { buildHeaders, writeHeaders, LAYOUTS } from "./sprites/headers.js";
import { parsePalette, CHGAME_PALETTE, toHex } from "./sprites/palette.js";
import { findChgfx, libraryFonts, parseGfxFont } from "./fonts.js";
import { projectForExport, exportPath, sceneHeader } from "./scenes/export.js";
import { parseScene, stemOf as sceneStem } from "./scenes/format.js";

export const EXCLUDE = "{**/node_modules/**,**/.pio/**,**/build/**,**/.git/**}";
const SCREEN = { w: 128, h: 128 };

/** "./a/b/" -> "a/b"; "" stays "". */
export function cleanRel(p) {
  return String(p || "").trim().replace(/\\/g, "/").replace(/^\.\/+/, "").replace(/\/+$/, "").replace(/^\.$/, "");
}

/** The text of a file: the open document's (maybe unsaved), else what is on disk. */
export async function textOf(uri, { disk = false } = {}) {
  if (!disk) {
    const doc = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
    if (doc) return doc.getText();
  }
  return new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
}

export async function exists(uri) {
  try { await vscode.workspace.fs.stat(uri); return true; } catch { return false; }
}

/**
 * @typedef {{ uri: vscode.Uri, file: string, parsed: ReturnType<typeof parseSprite> }} SpriteFile
 */

export class Project {
  /**
   * @param {vscode.WorkspaceFolder} folder
   * @param {{ log: vscode.OutputChannel, diagnostics: vscode.DiagnosticCollection }} ctx
   */
  constructor(folder, ctx) {
    this.folder = folder;
    this.log = ctx.log;
    this.diagnostics = ctx.diagnostics;
    /** @type {Awaited<ReturnType<typeof readConfig>>} */
    this.cfg = { global: {}, sections: {}, exists: false };
    /** @type {Map<string, SpriteFile>} */
    this.sprites = new Map();
    /** @type {any[]} */
    this.fonts = [];
    this.chgfxDir = /** @type {string | null} */ (null);
    this.palette = CHGAME_PALETTE;
    this.paletteError = /** @type {string | null} */ (null);
    /** @type {any} */
    this.snapshot = null;
    this.emitter = new vscode.EventEmitter();
    /** Fires when anything the editors show changed. */
    this.onDidChange = this.emitter.event;
    /** @type {Set<string>} warnings shown since chgame.ini was last read */
    this.warned = new Set();
    this.ready = this.load();
    this.regenTimer = /** @type {NodeJS.Timeout | undefined} */ (undefined);
    this.updateTimer = /** @type {NodeJS.Timeout | undefined} */ (undefined);
  }

  dispose() {
    clearTimeout(this.regenTimer);
    clearTimeout(this.updateTimer);
    for (const s of this.sprites.values()) this.diagnostics.delete(s.uri);
    this.emitter.dispose();
  }

  // ---------------------------------------------------------------- paths
  /** @param {vscode.Uri} uri  -> path relative to the folder, with "/" */
  rel(uri) {
    const r = path.relative(this.folder.uri.fsPath, uri.fsPath).split(path.sep).join("/");
    return r.startsWith("..") ? uri.fsPath.split(path.sep).join("/") : r;
  }

  /** @param {string} rel */
  uri(rel) {
    return path.isAbsolute(rel) ? vscode.Uri.file(rel) : vscode.Uri.joinPath(this.folder.uri, ...cleanRel(rel).split("/").filter(Boolean));
  }

  spritesCfg() {
    const s = section(this.cfg, "sprites");
    return {
      dir: cleanRel(s.dir ?? "sprites"),
      output: cleanRel(s.output) || null,
      layout: LAYOUTS.includes((s.layout || "").toLowerCase()) ? s.layout.toLowerCase() : "groups",
      header: (s.header || "sprites.h").trim(),
    };
  }

  scenesCfg() {
    const s = section(this.cfg, "scenes");
    return { dir: cleanRel(s.dir ?? "scenes"), output: cleanRel(s.output) || null, exportOnSave: bool(s.export_on_save, true) };
  }

  // ---------------------------------------------------------------- loading
  async load() {
    this.cfg = await readConfig(vscode, this.folder.uri);
    await this.loadPalette();
    await Promise.all([this.loadSprites(), this.loadFonts()]);
    this.update();
  }

  /** chgame.ini changed: everything again. */
  async reload() {
    this.warned.clear();
    this.ready = this.load();
    await this.ready;
  }

  async loadPalette() {
    const p = (this.cfg.global.palette || "").trim();
    // no palette= (nor chgame.palette): CHGame's house palette, as pal::init() with none
    this.palette = CHGAME_PALETTE;
    this.paletteError = null;
    if (!p) return;
    try {
      this.palette = parsePalette(await textOf(this.uri(p), { disk: true }), p);
      this.paletteError = null;
    } catch (e) {
      this.paletteError = e instanceof vscode.FileSystemError
        ? `The palette ${p} (chgame.ini) is not there. Sprites are shown in CHGame's house palette; no headers are written until it is fixed.`
        : `${e.message || e}. Sprites are shown in CHGame's house palette; no headers are written until it is fixed.`;
    }
  }

  async loadSprites() {
    const found = await vscode.workspace.findFiles(new vscode.RelativePattern(this.folder, `**/*${SPRITE_EXT}`), EXCLUDE);
    for (const s of this.sprites.values()) this.diagnostics.delete(s.uri);
    this.sprites.clear();
    await Promise.all(found.map((uri) => this.readSprite(uri)));
  }

  /** @param {vscode.Uri} uri */
  async readSprite(uri) {
    const file = this.rel(uri);
    try {
      this.sprites.set(uri.toString(), { uri, file, parsed: parseSprite(await textOf(uri), file) });
    } catch {
      this.sprites.delete(uri.toString());
    }
  }

  /** A .chgspr was created, changed, saved or edited. @param {vscode.Uri} uri */
  async spriteChanged(uri) {
    await this.readSprite(uri);
    this.scheduleUpdate();
  }

  /** @param {vscode.Uri} uri */
  spriteDeleted(uri) {
    this.diagnostics.delete(uri);
    this.sprites.delete(uri.toString());
    this.scheduleUpdate();
  }

  async loadFonts() {
    const { dir, tried } = findChgfx({ root: this.folder.uri.fsPath, chgfxPath: (this.cfg.global.chgfx_path || "").trim() || undefined });
    this.chgfxDir = dir;
    this.chgfxTried = tried;
    const fonts = dir ? libraryFonts(dir) : [];
    const known = new Set(fonts.map((f) => f.name));
    const skip = [this.spritesCfg().output, this.scenesCfg().output].filter(Boolean).map((d) => d + "/");
    const headers = await vscode.workspace.findFiles(new vscode.RelativePattern(this.folder, "**/*.h"), EXCLUDE, 2000);
    headers.sort((a, b) => (a.fsPath < b.fsPath ? -1 : 1));
    for (const uri of headers) {
      const rel = this.rel(uri);
      if (skip.some((d) => rel.startsWith(d))) continue;
      if (dir && uri.fsPath.startsWith(dir + path.sep)) continue;
      let text;
      try { text = await textOf(uri, { disk: true }); } catch { continue; }
      if (!text.includes("GFXfont") || !text.includes("GFXglyph")) continue;
      const f = parseGfxFont(text);
      if (!f || known.has(f.name)) continue;
      known.add(f.name);
      fonts.push({ ...f, label: `${f.name} (project)`, include: null, projectPath: rel });
    }
    this.fonts = fonts;
  }

  /** A .h file changed: the fonts again if it holds one (or held one). @param {vscode.Uri} uri */
  async headerChanged(uri) {
    const rel = this.rel(uri);
    const wasFont = this.fonts.some((f) => f.projectPath === rel);
    let isFont = false;
    try { isFont = (await textOf(uri, { disk: true })).includes("GFXfont"); } catch { /* deleted */ }
    if (!wasFont && !isFont) return;
    await this.loadFonts();
    this.update();
  }

  // ---------------------------------------------------------------- what the editors see
  scheduleUpdate() {
    clearTimeout(this.updateTimer);
    this.updateTimer = setTimeout(() => this.update(), 150);
  }

  /** Recomputes the snapshot and the diagnostics, tells the editors. */
  update() {
    const sc = this.spritesCfg();
    const ok = [...this.sprites.values()].filter((s) => s.parsed.sprite).map((s) => ({ ...s.parsed.sprite, file: s.file, uri: s.uri }));
    const { headerOf, errors } = buildHeaders({ sprites: ok, palette: this.palette, palettePath: "", layout: sc.layout, header: sc.header, dir: sc.dir });

    /** @type {Map<string, vscode.Diagnostic[]>} */
    const diags = new Map();
    const add = (/** @type {SpriteFile} */ s, /** @type {string} */ msg, sev = vscode.DiagnosticSeverity.Error) => {
      const d = new vscode.Diagnostic(new vscode.Range(0, 0, 0, 1), msg, sev);
      d.source = "CHGame";
      const k = s.uri.toString();
      if (!diags.has(k)) diags.set(k, []);
      /** @type {vscode.Diagnostic[]} */ (diags.get(k)).push(d);
    };
    const byFile = new Map([...this.sprites.values()].map((s) => [s.file, s]));
    for (const s of this.sprites.values()) {
      if (s.parsed.error) add(s, s.parsed.error);
      if (s.parsed.warning) add(s, s.parsed.warning, vscode.DiagnosticSeverity.Warning);
    }
    for (const e of errors) {
      const s = byFile.get(e.file);
      if (s) add(s, e.message);
    }
    for (const s of this.sprites.values()) this.diagnostics.set(s.uri, diags.get(s.uri.toString()) || []);

    const errorsShown = [];
    if (this.paletteError) errorsShown.push(this.paletteError);
    if (!this.chgfxDir) errorsShown.push("CHGfx library not found (Arduino15, PlatformIO, lib/): only the fonts of the project are listed. Set chgfx_path in chgame.ini.");
    const bad = [...this.sprites.values()].filter((s) => s.parsed.error).length + new Set(errors.map((e) => e.file)).size;
    if (bad) errorsShown.push(`${bad} sprite file${bad === 1 ? " has" : "s have"} problems: see the Problems panel.`);

    const sprites = ok
      .filter((s) => headerOf.has(s.file))
      .sort((a, b) => (a.file < b.file ? -1 : 1))
      .map((s) => ({
        name: s.cname, file: s.file, header: headerOf.get(s.file), group: s.group,
        w: s.w, h: s.h, kind: s.kind, frames: displayFrames(s),
      }));
    this.snapshot = {
      screen: SCREEN,
      palette: toHex(this.palette),
      transparent: 15,
      sprites,
      fonts: this.fonts,
      errors: errorsShown,
    };
    this.emitter.fire(undefined);
  }

  /** The project as a scene editor (and its export) sees it. @param {vscode.Uri} sceneUri */
  forScene(sceneUri) {
    const file = this.rel(sceneUri);
    const out = exportPath(file, this.scenesCfg().output);
    const project = projectForExport(this.snapshot, { exportDir: out.dir, spritesOut: this.spritesCfg().output });
    return { project, exportFile: out.file, file, name: sceneStem(file) };
  }

  // ---------------------------------------------------------------- headers
  /** Sprite headers, a moment after the last change. */
  /** A sprite changed: its headers again, soon. Says so once when they cannot be written. */
  scheduleRegenerate() {
    clearTimeout(this.regenTimer);
    this.regenTimer = setTimeout(async () => {
      try {
        const r = await this.regenerate();
        if (r.skipped) this.warnNoOutput();
        else if (r.error) this.warnOnce("error", `CHGame: sprite headers not written: ${r.error}`);
      } catch (e) {
        this.log.appendLine(`sprite headers: ${e.message || e}`);
      }
    }, 400);
  }

  /** @param {string} key  @param {string} message */
  warnOnce(key, message) {
    if (this.warned.has(key)) return;
    this.warned.add(key);
    vscode.window.showWarningMessage(message, "Show Output").then((pick) => { if (pick) this.log.show(); });
  }

  /** No [sprites] output: no headers. Offers to choose the folder (once until chgame.ini changes). */
  async warnNoOutput() {
    if (this.warned.has("output")) return;
    this.warned.add("output");
    const CHOOSE = "Choose Folder…", OPEN = `Open ${CONFIG_FILE}`;
    const pick = await vscode.window.showWarningMessage(
      `CHGame: sprite headers are not written: ${this.folder.name} has no [sprites] output (the folder for the C headers).`,
      CHOOSE, OPEN
    );
    if (pick === OPEN) {
      const uri = vscode.Uri.joinPath(this.folder.uri, CONFIG_FILE);
      if (await exists(uri)) await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri));
      else await vscode.commands.executeCommand("chgame-designer.generateConfig");
      return;
    }
    if (pick !== CHOOSE) return;
    const dirs = await vscode.window.showOpenDialog({
      canSelectFolders: true, canSelectFiles: false, canSelectMany: false, defaultUri: this.folder.uri,
      openLabel: "Write sprite headers here", title: "The folder for the sprite headers ([sprites] output)",
    });
    if (!dirs?.length) return;
    const rel = this.rel(dirs[0]);
    const where = await writeConfigValue(vscode, this.folder.uri, "sprites", "output", rel);
    this.log.appendLine(`${this.folder.name}: [sprites] output=${rel} (${where})`);
    await this.reload();
    const r = await this.regenerate();
    vscode.window.showInformationMessage(`CHGame: sprite headers go to ${rel} (${where}). ${r.error || (r.log.length ? r.log.join(", ") : "Up to date.")}`);
  }

  /**
   * Writes the sprite headers from the .chgspr files on disk.
   * @returns {Promise<{ log: string[], error?: string, skipped?: string }>}
   */
  async regenerate() {
    await this.ready;
    const sc = this.spritesCfg();
    if (!sc.output) return { log: [], skipped: "no [sprites] output in chgame.ini: no headers are written" };
    if (this.paletteError) {
      this.log.appendLine(`sprite headers not written: ${this.paletteError}`);
      return { log: [], error: this.paletteError };
    }
    const found = await vscode.workspace.findFiles(new vscode.RelativePattern(this.folder, `**/*${SPRITE_EXT}`), EXCLUDE);
    const sprites = [];
    for (const uri of found) {
      const file = this.rel(uri);
      try {
        const r = parseSprite(await textOf(uri, { disk: true }), file);
        if (r.sprite) sprites.push({ ...r.sprite, file });
        else this.log.appendLine(`${file}: ${r.error} (left out)`);
      } catch { /* vanished */ }
    }
    const { headers, errors } = buildHeaders({
      sprites, palette: this.palette, palettePath: cleanRel(this.cfg.global.palette),
      layout: sc.layout, header: sc.header, dir: sc.dir,
    });
    for (const e of errors) this.log.appendLine(`${e.file}: ${e.message} (left out)`);
    const out = this.uri(sc.output);
    await vscode.workspace.fs.createDirectory(out);
    const fsDir = {
      list: async () => (await vscode.workspace.fs.readDirectory(out)).filter(([, t]) => t === vscode.FileType.File).map(([n]) => n),
      read: async (/** @type {string} */ n) => { try { return await textOf(vscode.Uri.joinPath(out, n), { disk: true }); } catch { return null; } },
      write: (/** @type {string} */ n, /** @type {string} */ t) => vscode.workspace.fs.writeFile(vscode.Uri.joinPath(out, n), new TextEncoder().encode(t)),
      remove: (/** @type {string} */ n) => vscode.workspace.fs.delete(vscode.Uri.joinPath(out, n)),
    };
    const log = await writeHeaders(fsDir, headers);
    for (const l of log) this.log.appendLine(`${sc.output}: ${l}`);
    return { log };
  }

  // ---------------------------------------------------------------- scenes
  /**
   * Writes the header of a scene (text: the scene as saved, or its open document).
   * @param {vscode.Uri} uri
   * @returns {Promise<{ file: string, changed: boolean }>}
   */
  async exportScene(uri, text) {
    await this.ready;
    const { project, exportFile, file, name } = this.forScene(uri);
    const r = parseScene(text ?? (await textOf(uri)), name);
    if (r.error) throw new Error(`${file}: ${r.error}`);
    const code = sceneHeader(project, { ...r.scene, file });
    const target = this.uri(exportFile);
    let old = null;
    try { old = await textOf(target, { disk: true }); } catch { /* new */ }
    if (old === code) return { file: exportFile, changed: false };
    await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(target, ".."));
    await vscode.workspace.fs.writeFile(target, new TextEncoder().encode(code));
    this.log.appendLine(`wrote ${exportFile}`);
    return { file: exportFile, changed: true };
  }

  /** All .chgscr files of the folder. */
  async sceneFiles() {
    return vscode.workspace.findFiles(new vscode.RelativePattern(this.folder, "**/*.chgscr"), EXCLUDE);
  }
}
