// @ts-check
"use strict";

const vscode = require("vscode");
const path = require("path");
const fs = require("fs");
const ini = require("@chgame/config");

const VIEW_TYPE = "chgameEmulator";
const { CONFIG_FILE } = ini;
const ROM_EXTENSIONS = ["bin", "hex", "elf", "chg", "chgame"];

// Where builds land when nothing is configured: Arduino IDE / arduino-cli
// "Export compiled binary" (build/<fqbn>/<sketch>.ino.bin) and PlatformIO.
const AUTODETECT_GLOB = "{**/*.ino.bin,**/.pio/build/*/firmware.bin}";

const EMULATOR_REPO = "https://github.com/joyrider3774/chgame_emulator";

/**
 * The bundled emulator's release tag, e.g. "v1.3", from media/emulator/VERSION
 * (written by scripts/update-emulator.sh and the Update emulator workflow).
 * @param {vscode.Uri} extensionUri
 */
function emulatorVersion(extensionUri) {
  try {
    const v = fs.readFileSync(path.join(extensionUri.fsPath, "media", "emulator", "VERSION"), "utf8").trim();
    return /^[\w.\-]+$/.test(v) ? v : undefined;
  } catch {
    return undefined;
  }
}

/** @type {EmulatorPanel | undefined} */
let current;

/** @param {vscode.ExtensionContext} context */
function activate(context) {
  context.subscriptions.push(
    vscode.commands.registerCommand("chgame-emulator.openEmulator", async () => {
      const panel = EmulatorPanel.show(context);
      await panel.useConfiguredRom();
    }),

    vscode.commands.registerCommand("chgame-emulator.openFile", async (/** @type {vscode.Uri | undefined} */ uri) => {
      if (!uri) {
        const picked = await vscode.window.showOpenDialog({
          canSelectMany: false,
          openLabel: "Run in CHGame Emulator",
          filters: { "CHGame programs": ROM_EXTENSIONS },
          defaultUri: vscode.workspace.workspaceFolders?.[0]?.uri,
        });
        if (!picked || !picked.length) return;
        uri = picked[0];
      }
      const panel = EmulatorPanel.show(context);
      await panel.usePinnedRom(uri);
    }),

    vscode.commands.registerCommand("chgame-emulator.reload", async () => {
      if (current) await current.reload();
      else vscode.window.showWarningMessage("The CHGame Emulator is not open.");
    }),

    vscode.commands.registerCommand("chgame-emulator.generateConfig", generateConfig),

    vscode.window.registerWebviewPanelSerializer(VIEW_TYPE, {
      async deserializeWebviewPanel(webviewPanel, state) {
        if (!webviewPanel.options.retainContextWhenHidden) {
          // a panel from before retainContextWhenHidden: its options cannot be
          // changed, and without it every tab switch restarts the game. Swap it
          // for a new one in the same place.
          const column = webviewPanel.viewColumn;
          webviewPanel.dispose();
          webviewPanel = createWebviewPanel(column);
        }
        const panel = new EmulatorPanel(webviewPanel, context);
        if (state && state.pinnedRom) {
          await panel.usePinnedRom(vscode.Uri.parse(state.pinnedRom));
        } else {
          await panel.useConfiguredRom();
        }
      },
    })
  );
}

function deactivate() {}

// ---------------------------------------------------------------------------
// chgame.ini
// ---------------------------------------------------------------------------

/**
 * [emulator] rom_path / auto_reload / pause_when_hidden, board from the global keys.
 * @returns {Promise<{ rom_path?: string, board?: string, autoReload: boolean, pauseWhenHidden: boolean, swapAB: boolean }>}
 */
async function readConfig() {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) return { autoReload: false, pauseWhenHidden: true, swapAB: false };
  const cfg = await ini.readConfig(vscode, folder.uri);
  const emu = ini.section(cfg, "emulator");
  if (cfg.global.rom_path && !emu.rom_path) warnOldConfig();
  return {
    rom_path: emu.rom_path || undefined,
    board: ini.boardOf(cfg),
    autoReload: ini.bool(emu.auto_reload, false),
    pauseWhenHidden: ini.bool(emu.pause_when_hidden, true),
    swapAB: ini.bool(emu.swap_ab, false),
  };
}

let warnedOldConfig = false;
/** chgame.ini from before the sections: rom_path is now in [emulator]. */
function warnOldConfig() {
  if (warnedOldConfig) return;
  warnedOldConfig = true;
  vscode.window.showWarningMessage(
    `${CONFIG_FILE}: rom_path has moved to the [emulator] section and is ignored at the top of the file.`,
    "Move It"
  ).then((pick) => { if (pick) generateConfig(); });
}

/** Newest build output in the workspace, or undefined. */
async function autodetectRom() {
  const found = await vscode.workspace.findFiles(AUTODETECT_GLOB, "**/node_modules/**", 200);
  let best, bestTime = -1;
  for (const uri of found) {
    if (/\.with_bootloader\.bin$/i.test(uri.path)) continue;
    try {
      const st = await vscode.workspace.fs.stat(uri);
      if (st.mtime > bestTime) { best = uri; bestTime = st.mtime; }
    } catch { /* vanished */ }
  }
  return best;
}

/** @param {string} p */
function resolveInWorkspace(p) {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (path.isAbsolute(p) || !folder) return vscode.Uri.file(p);
  return vscode.Uri.joinPath(folder.uri, p);
}

async function generateConfig() {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    vscode.window.showErrorMessage("Open a folder first.");
    return;
  }
  // every section, for every CHGame extension: the same as the UI Designer's command
  await ini.generateConfig(vscode, folder.uri);
}

// ---------------------------------------------------------------------------
// The emulator panel
// ---------------------------------------------------------------------------

/** @param {vscode.ViewColumn | undefined} viewColumn */
function createWebviewPanel(viewColumn) {
  return vscode.window.createWebviewPanel(
    VIEW_TYPE,
    "CHGame Emulator",
    { viewColumn: viewColumn ?? vscode.ViewColumn.Beside, preserveFocus: true },
    // keep the running game when the tab is hidden: without this VS Code
    // throws the page away and the emulator starts over on every tab switch
    { retainContextWhenHidden: true }
  );
}

class EmulatorPanel {
  /** @param {vscode.ExtensionContext} context */
  static show(context) {
    if (current) {
      current.panel.reveal(undefined, true);
      return current;
    }
    return new EmulatorPanel(createWebviewPanel(vscode.ViewColumn.Beside), context);
  }

  /**
   * @param {vscode.WebviewPanel} panel
   * @param {vscode.ExtensionContext} context
   */
  constructor(panel, context) {
    this.panel = panel;
    this.context = context;
    /** @type {vscode.Uri | undefined} */
    this.romUri = undefined;
    /** a file chosen by hand (context menu / dialog) wins over chgame.ini */
    this.pinned = false;
    this.webviewReady = false;
    /** a program is running in the webview (not "no program" / "waiting for ...") */
    this.running = false;
    /** @type {string | undefined} the board from chgame.ini at the last load */
    this.loadedBoard = undefined;
    /** @type {vscode.Disposable[]} */
    this.romWatchers = [];
    /** @type {vscode.Disposable[]} */
    this.disposables = [];
    /** @type {NodeJS.Timeout | undefined} */
    this.buildTimer = undefined;

    current = this;
    vscode.commands.executeCommand("setContext", "chgameEmulator.open", true);

    const mediaRoot = vscode.Uri.joinPath(context.extensionUri, "media");
    panel.iconPath = vscode.Uri.joinPath(mediaRoot, "icon.png");
    panel.webview.options = { enableScripts: true, localResourceRoots: [mediaRoot] };
    panel.webview.html = this.html();

    panel.webview.onDidReceiveMessage((m) => this.onMessage(m), undefined, this.disposables);
    panel.onDidDispose(() => this.dispose(), undefined, this.disposables);
    // another tab in front of the emulator: the page pauses the game
    panel.onDidChangeViewState(() => this.post({ type: "visibility", visible: panel.visible }), undefined, this.disposables);

    // chgame.ini changes: a new rom_path / board counts as a new build
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (folder) this.disposables.push(ini.watchConfig(vscode, folder, () => this.onConfigChanged()));
  }

  dispose() {
    if (current === this) {
      current = undefined;
      vscode.commands.executeCommand("setContext", "chgameEmulator.open", false);
    }
    clearTimeout(this.buildTimer);
    this.romWatchers.forEach((d) => d.dispose());
    this.disposables.forEach((d) => d.dispose());
  }

  /** Run whatever chgame.ini says, or the newest build. */
  async useConfiguredRom() {
    this.pinned = false;
    await this.resolveConfiguredRom(await readConfig());
    await this.reload();
  }

  /**
   * Watch the program chgame.ini names, or the newest build, without loading it.
   * @param {Awaited<ReturnType<typeof readConfig>>} cfg
   */
  async resolveConfiguredRom(cfg) {
    const uri = cfg.rom_path ? resolveInWorkspace(cfg.rom_path) : await autodetectRom();
    if (uri?.toString() !== this.romUri?.toString()) this.setRom(uri);
    this.watchAutodetect(!cfg.rom_path);
  }

  /** chgame.ini or a chgame.* setting changed. */
  async onConfigChanged() {
    const cfg = await readConfig();
    this.postSettings(cfg);
    const before = this.romUri?.toString();
    if (!this.pinned) await this.resolveConfiguredRom(cfg);
    if (this.romUri?.toString() !== before || (this.running && cfg.board !== this.loadedBoard)) this.scheduleNewBuild();
  }

  /** @param {Awaited<ReturnType<typeof readConfig>>} cfg */
  postSettings(cfg) {
    this.post({ type: "settings", pauseWhenHidden: cfg.pauseWhenHidden, swapAB: cfg.swapAB });
  }

  /** @param {vscode.Uri} uri */
  async usePinnedRom(uri) {
    this.pinned = true;
    this.setRom(uri);
    this.watchAutodetect(false);
    await this.reload();
  }

  /** @param {vscode.Uri | undefined} uri */
  setRom(uri) {
    this.romUri = uri;
    this.romWatchers.forEach((d) => d.dispose());
    this.romWatchers = [];
    if (!uri) return;
    const dir = vscode.Uri.file(path.dirname(uri.fsPath));
    const w = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(dir, path.basename(uri.fsPath)));
    w.onDidChange(() => this.scheduleNewBuild());
    w.onDidCreate(() => this.scheduleNewBuild());
    this.romWatchers.push(w);
  }

  /**
   * With no rom_path, a build of another sketch (or the first build ever)
   * should be picked up too.
   * @param {boolean} on
   */
  watchAutodetect(on) {
    if (on && this.autoWatcher) return;
    if (this.autoWatcher) { this.autoWatcher.dispose(); this.autoWatcher = undefined; }
    if (!on) return;
    const w = vscode.workspace.createFileSystemWatcher(AUTODETECT_GLOB);
    const pick = async () => {
      if (this.pinned) return;
      const newest = await autodetectRom();
      if (newest && newest.toString() !== this.romUri?.toString()) this.setRom(newest);
      this.scheduleNewBuild();
    };
    w.onDidChange(pick);
    w.onDidCreate(pick);
    this.autoWatcher = w;
    this.disposables.push(w);
  }

  /** Builds write the file in several steps: wait until it settles. */
  scheduleNewBuild() {
    clearTimeout(this.buildTimer);
    this.buildTimer = setTimeout(() => this.onNewBuild(), 400);
  }

  /**
   * A new build (or another program from chgame.ini): run it right away with
   * auto_reload, or when nothing runs yet; else tell the player and let the
   * game go on until Reload.
   */
  async onNewBuild() {
    if (!this.webviewReady) return;
    const cfg = await readConfig();
    if (cfg.autoReload || !this.running) await this.reload();
    else if (this.romUri) this.post({ type: "update", label: vscode.workspace.asRelativePath(this.romUri) });
  }

  async reload() {
    if (!this.webviewReady) return; // the webview asks once it has started
    const uri = this.romUri;
    const pinnedRom = this.pinned && uri ? uri.toString() : undefined;
    if (!uri) {
      this.running = false;
      this.post({
        type: "noRom",
        text: "No program found. Build your sketch (Arduino: Sketch → Export Compiled Binary), " +
          "run “CHGame: Generate CHGame Emulator Config” to set rom_path, or drop a file here.",
        pinnedRom,
      });
      return;
    }
    let data;
    try {
      data = await vscode.workspace.fs.readFile(uri);
    } catch (e) {
      this.running = false;
      this.post({
        type: "noRom",
        text: `Waiting for ${vscode.workspace.asRelativePath(uri)} (not built yet?)`,
        pinnedRom,
      });
      return;
    }
    const { board } = await readConfig();
    this.running = true;
    this.loadedBoard = board;
    this.post({
      type: "load",
      name: path.basename(uri.fsPath),
      label: vscode.workspace.asRelativePath(uri),
      // readFile gives a Node Buffer. VS Code's postMessage only transfers
      // typed arrays whose constructor.name is exactly "Uint8Array" etc.: a
      // Buffer goes through JSON as {type:"Buffer",data:[...]} and arrives
      // as an empty file. A plain Uint8Array copy is transferred as bytes.
      data: new Uint8Array(data),
      board,
      pinnedRom,
    });
    vscode.window.setStatusBarMessage(`$(play) CHGame: loaded ${path.basename(uri.fsPath)}`, 3000);
  }

  /** @param {any} msg */
  post(msg) {
    this.panel.webview.postMessage(msg);
  }

  /** @param {any} m */
  async onMessage(m) {
    switch (m && m.type) {
      case "ready":
        this.webviewReady = true;
        this.postSettings(await readConfig());
        this.post({ type: "visibility", visible: this.panel.visible });
        await this.reload();
        break;
      case "reload":
        await this.reload();
        break;
      case "useConfigured":
        await this.useConfiguredRom();
        break;
      case "pickFile":
        await vscode.commands.executeCommand("chgame-emulator.openFile");
        break;
      case "error":
        vscode.window.showErrorMessage(`CHGame Emulator: ${m.text}`);
        break;
    }
  }

  html() {
    const webview = this.panel.webview;
    const media = vscode.Uri.joinPath(this.context.extensionUri, "media");
    const asUri = (/** @type {string[]} */ ...p) => webview.asWebviewUri(vscode.Uri.joinPath(media, ...p)).toString();
    const version = emulatorVersion(this.context.extensionUri);
    const versionLabel = version ? ` ${version}` : "";
    const versionUrl = version ? `${EMULATOR_REPO}/releases/tag/${version}` : EMULATOR_REPO;
    const nonce = [...Array(32)].map(() => Math.random().toString(36)[2]).join("");
    const csp = [
      "default-src 'none'",
      `img-src ${webview.cspSource} data: blob:`,
      `media-src ${webview.cspSource} blob:`,
      `style-src ${webview.cspSource} 'unsafe-inline'`,
      `script-src 'nonce-${nonce}' 'wasm-unsafe-eval'`,
      `connect-src ${webview.cspSource}`,
      `worker-src blob:`,
    ].join("; ");

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${asUri("player.css")}">
<title>CHGame Emulator</title>
</head>
<body>
<div id="toolbar">
  <button id="btn-reload" title="Reload the program from disk (restarts the game)">⟳ Reload</button>
  <button id="btn-open" title="Run another .bin / .hex / .elf / .chg / .chgame">Open…</button>
  <button id="btn-config" title="Go back to the program from chgame.ini / the newest build" hidden>Use project build</button>
  <select id="board" title="The CHGame board to emulate for a .bin, .hex or .elf (a .chg says its own)">
    <option value="rev1">Rev1 / Rev 1.5</option>
    <option value="rev0">Rev0</option>
  </select>
  <span id="status">Starting the emulator${versionLabel}…</span>
</div>
<div id="actions" role="toolbar" aria-label="Emulator">
  <button data-code="F2" title="Reset the game (F2)">Reset</button>
  <button data-code="F4" title="Back to the bootloader (F4)">Bootloader</button>
  <button data-code="KeyP" title="Pause / resume (P)">⏸ Pause</button>
  <button data-code="Tab" data-hold title="Fast forward while held down (Tab)">⏩ Fast</button>
  <button data-code="KeyR" title="Rotate the screen (R)">Rotate</button>
  <button data-code="F6" title="Record a GIF; again: stop and save it (F6)">● GIF</button>
  <button data-code="F7" title="Sound through the piezo / the bare pin signal (F7)">Piezo</button>
  <button data-code="F9" title="Stats overlay (F9)">Stats</button>
  <button data-code="Minus" title="Volume down (-)">Vol −</button>
  <button data-code="Equal" title="Volume up (+)">Vol +</button>
</div>
<div id="update" role="status" hidden>
  <span id="update-text"></span>
  <button id="btn-update" title="Load the new build (restarts the game)">⟳ Reload</button>
  <button id="btn-update-dismiss" title="Keep playing; the notice comes back with the next build">✕</button>
</div>
<div id="stage">
  <canvas id="canvas" tabindex="0"></canvas>
  <div id="drop-hint">Drop a .bin / .hex / .elf / .chg / .chgame</div>
</div>
<input id="file" type="file" accept=".bin,.chg,.chgame,.hex,.elf" hidden>
<details id="controls">
  <summary>Controls <span class="version">· emulator${versionLabel}</span></summary>
  <div class="grid">
    <span><kbd>←</kbd><kbd>↑</kbd><kbd>↓</kbd><kbd>→</kbd> / <kbd>WASD</kbd></span><span>D-pad</span>
    <span id="keys-a"><kbd>X</kbd> / <kbd>Space</kbd></span><span>A</span>
    <span id="keys-b"><kbd>Z</kbd></span><span>B</span>
    <span><kbd>Enter</kbd></span><span>START</span>
    <span><kbd>Right Shift</kbd> / <kbd>Backspace</kbd></span><span>SELECT</span>
    <span><kbd>F2</kbd></span><span>Reset</span>
    <span><kbd>F4</kbd></span><span>Back to the bootloader</span>
    <span><kbd>P</kbd> / hold <kbd>Tab</kbd></span><span>Pause / fast forward</span>
    <span><kbd>R</kbd></span><span>Rotate the screen</span>
    <span><kbd>F6</kbd></span><span>Record a GIF (again: save)</span>
    <span><kbd>F7</kbd></span><span>Piezo / bare pin sound</span>
    <span><kbd>F9</kbd></span><span>Stats overlay</span>
    <span><kbd>+</kbd> / <kbd>-</kbd></span><span>Volume</span>
  </div>
  <p class="credits">Powered by <a href="${versionUrl}">joyrider3774/chgame_emulator${versionLabel}</a> (MIT).
  Click the screen first so it gets the keyboard.</p>
</details>
<script nonce="${nonce}">window.CHGAME = { wasmUrl: ${JSON.stringify(asUri("emulator", "CHGame_Emulator.wasm"))} };</script>
<script nonce="${nonce}" src="${asUri("player.js")}"></script>
<script nonce="${nonce}" src="${asUri("emulator", "CHGame_Emulator.js")}"></script>
</body>
</html>`;
  }
}

module.exports = { activate, deactivate };
