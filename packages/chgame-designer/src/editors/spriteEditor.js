// @ts-check
// spriteEditor.js - the custom editor of .chgspr files.
import * as vscode from "vscode";
import path from "node:path";
import { Session } from "./session.js";
import { serializeSprite, stemOf, SPRITE_EXT, cName } from "../sprites/format.js";

export const SPRITE_VIEW = "chgame.spriteEditor";

class SpriteSession extends Session {
  /**
   * @param {any} ext  { context, sessions, projects }
   * @param {vscode.TextDocument} document
   * @param {vscode.WebviewPanel} panel
   */
  constructor(ext, document, panel) {
    super(ext, document, panel, "sprite");
    this.project = ext.projects.forUri(document.uri);
    if (this.project) this.disposables.push(this.project.onDidChange(() => this.sendProject()));
  }

  projectData() {
    const p = this.project;
    return {
      palette: p ? p.snapshot.palette : [],
      spritesCfg: p ? p.spritesCfg() : { dir: "", output: null, layout: "groups", header: "sprites.h" },
    };
  }

  get file() {
    return this.project ? this.project.rel(this.document.uri) : this.document.uri.path.split("/").pop() || "";
  }

  async init() {
    if (this.project) await this.project.ready;
    this.post({ type: "init", text: this.document.getText(), file: this.file, project: this.projectData(), prefs: this.prefs() });
  }

  sendProject() {
    this.post({ type: "project", project: this.projectData(), file: this.file });
  }

  /** @param {any} m @param {(r: any) => void} reply */
  async handle(m, reply) {
    if (m.type === "edit") {
      await this.apply(serializeSprite(m.data));
    } else if (m.type === "rename") {
      await renameSprite(this.document.uri);
    }
  }
}

/** Asks for a new name and renames the file (scenes follow, see extension.js). @param {vscode.Uri} uri */
export async function renameSprite(uri) {
  const stem = stemOf(uri.path);
  const name = await vscode.window.showInputBox({
    title: "Rename sprite",
    prompt: "The new file name; the C name comes from it",
    value: stem,
    validateInput: (v) => (/^[A-Za-z][A-Za-z0-9_-]{0,47}$/.test(v.trim()) ? undefined : "A letter first, then letters, digits, _ or -"),
  });
  if (!name || name.trim() === stem) return;
  const target = vscode.Uri.file(path.join(path.dirname(uri.fsPath), name.trim() + SPRITE_EXT));
  const edit = new vscode.WorkspaceEdit();
  edit.renameFile(uri, target, { overwrite: false });
  if (!(await vscode.workspace.applyEdit(edit))) vscode.window.showErrorMessage(`Could not rename to ${name}${SPRITE_EXT} (does it exist?)`);
  else vscode.window.setStatusBarMessage(`$(check) ${cName(stem)} → ${cName(name.trim())}`, 4000);
}

/** @param {any} ext */
export function registerSpriteEditor(ext) {
  return vscode.window.registerCustomEditorProvider(SPRITE_VIEW, {
    async resolveCustomTextEditor(document, panel) {
      new SpriteSession(ext, document, panel);
    },
  }, { webviewOptions: { retainContextWhenHidden: true } });
}
