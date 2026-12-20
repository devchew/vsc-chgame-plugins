# chgame-emulator

## 0.4.0

### Minor Changes

- 59f0420: `[emulator] swap_ab=true` (setting `chgame.emulator.swapAB`): A and B change places on the keyboard, so Z / J press A and X / Space / K press B.

## 0.3.0

### Minor Changes

- bf0cb8f: The game keeps its state: switching tabs no longer restarts it, and it pauses while the emulator tab is not visible (`[emulator] pause_when_hidden`). A new build shows a notice with Reload instead of restarting the game, unless `[emulator] auto_reload=true`. A bar of buttons for Reset, Bootloader, Pause, fast forward, Rotate, GIF, Piezo, Stats and volume.

## 0.2.0

### Minor Changes

- 7da4e58: **Breaking:** `chgame.ini` now has sections, shared with the other CHGame extensions. `rom_path` moves to `[emulator]`; `board` stays a global key at the top. A `rom_path` at the top of the file is ignored, with a warning that offers to move it. The command is now *Generate chgame.ini (Emulator)*: it writes every section of every CHGame extension, and on an existing `chgame.ini` adds only what is missing (and moves an old `rom_path`) instead of just opening it. New settings `chgame.emulator.romPath` and `chgame.board` stand in for `chgame.ini` when it does not set them.

## 0.1.2

### Patch Changes

- 890e028: The extension now lives in the [vsc-chgame-plugins](https://github.com/devchew/vsc-chgame-plugins) monorepo: repository, issue and README links point there.

## 0.1.1

### Patch Changes

- a43972e: Show the bundled emulator version in the panel, linked to its release notes.

## 0.1.0

### Minor Changes

- First release: CHGame games in a VS Code panel, using the WebAssembly build of joyrider3774/chgame_emulator v1.3, reloaded whenever the build output changes. The program comes from the explorer context menu, `rom_path` in `chgame.ini`, or the newest Arduino / PlatformIO build.
