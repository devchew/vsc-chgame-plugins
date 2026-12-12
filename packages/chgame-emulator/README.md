# CHGame Emulator for VS Code

Run [CHGame](https://github.com/bateske/CH32SerialBoot) games (WCH CH32X035, RISC-V,
128x128 ST7735) right inside VS Code. The emulator panel reloads the game every time
your build output changes, so the loop is: edit → build → watch it restart.

The emulator itself is [joyrider3774/chgame_emulator](https://github.com/joyrider3774/chgame_emulator)
(MIT), compiled to WebAssembly; this extension only wraps it in a webview.
Inspired by [devchew/arducode](https://github.com/devchew/arducode).

## Usage

- **CHGame: Open CHGame Emulator** (command palette) opens the emulator beside the
  editor and runs the project's program (see *Which program runs* below).
- **Open in CHGame Emulator**: right-click a `.bin`, `.hex`, `.elf`, `.chg` or
  `.chgame` in the Explorer. That file is then watched and reloaded on change,
  until you click **Use project build** in the panel.
- **CHGame: Reload Game in CHGame Emulator**, or **⟳ Reload** in the panel.
- **CHGame: Generate CHGame Emulator Config** writes a `chgame.ini`.
- Drop a file from your file manager onto the screen (from VS Code's explorer,
  hold <kbd>Shift</kbd> while dropping) or press <kbd>F3</kbd> in the emulator
  to run a file once.

Click the screen first so it gets the keyboard.

| | |
|---|---|
| D-pad | Arrow keys or WASD |
| A / B | X or Space / Z |
| START / SELECT | Enter / Right Shift or Backspace |
| Reset / Back to bootloader | F2 / F4 |
| Pause / fast forward | P / hold Tab |
| Rotate screen | R |
| Record a GIF | F6 |
| Piezo / bare pin sound | F7 |
| Stats overlay | F9 |
| Volume | + / - |

## Which program runs

1. A file you opened with **Open in CHGame Emulator**.
2. Else `rom_path` from `chgame.ini` in the workspace root.
3. Else the newest `*.ino.bin` in the workspace (Arduino IDE / arduino-cli
   *Sketch → Export Compiled Binary* puts it in `build/<board>/`) or
   `.pio/build/*/firmware.bin` (PlatformIO). New builds are picked up automatically.

### chgame.ini

```ini
# relative to the workspace root, or absolute
rom_path=build/CHGame.ch32v.CHGame/MyGame.ino.bin

# rev1 (Rev1 / Rev 1.5, default) or rev0 – for .bin/.hex/.elf; a .chg names its own
board=rev1
```

The board can also be switched in the panel. A program built for one board shows
nothing on the other, as on the real hardware.

Saves (EEPROM emulation) and the emulated microSD card are kept in the webview's
IndexedDB.

## Development

No build step: the extension is plain JavaScript.

- Open this folder in VS Code and press <kbd>F5</kbd> (*Run Extension*).
- `npm install`, then package: `npm run package` → `code --install-extension chgame-emulator-<version>.vsix`
- Update the bundled emulator to the newest release:
  `sh scripts/update-emulator.sh` (or `sh scripts/update-emulator.sh v1.3`).
  The bundled version is in `media/emulator/VERSION`.
  The *Update emulator* workflow does this daily on its own: when there is a new
  release it opens a pull request with the new build and a changeset.

| File | |
|---|---|
| `extension.js` | commands, `chgame.ini`, file watching, the webview panel |
| `media/player.js` | the page in the webview: starts the emulator, loads programs into it |
| `media/player.css` | its look (VS Code theme colors) |
| `media/emulator/` | the emulator's Emscripten web build (from its GitHub release) |

## Releasing

Releases are made with [Changesets](https://github.com/changesets/changesets):

1. With a change worth a release note, run `npx changeset`, pick patch / minor / major,
   write one line and commit the file it makes in `.changeset/`.
2. On `main` the Release workflow opens (and keeps updating) a **Version Packages**
   pull request that bumps `package.json` and writes `CHANGELOG.md`.
3. Merging it tags `vX.Y.Z` and creates a GitHub Release with the `.vsix` attached.

It also publishes to the stores:

- **VS Code Marketplace** with [Trusted Publishing](https://code.visualstudio.com/api/working-with-extensions/publishing-extension)
  (`vsce publish --oidc`, no token): the publisher `devchew` has a Trusted Publishing policy
  for `devchew/vsc-chgame-emulator`, workflow `release.yml`, no environment.
- **Open VSX** (VSCodium, Cursor, Windsurf…) when the `OVSX_PAT` secret is set: a token from
  https://open-vsx.org/user-settings/tokens; create the namespace once with
  `npx ovsx create-namespace devchew -p <token>`.

*Actions → Release → Run workflow* publishes the current version to the stores again
(a version already there is skipped), e.g. after a failed publish.

The repository needs *Settings → Actions → General → Allow GitHub Actions to create
and approve pull requests* switched on for the Version Packages PR.
