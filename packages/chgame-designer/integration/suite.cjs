// Runs inside the Extension Development Host (see run.mjs).
const vscode = require("vscode");
const fs = require("fs");
const path = require("path");

const steps = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 10000) {
  const end = Date.now() + ms;
  for (;;) {
    try { const v = await fn(); if (v) return v; } catch { /* not yet */ }
    if (Date.now() > end) return false;
    await sleep(150);
  }
}
async function step(name, fn) {
  try {
    const detail = await fn();
    steps.push({ name, ok: true, detail: typeof detail === "string" ? detail : undefined });
  } catch (e) {
    steps.push({ name, ok: false, detail: String((e && e.stack) || e) });
  }
}
const check = (cond, msg) => { if (!cond) throw new Error(msg); };
const normalize = (text) => {
  const lines = text.split("\n");
  return lines.slice(lines.indexOf("#pragma once"))
    .map((l) => l.replace(/^\/\/ (.+?)(?:\.r4|\.f\d+)?\.(?:png|chgspr), (\d+x\d+)/, "// $1, $2")).join("\n");
};

exports.run = async function run() {
  const root = vscode.workspace.workspaceFolders[0].uri;
  const ws = root.fsPath;
  const read = (rel) => fs.readFileSync(path.join(ws, rel), "utf8");
  const orig = process.env.CHG_ORIGINAL;
  try {
    await step("activates", async () => {
      const ext = vscode.extensions.getExtension("devchew.chgame-designer");
      check(ext, "extension not found");
      await ext.activate();
    });

    await step("Import PNG as Sprite (the sprites folder)", async () => {
      const dir = vscode.Uri.joinPath(root, "sprites");
      const r = await vscode.commands.executeCommand("chgame-designer.importPng", dir, [dir]);
      check(r && r.written.length >= 20 && !r.failed.length, JSON.stringify(r));
      check(fs.existsSync(path.join(ws, "sprites/ui/button_a.chgspr")), "no button_a.chgspr");
      return `${r.written.length} sprites`;
    });

    await step("sprite headers written, same as png2h.py's", async () => {
      const out = path.join(ws, "DiamondMine/src/sprites");
      const ok = await until(() => fs.readdirSync(out).every((n) => read(`DiamondMine/src/sprites/${n}`).includes("CHGame UI Designer (sprites)")), 15000);
      check(ok, "headers not rewritten: " + fs.readdirSync(out).map((n) => n + ": " + read(`DiamondMine/src/sprites/${n}`).split("\n")[0]).join(" | "));
      for (const n of fs.readdirSync(path.join(orig, "DiamondMine/src/sprites"))) {
        const want = normalize(fs.readFileSync(path.join(orig, "DiamondMine/src/sprites", n), "utf8"));
        check(normalize(read(`DiamondMine/src/sprites/${n}`)) === want, `${n} differs`);
      }
    });

    await step("scene opens in the scene editor; a saved edit exports its header", async () => {
      const uri = vscode.Uri.joinPath(root, "scenes/bottom_bar.chgscr");
      await vscode.commands.executeCommand("vscode.openWith", uri, "chgame.sceneEditor");
      await sleep(1500);
      const doc = await vscode.workspace.openTextDocument(uri);
      const scene = JSON.parse(doc.getText());
      scene.elements[0].x = 1;
      const edit = new vscode.WorkspaceEdit();
      edit.replace(uri, new vscode.Range(0, 0, doc.lineCount, 0), JSON.stringify(scene, null, 2) + "\n");
      check(await vscode.workspace.applyEdit(edit), "edit refused");
      check(await doc.save(), "save failed");
      const h = "DiamondMine/src/ui/scenes/bottom_bar.h";
      check(await until(() => fs.existsSync(path.join(ws, h))), "no " + h);
      const text = read(h);
      check(text.includes("inline void drawBar()") && text.includes('#include "../../sprites/ui.h"') && text.includes("gfx_fillRect(1, 112"), text.slice(0, 600));
    });

    await step("own languages (file icons), JSON colouring", async () => {
      const spr = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, "sprites/ui/button_b.chgspr"));
      const scr = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, "scenes/bottom_bar.chgscr"));
      check(spr.languageId === "chgame-sprite" && scr.languageId === "chgame-scene", `${spr.languageId}, ${scr.languageId}`);
    });

    await step("sprite opens in the sprite editor", async () => {
      await vscode.commands.executeCommand("vscode.openWith", vscode.Uri.joinPath(root, "sprites/ui/button_b.chgspr"), "chgame.spriteEditor");
      await sleep(1000);
    });

    const api = vscode.extensions.getExtension("devchew.chgame-designer").exports;
    const session = (file) => [...api.sessions].find((s) => s.document.uri.path.endsWith(file));

    await step("both webviews start without errors", async () => {
      const ok = await until(() => session("bottom_bar.chgscr")?.initialized && session("button_b.chgspr")?.initialized, 10000);
      const errs = [...api.sessions].flatMap((s) => s.errors);
      check(ok && !errs.length, `initialized: ${[...api.sessions].map((s) => s.kind + "=" + s.initialized).join(", ")}; errors: ${errs.join(" | ")}`);
    });

    await step("an edit from the sprite webview goes into the document", async () => {
      const s = session("button_b.chgspr");
      const before = s.document.getText();
      const data = JSON.parse(before);
      data.frames[0][0] = "0" + data.frames[0][0].slice(1);
      await s.receive({ type: "edit", data });
      check(s.document.isDirty && s.document.getText().includes(data.frames[0][0]), "document not changed");
      check(s.document.getText().split("\n").length > 10, "not pretty-printed");
      // undo / redo: VS Code's, checked by hand (executeCommand("undo") does nothing in
      // this unfocused test window, not even in a text editor)
      await s.document.save();
    });

    await step("an edit from the scene webview goes into the document, without the name", async () => {
      const s = session("bottom_bar.chgscr");
      const scene = JSON.parse(s.document.getText());
      scene.name = "bottom_bar";
      scene.elements.push({ id: "t1", type: "rect", x: 1, y: 1, w: 2, h: 2, color: 3, fill: true, radius: 0 });
      await s.receive({ type: "edit", scene });
      const text = s.document.getText();
      check(text.includes('"id": "t1"') && !/"name": "bottom_bar"/.test(text), text.slice(0, 300));
      await s.document.save();
      check(await until(() => read("DiamondMine/src/ui/scenes/bottom_bar.h").includes("gfx_fillRect(1, 1, 2, 2, 3")), "not exported");
    });

    await step("renaming a sprite renames it in the scenes and the headers", async () => {
      const from = vscode.Uri.joinPath(root, "sprites/ui/button_a.chgspr");
      const to = vscode.Uri.joinPath(root, "sprites/ui/btn_a.chgspr");
      const edit = new vscode.WorkspaceEdit();
      edit.renameFile(from, to);
      check(await vscode.workspace.applyEdit(edit), "rename refused");
      check(await until(() => read("scenes/bottom_bar.chgscr").includes("SPR_BTN_A")), "scene not updated");
      check(!read("scenes/bottom_bar.chgscr").includes("SPR_BUTTON_A"), "old name left in the scene");
      check(await until(() => read("DiamondMine/src/sprites/ui.h").includes("SPR_BTN_A_W")), "ui.h not regenerated");
      check(await until(() => read("DiamondMine/src/ui/scenes/bottom_bar.h").includes("SPR_BTN_A")), "scene header not exported again");
    });

    await step("a duplicate C name shows in Problems", async () => {
      fs.copyFileSync(path.join(ws, "sprites/ui/btn_a.chgspr"), path.join(ws, "sprites/map/btn_a.chgspr"));
      const uri = vscode.Uri.joinPath(root, "sprites/map/btn_a.chgspr");
      check(await until(() => vscode.languages.getDiagnostics(uri).some((d) => /also made by/.test(d.message))), "no diagnostic");
      fs.unlinkSync(path.join(ws, "sprites/map/btn_a.chgspr"));
      check(await until(() => !vscode.languages.getDiagnostics(vscode.Uri.joinPath(root, "sprites/ui/btn_a.chgspr")).length), "diagnostic stays");
    });

    await step("chgame.ini layout=single: one header, the old ones removed", async () => {
      const ini = read("chgame.ini").replace("layout=groups", "layout=single");
      fs.writeFileSync(path.join(ws, "chgame.ini"), ini);
      await sleep(1500);
      const r = await vscode.commands.executeCommand("chgame-designer.regenerateSprites");
      const names = fs.readdirSync(path.join(ws, "DiamondMine/src/sprites"));
      check(names.length === 1 && names[0] === "sprites.h", `${names.join(", ")} (${JSON.stringify(r)})`);
      check(read("DiamondMine/src/sprites/sprites.h").includes("SPR_CONVEYOR_U_W"), "sprites missing in sprites.h");
    });

    await step("layout=files: a header a sprite", async () => {
      fs.writeFileSync(path.join(ws, "chgame.ini"), read("chgame.ini").replace("layout=single", "layout=files"));
      await sleep(1500);
      await vscode.commands.executeCommand("chgame-designer.regenerateSprites");
      const names = fs.readdirSync(path.join(ws, "DiamondMine/src/sprites"));
      check(names.includes("btn_a.h") && names.includes("sprites.h") && names.length > 20, names.join(", "));
      check(read("DiamondMine/src/sprites/btn_a.h").includes('#include "sprites.h"'), "no include");
    });

    await step("no chgame.ini: the chgame.* settings stand in", async () => {
      const conf = vscode.workspace.getConfiguration("chgame");
      await conf.update("palette", "sprites/diamond-mine.hex", vscode.ConfigurationTarget.Workspace);
      await conf.update("sprites.output", "DiamondMine/src/sprites", vscode.ConfigurationTarget.Workspace);
      await conf.update("sprites.layout", "single", vscode.ConfigurationTarget.Workspace);
      fs.renameSync(path.join(ws, "chgame.ini"), path.join(ws, "chgame.ini.off"));
      await sleep(1500);
      await vscode.commands.executeCommand("chgame-designer.regenerateSprites");
      const names = fs.readdirSync(path.join(ws, "DiamondMine/src/sprites"));
      check(names.length === 1 && names[0] === "sprites.h", names.join(", "));
      check(read("DiamondMine/src/sprites/sprites.h").includes("sprites/diamond-mine.hex"), "palette from the setting");
    });

    await step("Generate chgame.ini: every section, values from the settings", async () => {
      await vscode.commands.executeCommand("chgame-designer.generateConfig");
      const ini = read("chgame.ini");
      for (const s of ["[emulator]", "[sprites]", "[scenes]", "palette=sprites/diamond-mine.hex", "output=DiamondMine/src/sprites", "layout=single"])
        check(ini.includes(s), `no ${s} in\n${ini}`);
    });
  } catch (e) {
    steps.push({ name: "suite", ok: false, detail: String(e && e.stack || e) });
  }
  fs.writeFileSync(process.env.CHG_RESULT, JSON.stringify({ steps }, null, 2));
};
