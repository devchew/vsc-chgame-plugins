# CHGame UI Designer for VS Code

Draw the screens, menus and sprites of a [CHGame](https://github.com/bateske/CH32SerialBoot)
game (WCH CH32X035, RISC-V, 128x128 ST7735) right inside VS Code, for any CHGame
project: Arduino IDE / arduino-cli or PlatformIO.

- **Scenes** (`.chgscr`) open in the scene editor: sprites, text in the CHGfx fonts,
  rectangles, lines, circles, ellipses, dithering and pixels on a 128x128 screen, drawn
  the way CHGfx draws them. Saving a scene writes a header with its drawing function:
  `drawMenu()`, a list of `gfx_*` calls.
- **Sprites** (`.chgspr`) open in the sprite editor: a pixel editor for the 16-colour
  palette, with animations (frames) and sprites turned 4 ways. Saving a sprite writes
  the C headers with the 4 bpp bitmaps for `gfx_blit()`.

Both are ordinary text files (JSON) that read well in a diff, with icons of their own in the
Explorer (where the file icon theme has none for them: Seti, Minimal and most others). The editors work on the
document VS Code has open, so undo / redo, save, hot exit, *Revert File* and git all work
as with any file; *Reopen Editor With… → Text Editor* shows the JSON.

## Getting started

1. **CHGame: Generate chgame.ini (UI Designer)** creates `chgame.ini` in the workspace
   root, with every section of every CHGame extension (the emulator's *Generate
   chgame.ini (Emulator)* does exactly the same: run either, once). When there is one
   already, it offers to add the sections and keys it lacks and leaves the rest of the
   file as it is. Set `palette=` (a [Lospec](https://lospec.com/palette-list) `.hex` file, 16 RGB444
   colours, index 15 transparent) and `[sprites] output=` (where the headers go).
2. **CHGame: New Sprite** / **CHGame: New Scene** (also *File → New File…* and the
   Explorer's context menu on a folder).
3. Got PNG sprites? Right-click a `.png` or a folder → **Import PNG as Sprite**. Each
   PNG becomes a `.chgspr` next to it; from then on the `.chgspr` is the source.

## chgame.ini

Shared with the other CHGame extensions (the [emulator](https://marketplace.visualstudio.com/items?itemName=devchew.chgame-emulator)
reads `[emulator]`). Keys before the first section are global. Paths are relative to the
workspace root, or absolute.

```ini
board=rev1
palette=sprites/game.hex          ; the sprites' palette
; chgfx_path=lib/CHGfx            ; only when CHGfx is not found on its own

[sprites]
dir=sprites                       ; where New Sprite puts files; sprites right here go into the main header
output=src/sprites                ; the C headers (without it, none are written)
layout=groups                     ; single | files | groups
header=sprites.h                  ; the main header: the palette and SPRITE_TRANSPARENT

[scenes]
dir=scenes                        ; where New Scene puts files
output=src/ui/scenes              ; the scene headers (default: next to the .chgscr)
export_on_save=true               ; false: only the Export button / command writes them
```

Editors pick up a change of `chgame.ini` at once.

### Without chgame.ini

The file is optional. A key it does not set (or every key, when there is no file) comes
from the VS Code settings `chgame.*` (user or workspace), then from the defaults:

| chgame.ini | setting | default |
|---|---|---|
| `palette` | `chgame.palette` | CHGame's house palette (`pal::HOUSE`, what `pal::init()` loads by default) |
| `chgfx_path` | `chgame.chgfxPath` | Arduino15, PlatformIO, `lib/` |
| `[sprites] dir` / `output` / `layout` / `header` | `chgame.sprites.*` | `sprites` / none: no headers / `groups` / `sprites.h` |
| `[scenes] dir` / `output` / `export_on_save` | `chgame.scenes.dir` / `.output` / `.exportOnSave` | `scenes` / next to the `.chgscr` / on |

Generating `chgame.ini` writes the values of these settings into it; only then is the
project searched for a palette (exactly one `.hex` of 16 RGB444 colours).

## Sprites

```json
{ "version": 1, "group": "ui", "kind": "single",
  "w": 16, "h": 10, "frames": [["ffff44..", "..."]] }
```

`frames` holds one list of rows a frame; each row is one hex digit a pixel, the palette
index (`f` = 15 = transparent). The C name comes from the file name: `button_a.chgspr`
→ `SPR_BUTTON_A`, `SPR_BUTTON_A_W`, `SPR_BUTTON_A_H`; an optional `"name"` replaces it.
C names must be unique in the workspace (duplicates show in *Problems* and are left out).

| `kind` | the header holds |
|---|---|
| `single` | `SPR_X[]` |
| `frames` | `SPR_X[n][]` and `SPR_X_FRAMES` (an animation, one frame each) |
| `r4` | `SPR_X[4][]`: as drawn, then turned 90, 180 and 270° clockwise (square sprites) |

Layouts of the headers (`[sprites] layout`):

- `groups` (default): the main header holds the sprites right in `dir` (and those
  with `"group": ""`); every other sprite goes into `<group>.h`, which includes the main
  header. The group is the `"group"` field, else the name of the sprite's folder:
  `sprites/ui/button_a.chgspr` → `ui.h`.
- `single`: everything in the main header.
- `files`: one header a sprite, `button_a.h`, each including the main header.

Without `[sprites] output` no headers are written: saving a sprite then says so, with
**Choose Folder…**, which puts the folder into `chgame.ini` (or the workspace setting
when there is no `chgame.ini`). *Generate chgame.ini* sets `output` by itself when the
project already has generated headers somewhere. A change of `chgame.ini` writes the
headers again.

Headers are rewritten only when they change, and a header the designer wrote that is
no longer made is removed (only those: the first line says *GENERATED by CHGame UI
Designer*; headers made by DiamondMine's `png2h.py` count too). Renaming a `.chgspr`
renames the sprite in every scene that uses it. **CHGame: Regenerate Sprite Headers**
writes them all again.

Use them as before: `pal::init(SPRITE_PALETTE)` in `setup()`, then
`gfx_blit(SPR_BUTTON_A, x, y, SPR_BUTTON_A_W, SPR_BUTTON_A_H, SPRITE_TRANSPARENT)`.

## Scenes

The scene's name is its file name: `bottom_bar.chgscr` → `bottom_bar.h` with
`inline void drawBottomBar()` (the function can be renamed in the *Scene* tab). Text and
sprite frames can come from parameters of the function, `offset` adds `int ox, int oy`.
The `#include`s of the sprite headers and of fonts in the project are relative to the
header. A *scene below* (another `.chgscr`) and a background image are only placeholders
in the editor, never in the code.

Fonts: CHGfx's built-in 5x7 and its `fonts/` (looked for in `chgfx_path`, Arduino15,
PlatformIO's packages, then `lib/**/CHGfx` of the project), plus every `GFXfont` header
in the project.

## Commands

| Command | |
|---|---|
| CHGame: New Scene / New Sprite | a new file, opened in its editor |
| CHGame: Import PNG as Sprite | PNGs (or folders of them) → `.chgspr`; `x.r4.png` → `r4`, `x.f8.png` → 8 frames |
| CHGame: Regenerate Sprite Headers | writes every sprite header again |
| CHGame: Export Scene Header | writes the scene's header now |
| CHGame: Rename Sprite | renames the file, and the sprite in the scenes |
| CHGame: Generate chgame.ini (UI Designer) | creates it with every section, or adds what is missing to the one there is |
| CHGame: Show Designer Output | what was written, and why something was not |

## Development

It lives in the [vsc-chgame-plugins](https://github.com/devchew/vsc-chgame-plugins)
monorepo; run the commands below from its root (setup: see the root README).

- Press <kbd>F5</kbd> (*Run CHGame Designer*) with the monorepo open in VS Code.
- Build: `pnpm turbo run build --filter=chgame-designer` (esbuild:
  `dist/extension.cjs` and the two webviews in `dist/webview/`).
- Tests: `pnpm turbo run test --filter=chgame-designer` (`node --test`). With a
  checkout of DiamondMine next to the monorepo the golden tests compare the headers
  and the scene code with what its `png2h.py` and `ui-designer` made.
- `node packages/chgame-designer/integration/run.mjs [--vsix file]`: a smoke test in
  a real VS Code on a copy of DiamondMine; `integration/compile.mjs`: builds DiamondMine
  with the headers of every layout (arduino-cli with the CHGame core).

| File | |
|---|---|
| `src/extension.js` | commands, watchers, renames, export on save |
| `src/project.js` | a workspace folder: `chgame.ini`, palette, sprites, fonts, headers |
| `src/sprites/` | `.chgspr` format, header generator, PNG import |
| `src/scenes/` | `.chgscr` format, scene header export |
| `src/common/` | `render.js` (CHGfx drawing) and `codegen.js`, used by the host and the webview |
| `src/editors/` | the two custom editors and their message bridge |
| `webview/` | the scene and sprite editor pages |

## Releasing

Releases are made from the monorepo with Changesets: see
[Releasing](https://github.com/devchew/vsc-chgame-plugins#releasing) in its README.
Tags for this extension are `chgame-designer@X.Y.Z`.
