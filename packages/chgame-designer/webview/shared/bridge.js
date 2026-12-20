// bridge.js - messages between a webview and the extension host.
//   post(msg)                 fire and forget
//   request(type, payload)    a promise of the host's answer
//   on(type, fn)              messages from the host
//   ask(message, buttons)     a modal question in VS Code: the button picked, or undefined
//   notify(message, level)    a notification in VS Code (info | warning | error)
//   prefs / savePrefs()       view settings kept across editors and sessions
/* global acquireVsCodeApi */
const vscode = acquireVsCodeApi();

let seq = 0;
const waiting = new Map();
const handlers = new Map();

export function post(msg) {
  vscode.postMessage(msg);
}

export function request(type, payload = {}) {
  const id = ++seq;
  post({ ...payload, type, id });
  return new Promise((resolve) => waiting.set(id, resolve));
}

export function on(type, fn) {
  handlers.set(type, fn);
}

// errors of the page go to the extension's output
window.addEventListener("error", (e) => post({ type: "error", message: String(e.message), stack: e.error?.stack }));
window.addEventListener("unhandledrejection", (e) => post({ type: "error", message: String(e.reason?.message || e.reason), stack: e.reason?.stack }));

window.addEventListener("message", (e) => {
  const m = e.data;
  if (!m || typeof m !== "object") return;
  if (m.type === "response") {
    const fn = waiting.get(m.id);
    waiting.delete(m.id);
    if (fn) fn(m.result);
    return;
  }
  const fn = handlers.get(m.type);
  if (fn) fn(m);
});

export const ask = (message, buttons, { modal = true, detail } = {}) => request("ask", { message, buttons, modal, detail });
export const notify = (message, level = "info") => post({ type: "notify", message, level });

export const prefs = {};
export function setPrefs(p) {
  Object.assign(prefs, p || {});
}
export function savePrefs() {
  post({ type: "prefs", prefs });
}

/** Runs a VS Code command (only the ones the host allows). */
export const command = (name, ...args) => post({ type: "command", command: name, args });
