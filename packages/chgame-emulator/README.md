# CHGame Emulator for VS Code

Run [CHGame](https://github.com/bateske/CH32SerialBoot) games (WCH CH32X035, RISC-V,
128x128 ST7735) right inside VS Code. The emulator panel watches your build output:
when a new build lands it says so and runs it when you click **Reload** (or right away,
with `auto_reload=true`), so the loop is: edit → build → reload.

The emulator itself is [joyrider3774/chgame_emulator](https://github.com/joyrider3774/chgame_emulator)
(MIT), compiled to WebAssembly; this extension only wraps it in a webview.
Inspired by [devchew/arducode](https://github.com/devchew/arducode).

## Usage

- **CHGame: Open CHGame Emulator** (command palette) opens the emulator beside the
  editor and runs the project's program (see *Which program runs* below).
- **Open in CHGame Emulator**: right-click a `.bin`, `.hex`, `.elf`, `.chg` or
  `.chgame` in the Explorer. That file is then watched for new builds, until you
  click **Use project build** in the panel.
- **CHGame: Reload Game in CHGame Emulator**, or **⟳ Reload** in the panel.
- **CHGame: Generate chgame.ini (Emulator)** writes a `chgame.ini` with every section
  of every CHGame extension (the UI Designer's command does the same). When the file
  exists it offers to add the sections and keys it lacks and moves a `rom_path` from the
  top of an older file into `[emulator]`; everything else in the file stays as it is.
- Drop a file from your file manager onto the screen (from VS Code's explorer,
  hold <kbd>Shift</kbd> while dropping) or press <kbd>F3</kbd> in the emulator
  to run a file once.

Click the screen first so it gets the keyboard. While another tab covers the emulator
the game pauses, and it goes on when the emulator shows again; `pause_when_hidden=false`
turns that off. While it is visible it pauses only when you ask (P or **Pause**). The bar under the toolbar has buttons for the
keys below that are not for the game itself (Reset, Pause, fast forward, GIF, …).

| | |
|---|---|
| D-pad | Arrow keys or WASD |
| A / B | X or Space / Z (the other way round with `swap_ab=true`) |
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
2. Else `rom_path` from the `[emulator]` section of `chgame.ini` in the workspace root.
3. Else the newest `*.ino.bin` in the workspace (Arduino IDE / arduino-cli
   *Sketch → Export Compiled Binary* puts it in `build/<board>/`) or
   `.pio/build/*/firmware.bin` (PlatformIO). New builds are picked up automatically.

Switching tabs keeps the game where it was. A new build (or another `rom_path` or
`board` in `chgame.ini`) does not restart a running game: a notice with **Reload**
shows above the screen. With `auto_reload=true` it runs as soon as it is written.

### chgame.ini

`chgame.ini` is shared by all CHGame extensions: keys before the first section are
global, each extension reads its own section.

```ini
# rev1 (Rev1 / Rev 1.5, default) or rev0 – for .bin/.hex/.elf; a .chg names its own
board=rev1

[emulator]
# relative to the workspace root, or absolute
rom_path=build/CHGame.ch32v.CHGame/MyGame.ino.bin
# true: run every new build at once; false (default): a notice, then Reload
auto_reload=false
# pause the game while the emulator tab is not visible (default true)
pause_when_hidden=true
# true: A and B change places on the keyboard (Z / J = A, X / Space / K = B)
swap_ab=false
```

Before 0.2.0 `rom_path` stood at the top of the file; it is now only read from
`[emulator]`.

The board can also be switched in the panel. A program built for one board shows
nothing on the other, as on the real hardware.

Saves (EEPROM emulation) and the emulated microSD card are kept in the webview's
IndexedDB.

Without `chgame.ini` (or without these keys in it) the settings `chgame.emulator.romPath`,
`chgame.emulator.autoReload`, `chgame.emulator.pauseWhenHidden`, `chgame.emulator.swapAB`
and `chgame.board` are used; when they are empty too, the newest build in the workspace
and the board picked in the panel.

## Development

The extension is plain JavaScript, bundled with esbuild into `dist/extension.js`
together with the shared `chgame.ini` parser (`packages/chgame-config`). It lives in the
[vsc-chgame-plugins](https://github.com/devchew/vsc-chgame-plugins) monorepo;
run the commands below from its root (setup: see the root README).

- Press <kbd>F5</kbd> (*Run CHGame Emulator*) with the monorepo open in VS Code.
- Build: `pnpm turbo run build --filter=chgame-emulator` (F5 builds first)
- Package: `pnpm package` → `code --install-extension packages/chgame-emulator/chgame-emulator-<version>.vsix`
- Update the bundled emulator to the newest release:
  `sh packages/chgame-emulator/scripts/update-emulator.sh` (or `… v1.3`).
  The bundled version is in `media/emulator/VERSION`.
  The *Update emulator* workflow does this daily on its own: when there is a new
  release it opens a pull request with the new build and a changeset.

| File | |
|---|---|
| `src/extension.js` | commands, `chgame.ini`, file watching, the webview panel |
| `media/player.js` | the page in the webview: starts the emulator, loads programs into it |
| `media/player.css` | its look (VS Code theme colors) |
| `media/emulator/` | the emulator's Emscripten web build (from its GitHub release) |

## Releasing

Releases are made from the monorepo with Changesets: see
[Releasing](https://github.com/devchew/vsc-chgame-plugins#releasing) in its README.
Tags for this extension are `chgame-emulator@X.Y.Z`.
