// @ts-check
// session.js - what both custom editors share: the webview page, the message bridge,
// putting the webview's changes into the document and the document's into the webview.
import * as vscode from "vscode";

const ALLOWED_COMMANDS = new Set(["undo", "redo", "chgame-designer.newSprite", "chgame-designer.regenerateSprites"]);

/**
 * @param {vscode.Webview} webview
 * @param {vscode.Uri} extensionUri
 * @param {string} name  "scene" or "sprite": dist/webview/<name>.js and .css
 * @param {string} title
 */
export function webviewHtml(webview, extensionUri, name, title) {
  const dist = vscode.Uri.joinPath(extensionUri, "dist", "webview");
  const asUri = (/** @type {string} */ f) => webview.asWebviewUri(vscode.Uri.joinPath(dist, f)).toString();
  const nonce = [...Array(32)].map(() => Math.random().toString(36)[2]).join("");
  const csp = [
    "default-src 'none'",
    `img-src ${webview.cspSource} data: blob:`,
    `style-src ${webview.cspSource} 'unsafe-inline'`,
    `script-src 'nonce-${nonce}'`,
    `font-src ${webview.cspSource}`,
  ].join("; ");
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${asUri(`${name}.css`)}">
<title>${title}</title>
</head>
<body>
<script nonce="${nonce}" src="${asUri(`${name}.js`)}"></script>
</body>
</html>`;
}

/** Replaces the whole document with text, as one edit (one undo step). */
export async function replaceDocument(document, text) {
  if (document.getText() === text) return true;
  const edit = new vscode.WorkspaceEdit();
  edit.replace(document.uri, new vscode.Range(0, 0, document.lineCount, 0), text);
  return vscode.workspace.applyEdit(edit);
}

export class Session {
  /**
   * @param {{ context: vscode.ExtensionContext, sessions: Set<Session>, log: vscode.OutputChannel }} ext
   * @param {vscode.TextDocument} document
   * @param {vscode.WebviewPanel} panel
   * @param {string} kind  "scene" | "sprite"
   */
  constructor(ext, document, panel, kind) {
    this.ext = ext;
    this.document = document;
    this.panel = panel;
    this.kind = kind;
    /** the text the webview sent last: its echo is not sent back */
    this.lastApplied = /** @type {string | null} */ (null);
    /** @type {vscode.Disposable[]} */
    this.disposables = [];
    /** edits from the webview go in one at a time, in order */
    this.queue = Promise.resolve();
    this.ready = false;
    this.initialized = false;
    /** @type {string[]} errors the page reported */
    this.errors = [];

    panel.webview.options = { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(ext.context.extensionUri, "dist")] };
    panel.webview.html = webviewHtml(panel.webview, ext.context.extensionUri, kind, document.uri.path.split("/").pop() || kind);
    panel.webview.onDidReceiveMessage((m) => this.receive(m), undefined, this.disposables);
    panel.onDidDispose(() => this.dispose(), undefined, this.disposables);
    ext.sessions.add(this);
  }

  dispose() {
    this.ext.sessions.delete(this);
    this.disposables.forEach((d) => d.dispose());
  }

  /** @param {any} msg */
  post(msg) {
    if (this.ready) this.panel.webview.postMessage(msg);
  }

  get prefsKey() {
    return `chgame-designer.prefs.${this.kind}`;
  }

  prefs() {
    return this.ext.context.globalState.get(this.prefsKey) || {};
  }

  /** The document changed (an edit from anywhere: this webview, undo, a text editor). */
  documentChanged() {
    const text = this.document.getText();
    const echo = text === this.lastApplied;
    // the echo of the webview's own edit comes once; a later redo to the same text is news
    this.lastApplied = null;
    if (!echo) this.post({ type: "doc", text });
  }

  /** @param {string} text */
  apply(text) {
    this.queue = this.queue.then(async () => {
      this.lastApplied = text;
      const ok = await replaceDocument(this.document, text);
      if (!ok) {
        this.lastApplied = null;
        this.post({ type: "doc", text: this.document.getText() });
      }
    }).catch((e) => vscode.window.showErrorMessage(`CHGame Designer: ${e.message || e}`));
    return this.queue;
  }

  /** @param {any} m */
  async receive(m) {
    if (!m || typeof m !== "object") return;
    const reply = (/** @type {any} */ result) => this.panel.webview.postMessage({ type: "response", id: m.id, result });
    try {
      switch (m.type) {
        case "ready":
          this.ready = true;
          await this.init();
          return;
        case "ask": {
          const pick = await vscode.window.showWarningMessage(String(m.message), { modal: m.modal !== false, detail: m.detail }, ...(m.buttons || []));
          reply(pick);
          return;
        }
        case "notify": {
          const show = m.level === "error" ? vscode.window.showErrorMessage : m.level === "warning" ? vscode.window.showWarningMessage : vscode.window.showInformationMessage;
          show(String(m.message));
          return;
        }
        case "initialized":
          this.initialized = true;
          return;
        case "error":
          this.errors.push(String(m.message));
          this.ext.log.appendLine(`${this.kind} editor (${this.document.uri.path.split("/").pop()}): ${m.message}${m.stack ? "\n" + m.stack : ""}`);
          return;
        case "prefs":
          await this.ext.context.globalState.update(this.prefsKey, m.prefs || {});
          return;
        case "command":
          if (ALLOWED_COMMANDS.has(m.command)) await vscode.commands.executeCommand(m.command, ...(m.args || []));
          return;
        case "copy":
          await vscode.env.clipboard.writeText(String(m.text ?? ""));
          return;
        case "readClipboard":
          reply(await vscode.env.clipboard.readText());
          return;
        default:
          await this.handle(m, reply);
      }
    } catch (e) {
      vscode.window.showErrorMessage(`CHGame Designer: ${e.message || e}`);
      if (m.id) reply({ error: String(e.message || e) });
    }
  }

  // overridden
  async init() {}
  /** @param {any} _m @param {(r: any) => void} _reply */
  async handle(_m, _reply) {}
}
