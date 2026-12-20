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
  var updateBar = document.getElementById("update");
  var updateText = document.getElementById("update-text");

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
        updateHiddenPause();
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
      updateBar.hidden = true;
      start(m.name, bytes, m.label);
    } else if (m.type === "update") {
      // a new build: the game goes on until the player reloads
      updateText.textContent = "New build of " + m.label + " · " + new Date().toLocaleTimeString();
      updateBar.hidden = false;
    } else if (m.type === "settings") {
      pauseWhenHidden = m.pauseWhenHidden !== false;
      saveState({ pauseWhenHidden: pauseWhenHidden });
      updateHiddenPause();
      setSwapAB(!!m.swapAB);
    } else if (m.type === "visibility") {
      panelVisible = m.visible !== false;
      updateHiddenPause();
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
  document.getElementById("btn-update").addEventListener("click", function () {
    updateBar.hidden = true;
    vscode.postMessage({ type: "reload" });
  });
  document.getElementById("btn-update-dismiss").addEventListener("click", function () {
    updateBar.hidden = true;
    canvas.focus();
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

  // ---- the action bar: the emulator's own keys, as buttons ----

  // code -> [key, keyCode]. SDL takes the scancode from code; keyCode for
  // anything that still reads it (KeyboardEvent's init ignores keyCode).
  var KEYS = {
    F2: ["F2", 113], F4: ["F4", 115], F6: ["F6", 117], F7: ["F7", 118], F9: ["F9", 120],
    KeyP: ["p", 80], KeyR: ["r", 82], Tab: ["Tab", 9], Minus: ["-", 189], Equal: ["=", 187],
  };

  function sendKey(type, code) {
    var k = KEYS[code];
    var ev = new KeyboardEvent(type, { key: k[0], code: code, bubbles: true, cancelable: true });
    Object.defineProperty(ev, "keyCode", { get: function () { return k[1]; } });
    Object.defineProperty(ev, "which", { get: function () { return k[1]; } });
    canvas.dispatchEvent(ev);
  }

  Array.prototype.forEach.call(document.querySelectorAll("#actions button[data-code]"), function (b) {
    var code = b.getAttribute("data-code");
    if (b.hasAttribute("data-hold")) {
      // fast forward runs while Tab is down: hold the button
      var held = false;
      var release = function () {
        if (!held) return;
        held = false;
        b.classList.remove("held");
        sendKey("keyup", code);
        canvas.focus();
      };
      b.addEventListener("pointerdown", function (e) {
        if (e.button !== 0) return;
        canvas.focus();
        held = true;
        b.classList.add("held");
        b.setPointerCapture(e.pointerId);
        sendKey("keydown", code);
      });
      b.addEventListener("pointerup", release);
      b.addEventListener("pointercancel", release);
      b.addEventListener("lostpointercapture", release);
      window.addEventListener("blur", release);
    } else {
      b.addEventListener("click", function () {
        // the keyboard goes back to the screen, and the game runs again
        canvas.focus();
        sendKey("keydown", code);
        setTimeout(function () { sendKey("keyup", code); }, 60);
      });
    }
  });

  // ---- pause while the emulator is not visible ----
  // Visible, the game pauses only when asked (P / Pause). Behind another tab
  // it stops, sound and all, and goes on when the emulator shows again.

  var pauseWhenHidden = state.pauseWhenHidden !== false;
  var panelVisible = true; // from the extension: VS Code does not tell the page
  var hiddenPaused = false;

  function setHiddenPause(on) {
    if (on === hiddenPaused) return;
    hiddenPaused = on;
    try {
      if (on) Module.pauseMainLoop(); else Module.resumeMainLoop();
    } catch (e) {
      console.warn("pause/resume:", e);
    }
    // the audio callback would go on playing what is queued: stop it too
    var ac = Module.SDL3 && Module.SDL3.audioContext;
    if (ac) {
      var p = on ? ac.suspend() : ac.resume();
      if (p && p.catch) p.catch(function () { /* not allowed yet: a key or click resumes it */ });
    }
  }

  function updateHiddenPause() {
    if (!ready) return; // no main loop before that
    setHiddenPause(pauseWhenHidden && (!panelVisible || document.hidden));
  }

  document.addEventListener("visibilitychange", updateHiddenPause);

  // ---- swap_ab: A and B change places on the keyboard ----
  // The emulator reads fixed keys (A: X / Space / K, B: Z / J). With swap_ab a
  // key of one is handed to it as a key of the other, before it sees the event.

  var SWAP = {
    KeyX: ["KeyZ", "z", 90], Space: ["KeyZ", "z", 90], KeyK: ["KeyJ", "j", 74],
    KeyZ: ["KeyX", "x", 88], KeyJ: ["KeyK", "k", 75],
  };
  var swapAB = !!state.swapAB;
  var keysA = document.getElementById("keys-a");
  var keysB = document.getElementById("keys-b");
  var keysAHtml = keysA.innerHTML;
  var keysBHtml = keysB.innerHTML;

  function setSwapAB(on) {
    swapAB = on;
    saveState({ swapAB: on });
    keysA.innerHTML = on ? keysBHtml : keysAHtml;
    keysB.innerHTML = on ? keysAHtml : keysBHtml;
  }
  setSwapAB(swapAB);

  function swapKey(e) {
    // registered before the emulator's own listeners (this script runs first),
    // so it sees the key first; its own events (isTrusted false) go through
    if (!swapAB || !e.isTrusted || !SWAP[e.code]) return;
    var to = SWAP[e.code];
    e.stopImmediatePropagation();
    e.preventDefault(); // Space would scroll, as it does for the emulator
    var ev = new KeyboardEvent(e.type, {
      key: to[1], code: to[0], repeat: e.repeat, bubbles: true, cancelable: true,
      shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, altKey: e.altKey, metaKey: e.metaKey,
    });
    Object.defineProperty(ev, "keyCode", { get: function () { return to[2]; } });
    Object.defineProperty(ev, "which", { get: function () { return to[2]; } });
    e.target.dispatchEvent(ev);
  }
  window.addEventListener("keydown", swapKey, true);
  window.addEventListener("keyup", swapKey, true);

  // ---- keyboard focus ----

  canvas.addEventListener("mousedown", function () { canvas.focus(); });
  canvas.addEventListener("contextmenu", function (e) { e.preventDefault(); });
  // Tab is fast-forward in the emulator: keep it from moving the focus away
  window.addEventListener("keydown", function (e) {
    if (e.key === "Tab" && document.activeElement === canvas) e.preventDefault();
  }, true);
})();
