// @ts-check
// sceneEditor.js - the custom editor of .chgscr files.
import * as vscode from "vscode";
import path from "node:path";
import { Session } from "./session.js";
import { SPRITE_VIEW } from "./spriteEditor.js";
import { parseScene, serializeScene, stemOf } from "../scenes/format.js";
import { textOf } from "../project.js";
import { CHGAME_PALETTE, toHex } from "../sprites/palette.js";

const DEFAULT_PALETTE_HEX = toHex(CHGAME_PALETTE);

export const SCENE_VIEW = "chgame.sceneEditor";

class SceneSession extends Session {
  /**
   * @param {any} ext  { context, sessions, projects }
   * @param {vscode.TextDocument} document
   * @param {vscode.WebviewPanel} panel
   */
  constructor(ext, document, panel) {
    super(ext, document, panel, "scene");
    this.project = ext.projects.forUri(document.uri);
    this.underlayKey = "";
    if (this.project) this.disposables.push(this.project.onDidChange(() => this.sendProject()));
    panel.onDidChangeViewState(() => { if (panel.active) ext.activeScene = this; }, undefined, this.disposables);
    if (panel.active) ext.activeScene = this;
  }

  dispose() {
    if (this.ext.activeScene === this) this.ext.activeScene = undefined;
    super.dispose();
  }

  view() {
    if (this.project) return this.project.forScene(this.document.uri);
    const name = stemOf(this.document.uri.path);
    const project = {
      screen: { w: 128, h: 128 }, palette: DEFAULT_PALETTE_HEX, transparent: 15, sprites: [], fonts: [], spritesInclude: "",
      errors: ["This scene is not in a workspace folder: open its project folder to see its sprites, fonts and palette."],
    };
    return { project, exportFile: `${name}.h`, file: `${name}.chgscr`, name };
  }

  async init() {
    if (this.project) await this.project.ready;
    const v = this.view();
    const underlay = await this.underlay();
    this.underlayKey = JSON.stringify(underlay);
    this.post({
      type: "init", text: this.document.getText(), name: v.name, file: v.file, exportFile: v.exportFile,
      project: v.project, sceneFiles: await this.sceneFiles(), underlay, prefs: this.prefs(),
    });
  }

  sendProject() {
    const v = this.view();
    this.post({ type: "project", project: v.project, exportFile: v.exportFile });
    this.refreshUnderlay();
  }

  /** The other scenes, relative to this one's folder. */
  async sceneFiles() {
    if (!this.project) return [];
    const dir = path.dirname(this.document.uri.fsPath);
    return (await this.project.sceneFiles())
      .filter((u) => u.toString() !== this.document.uri.toString())
      .map((u) => path.relative(dir, u.fsPath).split(path.sep).join("/"))
      .sort();
  }

  async sendSceneFiles() {
    this.post({ type: "sceneFiles", list: await this.sceneFiles() });
  }

  /** The uri of background.scene, or null. */
  underlayUri() {
    const r = parseScene(this.document.getText(), "");
    const rel = r.scene?.background?.scene;
    if (!rel || typeof rel !== "string") return null;
    const uri = vscode.Uri.file(path.resolve(path.dirname(this.document.uri.fsPath), rel));
    return uri.toString() === this.document.uri.toString() ? null : uri;
  }

  async underlay() {
    const uri = this.underlayUri();
    if (!uri) return null;
    try {
      const name = stemOf(uri.path);
      const r = parseScene(await textOf(uri), name);
      return r.scene ? { name, scene: r.scene } : null;
    } catch {
      return null;
    }
  }

  /** Sends the scene below again if it is another one, or it changed. */
  async refreshUnderlay() {
    const u = await this.underlay();
    const key = JSON.stringify(u);
    if (key === this.underlayKey) return;
    this.underlayKey = key;
    this.post({ type: "underlay", underlay: u });
  }

  documentChanged() {
    super.documentChanged();
    this.refreshUnderlay();
  }

  /** @param {any} m @param {(r: any) => void} reply */
  async handle(m, reply) {
    switch (m.type) {
      case "edit":
        await this.apply(serializeScene(m.scene));
        return;
      case "export": {
        if (!this.project) { reply({ error: "the scene is not in a workspace folder" }); return; }
        const r = await this.project.exportScene(this.document.uri, this.document.getText());
        reply({ message: r.changed ? `Wrote ${r.file}.` : `${r.file} is up to date.` });
        return;
      }
      case "openSprite": {
        if (!this.project || typeof m.file !== "string") return;
        await vscode.commands.executeCommand("vscode.openWith", this.project.uri(m.file), SPRITE_VIEW, vscode.ViewColumn.Beside);
        return;
      }
    }
  }
}

/** @param {any} ext */
export function registerSceneEditor(ext) {
  return vscode.window.registerCustomEditorProvider(SCENE_VIEW, {
    async resolveCustomTextEditor(document, panel) {
      new SceneSession(ext, document, panel);
    },
  }, { webviewOptions: { retainContextWhenHidden: true } });
}
