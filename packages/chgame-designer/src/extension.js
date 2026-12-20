// @ts-check
// extension.js - CHGame UI Designer: the scene and sprite editors, sprite headers,
// scene headers, and the commands around them.
import * as vscode from "vscode";
import path from "node:path";
import { CONFIG_FILE, configTemplate, watchConfig } from "@chgame/config";
import { Project, EXCLUDE, textOf, exists } from "./project.js";
import { registerSceneEditor, SCENE_VIEW } from "./editors/sceneEditor.js";
import { registerSpriteEditor, SPRITE_VIEW, renameSprite } from "./editors/spriteEditor.js";
import { blankSprite, serializeSprite, spriteCName, SPRITE_EXT, cName } from "./sprites/format.js";
import { pngToSprite } from "./sprites/png-import.js";
import { defaultScene, serializeScene, parseScene, renameSpriteInScene, SCENE_EXT } from "./scenes/format.js";
import { replaceDocument } from "./editors/session.js";

const NAME_RE = /^[A-Za-z][A-Za-z0-9_-]{0,47}$/;

/** Projects by workspace folder. */
class Projects {
  /** @param {{ log: vscode.OutputChannel, diagnostics: vscode.DiagnosticCollection }} ctx */
  constructor(ctx) {
    this.ctx = ctx;
    /** @type {Map<string, { project: Project, watch: vscode.Disposable }>} */
    this.map = new Map();
    /** @type {((p: Project) => void)[]} */
    this.onAdd = [];
    for (const f of vscode.workspace.workspaceFolders || []) this.add(f);
  }

  /** @param {vscode.WorkspaceFolder} folder */
  add(folder) {
    const project = new Project(folder, this.ctx);
    const watch = watchConfig(vscode, folder, async () => {
      await project.reload();
      this.ctx.log.appendLine(`${folder.name}: ${CONFIG_FILE} read again`);
    });
    this.map.set(folder.uri.toString(), { project, watch });
    this.onAdd.forEach((fn) => fn(project));
  }

  /** @param {vscode.WorkspaceFolder} folder */
  remove(folder) {
    const e = this.map.get(folder.uri.toString());
    if (!e) return;
    e.project.dispose();
    e.watch.dispose();
    this.map.delete(folder.uri.toString());
  }

  /** @param {vscode.Uri} uri */
  forUri(uri) {
    const f = vscode.workspace.getWorkspaceFolder(uri);
    return f ? this.map.get(f.uri.toString())?.project : undefined;
  }

  all() {
    return [...this.map.values()].map((e) => e.project);
  }

  dispose() {
    for (const e of this.map.values()) { e.project.dispose(); e.watch.dispose(); }
    this.map.clear();
  }
}

/** @param {vscode.ExtensionContext} context */
export function activate(context) {
  const log = vscode.window.createOutputChannel("CHGame Designer");
  const diagnostics = vscode.languages.createDiagnosticCollection("chgame-designer");
  const projects = new Projects({ log, diagnostics });
  /** @type {{ context: vscode.ExtensionContext, sessions: Set<any>, projects: Projects, activeScene: any, log: vscode.OutputChannel }} */
  const ext = { context, sessions: new Set(), projects, activeScene: undefined, log };
  context.subscriptions.push(log, diagnostics, { dispose: () => projects.dispose() });

  const sessionsOf = (/** @type {vscode.Uri} */ uri) => [...ext.sessions].filter((s) => s.document.uri.toString() === uri.toString());
  const isSprite = (/** @type {vscode.Uri} */ uri) => uri.path.toLowerCase().endsWith(SPRITE_EXT);
  const isScene = (/** @type {vscode.Uri} */ uri) => uri.path.toLowerCase().endsWith(SCENE_EXT);
  const scenesChanged = () => { for (const s of ext.sessions) if (s.kind === "scene") { s.sendSceneFiles(); s.refreshUnderlay(); } };

  context.subscriptions.push(
    registerSceneEditor(ext),
    registerSpriteEditor(ext),
    vscode.workspace.onDidChangeWorkspaceFolders((e) => {
      e.removed.forEach((f) => projects.remove(f));
      e.added.forEach((f) => projects.add(f));
    }),

    // Documents: the editors follow every change (undo, a text editor, git).
    vscode.workspace.onDidChangeTextDocument((e) => {
      if (!e.contentChanges.length) return;
      for (const s of sessionsOf(e.document.uri)) s.documentChanged();
      if (isSprite(e.document.uri)) projects.forUri(e.document.uri)?.spriteChanged(e.document.uri);
      if (isScene(e.document.uri)) for (const s of ext.sessions) if (s.kind === "scene" && s.document !== e.document) s.refreshUnderlay();
    }),
    vscode.workspace.onDidCloseTextDocument((d) => {
      // an unsaved edit is gone: show what is on disk again
      if (isSprite(d.uri) && d.isDirty) projects.forUri(d.uri)?.spriteChanged(d.uri);
    }),
    vscode.workspace.onDidSaveTextDocument(async (d) => {
      const p = projects.forUri(d.uri);
      if (!p) return;
      if (isSprite(d.uri)) p.scheduleRegenerate();
      if (isScene(d.uri) && p.scenesCfg().exportOnSave) {
        try {
          const r = await p.exportScene(d.uri, d.getText());
          if (r.changed) vscode.window.setStatusBarMessage(`$(check) CHGame: wrote ${r.file}`, 3000);
        } catch (e) {
          vscode.window.showErrorMessage(`CHGame: scene header not written: ${e.message || e}`);
        }
      }
      if (d.uri.fsPath === p.uri(p.cfg.global.palette || "-").fsPath) { await p.reload(); p.scheduleRegenerate(); }
    }),
    vscode.workspace.onDidRenameFiles((e) => onRenamed(projects, e.files, log)),
  );

  // Files on disk: created, deleted, changed outside VS Code (git checkout, another editor).
  const spriteWatcher = vscode.workspace.createFileSystemWatcher(`**/*${SPRITE_EXT}`);
  const onSprite = (/** @type {vscode.Uri} */ uri, deleted = false) => {
    const p = projects.forUri(uri);
    if (!p || /[\\/](node_modules|\.pio|build|\.git)[\\/]/.test(uri.fsPath)) return;
    if (deleted) p.spriteDeleted(uri);
    else p.spriteChanged(uri);
    p.scheduleRegenerate();
  };
  spriteWatcher.onDidCreate((u) => onSprite(u));
  spriteWatcher.onDidChange((u) => onSprite(u));
  spriteWatcher.onDidDelete((u) => onSprite(u, true));
  const sceneWatcher = vscode.workspace.createFileSystemWatcher(`**/*${SCENE_EXT}`);
  sceneWatcher.onDidCreate(scenesChanged);
  sceneWatcher.onDidDelete(scenesChanged);
  sceneWatcher.onDidChange(scenesChanged);
  const headerWatcher = vscode.workspace.createFileSystemWatcher("**/*.{h,hex}");
  /** @type {Map<string, NodeJS.Timeout>} */
  const headerTimers = new Map();
  const onHeader = (/** @type {vscode.Uri} */ uri) => {
    const p = projects.forUri(uri);
    if (!p || /[\\/](node_modules|\.pio|build|\.git)[\\/]/.test(uri.fsPath)) return;
    const k = uri.toString();
    clearTimeout(headerTimers.get(k));
    headerTimers.set(k, setTimeout(async () => {
      headerTimers.delete(k);
      if (uri.path.endsWith(".hex")) {
        if (uri.fsPath === p.uri(p.cfg.global.palette || "-").fsPath) { await p.reload(); p.scheduleRegenerate(); }
      } else await p.headerChanged(uri);
    }, 800));
  };
  headerWatcher.onDidCreate(onHeader);
  headerWatcher.onDidChange(onHeader);
  headerWatcher.onDidDelete(onHeader);
  context.subscriptions.push(spriteWatcher, sceneWatcher, headerWatcher);

  const reg = (/** @type {string} */ id, /** @type {(...a: any[]) => any} */ fn) =>
    context.subscriptions.push(vscode.commands.registerCommand(id, async (...a) => {
      try { return await fn(...a); } catch (e) { vscode.window.showErrorMessage(`CHGame: ${e.message || e}`); }
    }));

  reg("chgame-designer.newScene", (uri) => newScene(projects, uri));
  reg("chgame-designer.newSprite", (uri) => newSprite(projects, uri));
  reg("chgame-designer.importPng", (uri, uris) => importPng(projects, uris && uris.length ? uris : uri ? [uri] : undefined, log));
  reg("chgame-designer.regenerateSprites", async () => {
    const results = [];
    for (const p of projects.all()) {
      const r = await p.regenerate();
      results.push(r.error ? `${p.folder.name}: ${r.error}` : r.skipped ? `${p.folder.name}: ${r.skipped}` : `${p.folder.name}: ${r.log.length ? r.log.join(", ") : "headers are up to date"}`);
    }
    if (!results.length) throw new Error("open a folder first");
    vscode.window.showInformationMessage(`CHGame sprite headers: ${results.join("; ")}`);
    return results;
  });
  reg("chgame-designer.exportScene", async (/** @type {vscode.Uri | undefined} */ uri) => {
    uri = uri instanceof vscode.Uri ? uri : ext.activeScene?.document.uri ||
      (vscode.window.activeTextEditor && isScene(vscode.window.activeTextEditor.document.uri) ? vscode.window.activeTextEditor.document.uri : undefined);
    if (!uri) throw new Error("open a .chgscr scene first");
    const p = projects.forUri(uri);
    if (!p) throw new Error("the scene is not in a workspace folder");
    const r = await p.exportScene(uri);
    vscode.window.showInformationMessage(r.changed ? `CHGame: wrote ${r.file}` : `CHGame: ${r.file} is up to date`);
  });
  reg("chgame-designer.renameSprite", async (/** @type {vscode.Uri | undefined} */ uri) => {
    uri = uri instanceof vscode.Uri ? uri : [...ext.sessions].find((s) => s.kind === "sprite" && s.panel.active)?.document.uri;
    if (!uri) throw new Error("open a .chgspr sprite first");
    await renameSprite(uri);
  });
  reg("chgame-designer.openConfig", () => openConfig(projects));
  reg("chgame-designer.showLog", () => log.show());
  // for the integration test (integration/suite.cjs)
  return { sessions: ext.sessions };
}

export function deactivate() {}

// ---------------------------------------------------------------------------
// Renames
// ---------------------------------------------------------------------------

/**
 * A renamed .chgspr makes another C name: every scene that uses the old one follows.
 * A renamed .chgscr: scenes drawn over it keep pointing at it.
 * @param {Projects} projects
 * @param {readonly { oldUri: vscode.Uri, newUri: vscode.Uri }[]} files
 * @param {vscode.OutputChannel} log
 */
async function onRenamed(projects, files, log) {
  for (const { oldUri, newUri } of files) {
    const p = projects.forUri(newUri);
    if (!p) continue;
    const low = newUri.path.toLowerCase();
    if (low.endsWith(SPRITE_EXT) && oldUri.path.toLowerCase().endsWith(SPRITE_EXT)) {
      let data = {};
      try { data = JSON.parse(await textOf(newUri)); } catch { /* not valid: the file name decides */ }
      const from = spriteCName(data, oldUri.path), to = spriteCName(data, newUri.path);
      p.spriteDeleted(oldUri);
      await p.spriteChanged(newUri);
      p.scheduleRegenerate();
      if (from !== to) {
        const changed = await editScenes(p, (scene) => renameSpriteInScene(scene, from, to) > 0);
        if (changed.length) {
          log.appendLine(`${from} → ${to}: ${changed.join(", ")}`);
          vscode.window.setStatusBarMessage(`$(check) CHGame: ${from} → ${to} in ${changed.length} scene${changed.length === 1 ? "" : "s"}`, 5000);
        }
      }
    } else if (low.endsWith(SCENE_EXT)) {
      await editScenes(p, (scene, uri) => {
        const bg = scene.background?.scene;
        if (!bg) return false;
        const dir = path.dirname(uri.fsPath);
        if (path.resolve(dir, bg) !== oldUri.fsPath) return false;
        scene.background.scene = path.relative(dir, newUri.fsPath).split(path.sep).join("/");
        return true;
      });
    } else {
      // a folder: what is in it moved
      p.reload().then(() => p.scheduleRegenerate());
    }
  }
}

/**
 * Changes every scene of the project for which fn returns true, as a WorkspaceEdit
 * (undoable), and saves the ones that had no unsaved changes before.
 * @param {Project} p
 * @param {(scene: any, uri: vscode.Uri) => boolean} fn
 * @returns {Promise<string[]>} the scenes changed
 */
async function editScenes(p, fn) {
  const changed = [];
  for (const uri of await p.sceneFiles()) {
    let text;
    try { text = await textOf(uri); } catch { continue; }
    const r = parseScene(text, "");
    if (!r.scene || !fn(r.scene, uri)) continue;
    const doc = await vscode.workspace.openTextDocument(uri);
    const wasDirty = doc.isDirty;
    if (await replaceDocument(doc, serializeScene(r.scene))) {
      if (!wasDirty) await doc.save();
      changed.push(p.rel(uri));
    }
  }
  return changed;
}

// ---------------------------------------------------------------------------
// New files
// ---------------------------------------------------------------------------

/** @param {Projects} projects */
async function pickProject(projects) {
  const all = projects.all();
  if (!all.length) throw new Error("open a folder first");
  if (all.length === 1) return all[0];
  const active = vscode.window.activeTextEditor?.document.uri;
  const byActive = active && projects.forUri(active);
  if (byActive) return byActive;
  const pick = await vscode.window.showWorkspaceFolderPick();
  return pick ? projects.forUri(pick.uri) : undefined;
}

/**
 * The folder a new file goes into: the one clicked in the Explorer, else the default.
 * @param {Project} p
 * @param {vscode.Uri | undefined} uri
 * @param {string} fallback  relative to the workspace folder
 */
async function targetDir(p, uri, fallback) {
  if (uri instanceof vscode.Uri) {
    try {
      const st = await vscode.workspace.fs.stat(uri);
      return st.type & vscode.FileType.Directory ? uri : vscode.Uri.joinPath(uri, "..");
    } catch { /* fall back */ }
  }
  return fallback ? p.uri(fallback) : p.folder.uri;
}

/** @param {Projects} projects @param {vscode.Uri | undefined} uri */
async function newSprite(projects, uri) {
  const p = (uri instanceof vscode.Uri && projects.forUri(uri)) || (await pickProject(projects));
  if (!p) return;
  await p.ready;
  const dir = await targetDir(p, uri, p.spritesCfg().dir);
  const taken = new Set(p.snapshot.sprites.map((/** @type {any} */ s) => s.name));
  const name = await vscode.window.showInputBox({
    title: "New sprite",
    prompt: `In ${p.rel(dir) || "the workspace root"}/. The C name comes from the file name.`,
    value: "new_sprite",
    validateInput: async (v) => {
      v = v.trim();
      if (!NAME_RE.test(v)) return "A letter first, then letters, digits, _ or -";
      if (await exists(vscode.Uri.joinPath(dir, v + SPRITE_EXT))) return `${v}${SPRITE_EXT} exists`;
      if (taken.has(cName(v))) return `${cName(v)} exists: pick another name`;
      return undefined;
    },
  });
  if (!name) return;
  const file = vscode.Uri.joinPath(dir, name.trim() + SPRITE_EXT);
  await vscode.workspace.fs.createDirectory(dir);
  await vscode.workspace.fs.writeFile(file, new TextEncoder().encode(serializeSprite(blankSprite(16, 16))));
  await vscode.commands.executeCommand("vscode.openWith", file, SPRITE_VIEW);
}

/** @param {Projects} projects @param {vscode.Uri | undefined} uri */
async function newScene(projects, uri) {
  const p = (uri instanceof vscode.Uri && projects.forUri(uri)) || (await pickProject(projects));
  if (!p) return;
  await p.ready;
  const dir = await targetDir(p, uri, p.scenesCfg().dir);
  const name = await vscode.window.showInputBox({
    title: "New scene",
    prompt: `In ${p.rel(dir) || "the workspace root"}/. The function is named after the file: menu → drawMenu().`,
    value: "untitled",
    validateInput: async (v) => {
      v = v.trim();
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(v)) return "Letters, digits, _ and -";
      if (await exists(vscode.Uri.joinPath(dir, v + SCENE_EXT))) return `${v}${SCENE_EXT} exists`;
      return undefined;
    },
  });
  if (!name) return;
  const file = vscode.Uri.joinPath(dir, name.trim() + SCENE_EXT);
  const scene = defaultScene();
  if (p.snapshot.fonts.some((/** @type {any} */ f) => f.name === "CHGfx_Tiny3x5")) scene.defaultFont = "CHGfx_Tiny3x5";
  await vscode.workspace.fs.createDirectory(dir);
  await vscode.workspace.fs.writeFile(file, new TextEncoder().encode(serializeScene(scene)));
  await vscode.commands.executeCommand("vscode.openWith", file, SCENE_VIEW);
}

/** @param {Projects} projects */
async function openConfig(projects) {
  const p = await pickProject(projects);
  if (!p) return;
  const uri = vscode.Uri.joinPath(p.folder.uri, CONFIG_FILE);
  if (!(await exists(uri))) {
    const palette = await p.guessPalette();
    await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(configTemplate({ palette })));
    vscode.window.showInformationMessage(`Created ${CONFIG_FILE}`);
  }
  await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri));
}

// ---------------------------------------------------------------------------
// Import PNG
// ---------------------------------------------------------------------------

/**
 * PNGs (or folders of them) -> .chgspr next to each PNG. From then on the .chgspr is
 * the source; the PNGs can go.
 * @param {Projects} projects
 * @param {vscode.Uri[] | undefined} uris
 * @param {vscode.OutputChannel} log
 */
async function importPng(projects, uris, log) {
  if (!uris) {
    uris = await vscode.window.showOpenDialog({
      canSelectMany: true, canSelectFolders: true, openLabel: "Import as sprites",
      filters: { "PNG images": ["png"] }, defaultUri: vscode.workspace.workspaceFolders?.[0]?.uri,
    });
    if (!uris || !uris.length) return;
  }
  /** @type {vscode.Uri[]} */
  const pngs = [];
  for (const u of uris) {
    const st = await vscode.workspace.fs.stat(u);
    if (st.type & vscode.FileType.Directory) pngs.push(...(await vscode.workspace.findFiles(new vscode.RelativePattern(u, "**/*.png"), EXCLUDE)));
    else if (u.path.toLowerCase().endsWith(".png")) pngs.push(u);
  }
  if (!pngs.length) throw new Error("no .png files there");
  const p = projects.forUri(pngs[0]);
  if (!p) throw new Error("the images are not in a workspace folder");
  await p.ready;
  if (p.paletteError) throw new Error(p.paletteError);

  const results = [];
  for (const png of pngs.sort((a, b) => (a.fsPath < b.fsPath ? -1 : 1))) {
    const rel = p.rel(png);
    try {
      const data = await vscode.workspace.fs.readFile(png);
      results.push({ png, rel, data, ...pngToSprite(data, rel, p.palette) });
    } catch (e) {
      results.push({ png, rel, error: String(e.message || e) });
    }
  }
  const off = results.filter((r) => !r.error && !r.sprite);
  let nearest = false;
  if (off.length) {
    for (const r of off) for (const l of r.off || []) log.appendLine(l);
    const pick = await vscode.window.showWarningMessage(
      `${off.length} image${off.length === 1 ? " has" : "s have"} colours that are not in the palette.`,
      { modal: true, detail: `${off.slice(0, 5).map((r) => r.rel).join("\n")}${off.length > 5 ? "\n…" : ""}\n\nThe colours are listed in the CHGame Designer output.` },
      "Use the nearest colours", "Skip them",
    );
    if (!pick) return;
    nearest = pick === "Use the nearest colours";
    if (nearest) for (const r of off) Object.assign(r, pngToSprite(/** @type {Uint8Array} */ (r.data), r.rel, p.palette, { nearest: true }));
  }

  const todo = results.filter((r) => r.sprite);
  const targets = todo.map((r) => vscode.Uri.joinPath(r.png, "..", `${r.stem}${SPRITE_EXT}`));
  const existing = [];
  for (const t of targets) if (await exists(t)) existing.push(t);
  let overwrite = true;
  if (existing.length) {
    const pick = await vscode.window.showWarningMessage(
      `${existing.length} .chgspr file${existing.length === 1 ? " exists" : "s exist"} already.`,
      { modal: true, detail: existing.slice(0, 5).map((u) => p.rel(u)).join("\n") }, "Replace", "Keep them");
    if (!pick) return;
    overwrite = pick === "Replace";
  }
  const written = [];
  for (let i = 0; i < todo.length; i++) {
    if (!overwrite && existing.some((u) => u.toString() === targets[i].toString())) continue;
    await vscode.workspace.fs.writeFile(targets[i], new TextEncoder().encode(serializeSprite(todo[i].sprite)));
    written.push(todo[i]);
    log.appendLine(`${todo[i].rel} → ${p.rel(targets[i])}`);
  }
  const failed = results.filter((r) => r.error);
  for (const r of failed) log.appendLine(`${r.rel}: ${r.error}`);
  const msg = `CHGame: ${written.length} sprite${written.length === 1 ? "" : "s"} imported` +
    (failed.length ? `, ${failed.length} failed (see the output)` : "") + (off.length && !nearest ? `, ${off.length} skipped` : "") + ".";
  const actions = written.length ? ["Delete the imported PNGs"] : [];
  if (failed.length) actions.push("Show output");
  // not awaited: the notification stays until it is answered
  vscode.window.showInformationMessage(msg, ...actions).then(async (pick) => {
    if (pick === "Show output") log.show();
    if (pick === "Delete the imported PNGs") {
      const edit = new vscode.WorkspaceEdit();
      for (const r of written) edit.deleteFile(r.png, { ignoreIfNotExists: true });
      await vscode.workspace.applyEdit(edit);
    }
  });
  if (written.length === 1) await vscode.commands.executeCommand("vscode.openWith", vscode.Uri.joinPath(written[0].png, "..", `${written[0].stem}${SPRITE_EXT}`), SPRITE_VIEW);
  p.scheduleRegenerate();
  return { written: written.map((r) => p.rel(vscode.Uri.joinPath(r.png, "..", `${r.stem}${SPRITE_EXT}`))), failed: failed.map((r) => r.rel) };
}
