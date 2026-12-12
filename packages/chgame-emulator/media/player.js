// The page around the CHGame emulator (CHGame_Emulator.js / .wasm, built
// with Emscripten from joyrider3774/chgame_emulator) inside a VS Code webview.
// The extension sends the program's bytes; this page writes them into the
// emulator's virtual file system and calls chg_web_load, as the emulator's
// own web shell does.
/* global acquireVsCodeApi, FS, IDBFS */
(function () {
  "use strict";

  var vscode = acquireVsCodeApi();
  var state = vscode.getState() || {};

  var statusEl = document.getElementById("status");
  var boardSel = document.getElementById("board");
  var canvas = document.getElementById("canvas");
  var stage = document.getElementById("stage");
  var configBtn = document.getElementById("btn-config");

  var ready = false;
  var pending = null; // [name, bytes, label] waiting for the emulator to start
  var last = null; // the program now running, for the board menu

  function setStatus(t, isError) {
    statusEl.textContent = t;
    statusEl.classList.toggle("error", !!isError);
  }

  function saveState(patch) {
    for (var k in patch) state[k] = patch[k];
    vscode.setState(state);
  }

  if (state.board) boardSel.value = state.board;

  // ---- the emulator ----

  function start(name, bytes, label) {
    if (!ready) { pending = [name, bytes, label]; return; }
    last = [name, bytes, label];
    try {
      Module.ccall("chg_web_set_board", "number", ["string"], [boardSel.value]);
      try { FS.mkdir("/roms"); } catch (e) { /* exists */ }
      var p = "/roms/" + name.replace(/[\/\\?#]/g, "_");
      FS.writeFile(p, bytes);
      if (Module.ccall("chg_web_load", "number", ["string"], [p])) {
        setStatus("▶ " + (label || name) + "  ·  " + new Date().toLocaleTimeString());
      } else {
        setStatus("Could not load " + (label || name) + " (not a CHGame program for this board?)", true);
      }
    } catch (e) {
      setStatus("Error: " + e, true);
    }
    canvas.focus();
  }

  window.Module = {
    canvas: canvas,
    locateFile: function (p) {
      return p.endsWith(".wasm") ? window.CHGAME.wasmUrl : p;
    },
    setStatus: function () {},
    print: function (t) { console.log(t); },
    printErr: function (t) { console.warn(t); },
    onAbort: function (what) {
      setStatus("The emulator stopped: " + what, true);
      vscode.postMessage({ type: "error", text: "emulator aborted: " + what });
    },
    postRun: [function () {
      // saves live in IndexedDB (mounted by the emulator under /chgame);
      // read them in before the first game starts, as the web shell does
      var done = function () {
        ready = true;
        if (pending) { var p = pending; pending = null; start(p[0], p[1], p[2]); }
        vscode.postMessage({ type: "ready" });
      };
      try { FS.syncfs(true, function () { done(); }); } catch (e) { done(); }
    }],
  };

  // ---- messages from the extension ----

  // The program's bytes as they arrive: a Uint8Array normally, but take a
  // JSON-serialized Node Buffer ({type:"Buffer",data:[...]}), a plain array
  // or an ArrayBuffer too
  function toBytes(d) {
    if (!d) return new Uint8Array(0);
    if (d instanceof Uint8Array) return d;
    if (d instanceof ArrayBuffer || ArrayBuffer.isView(d)) return new Uint8Array(d.buffer || d, d.byteOffset || 0, d.byteLength);
    if (Array.isArray(d)) return new Uint8Array(d);
    if (Array.isArray(d.data)) return new Uint8Array(d.data);
    return new Uint8Array(0);
  }

  window.addEventListener("message", function (ev) {
    var m = ev.data;
    if (!m || typeof m !== "object") return;
    if (m.type === "load") {
      if (m.board) { boardSel.value = m.board; saveState({ board: m.board }); }
      saveState({ pinnedRom: m.pinnedRom });
      configBtn.hidden = !m.pinnedRom;
      var bytes = toBytes(m.data);
      if (!bytes.length) {
        setStatus("Got an empty file for " + (m.label || m.name), true);
        return;
      }
      start(m.name, bytes, m.label);
    } else if (m.type === "noRom") {
      saveState({ pinnedRom: m.pinnedRom });
      configBtn.hidden = !m.pinnedRom;
      setStatus(m.text, true);
    }
  });

  // ---- toolbar ----

  document.getElementById("btn-reload").addEventListener("click", function () {
    vscode.postMessage({ type: "reload" });
  });
  document.getElementById("btn-open").addEventListener("click", function () {
    vscode.postMessage({ type: "pickFile" });
  });
  configBtn.addEventListener("click", function () {
    vscode.postMessage({ type: "useConfigured" });
  });
  boardSel.addEventListener("change", function () {
    saveState({ board: boardSel.value });
    if (last) start(last[0], last[1], last[2]);
  });

  // F3 in the emulator clicks #file: a program from this computer, run once
  document.getElementById("file").addEventListener("change", function (e) {
    var f = e.target.files[0];
    if (!f) return;
    f.arrayBuffer().then(function (buf) { start(f.name, new Uint8Array(buf), f.name); });
    e.target.value = "";
  });

  // ---- drag and drop (from the OS; hold Shift when dragging from VS Code) ----

  stage.addEventListener("dragover", function (e) {
    e.preventDefault();
    stage.classList.add("dragging");
  });
  stage.addEventListener("dragleave", function () { stage.classList.remove("dragging"); });
  stage.addEventListener("drop", function (e) {
    e.preventDefault();
    stage.classList.remove("dragging");
    var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (!f) return;
    f.arrayBuffer().then(function (buf) { start(f.name, new Uint8Array(buf), f.name); });
  });

  // ---- keyboard focus ----

  canvas.addEventListener("mousedown", function () { canvas.focus(); });
  canvas.addEventListener("contextmenu", function (e) { e.preventDefault(); });
  // Tab is fast-forward in the emulator: keep it from moving the focus away
  window.addEventListener("keydown", function (e) {
    if (e.key === "Tab" && document.activeElement === canvas) e.preventDefault();
  }, true);
})();
