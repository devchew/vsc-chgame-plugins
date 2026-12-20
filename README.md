# vsc-chgame-plugins

VS Code extensions for [CHGame](https://github.com/bateske/CH32SerialBoot)
(WCH CH32X035, RISC-V handheld) development.

| Extension | Directory | |
|---|---|---|
| CHGame Emulator | [`packages/chgame-emulator`](packages/chgame-emulator) | run CHGame games inside VS Code, auto-reload after every build |
| CHGame UI Designer | [`packages/chgame-designer`](packages/chgame-designer) | scene (`.chgscr`) and sprite (`.chgspr`) editors, C headers for both |

[`packages/chgame-config`](packages/chgame-config) (`@chgame/config`) is not an
extension: the `chgame.ini` parser the extensions share, bundled into each of them.

## chgame.ini

One file in the workspace root configures every CHGame extension. Keys before the first
section are global; each extension reads its own section. Comments start with `#` or
`;` (inside a line: after a space).

```ini
board=rev1                        ; rev1 | rev0
palette=sprites/game.hex          ; the sprites' 16 colours (Lospec .hex)
; chgfx_path=lib/CHGfx            ; CHGfx sources, when not found on their own

[emulator]
rom_path=build/Game.ino.chg

[sprites]
dir=sprites
output=src/sprites
layout=groups                     ; single | files | groups
header=sprites.h

[scenes]
dir=scenes
output=src/ui/scenes
export_on_save=true
```

The file is optional: a key it does not set comes from the VS Code setting of the same
name (`chgame.palette`, `chgame.sprites.output`, `chgame.emulator.romPath`, ...), then
from the extension's default.

Each extension has a *Generate chgame.ini* command, and they all do the same: in a
workspace without the file it writes every section, commented, with the values of the
settings; when the file exists it adds the sections and keys it lacks and leaves
everything else as it is. Running one of them is enough.
See each extension's README for its keys.

## Setup

- Node from [`.nvmrc`](.nvmrc): `nvm install && nvm use`
- pnpm through Corepack (version pinned in `packageManager`). Node 25+ no longer
  ships Corepack, so once: `npm install -g corepack && corepack enable pnpm`
- `pnpm install`

Tasks run through [Turborepo](https://turborepo.com):

| Command | |
|---|---|
| `pnpm package` | `.vsix` for every extension (cached by turbo; builds first) |
| `pnpm build` | esbuild bundles (`dist/`) |
| `pnpm test` | `node --test` in every package |
| `pnpm turbo run package --filter=chgame-emulator` | one extension |
| `pnpm changeset` | add a release note |

Press <kbd>F5</kbd> in VS Code to run an extension (see `.vscode/launch.json`).

## Adding an extension

1. A new directory in `packages/` with its own `package.json` (`"private": true`,
   `publisher`, `repository.directory`), a `build` script when it bundles (esbuild, as
   the others: `vsce --no-dependencies` leaves `node_modules` out, so `@chgame/config`
   has to be in the bundle) and a `package` script:
   `vsce package --no-dependencies --baseContentUrl https://github.com/devchew/vsc-chgame-plugins/blob/main/packages/<name> --baseImagesUrl https://github.com/devchew/vsc-chgame-plugins/raw/main/packages/<name>`
2. A launch configuration in `.vscode/launch.json`.
3. A row in the table above.

## Releasing

Releases are made with [Changesets](https://github.com/changesets/changesets):

1. With a change worth a release note, run `pnpm changeset`, pick the extension(s)
   and patch / minor / major, write one line and commit the file it makes in `.changeset/`.
2. On `main` the Release workflow opens (and keeps updating) a **Version Packages**
   pull request that bumps the versions and writes each `CHANGELOG.md`.
3. Merging it tags `<name>@X.Y.Z` and creates a GitHub Release with the `.vsix`
   attached, for every extension that changed.

It also publishes each of them to the **VS Code Marketplace** with [Trusted Publishing](https://code.visualstudio.com/api/working-with-extensions/publishing-extension)
(`vsce publish --oidc`, no token): the publisher `devchew` needs a Trusted Publishing policy
for `devchew/vsc-chgame-plugins`, workflow `release.yml`, no environment.

*Actions → Release → Run workflow* publishes the current version of one extension to
the Marketplace again (a version already there is skipped), e.g. after a failed publish.

The repository needs *Settings → Actions → General → Allow GitHub Actions to create
and approve pull requests* switched on for the Version Packages PR.
