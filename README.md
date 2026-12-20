# vsc-chgame-plugins

VS Code extensions for [CHGame](https://github.com/bateske/CH32SerialBoot)
(WCH CH32X035, RISC-V handheld) development.

| Extension | Directory | |
|---|---|---|
| CHGame Emulator | [`packages/chgame-emulator`](packages/chgame-emulator) | run CHGame games inside VS Code, auto-reload after every build |

## Setup

- Node from [`.nvmrc`](.nvmrc): `nvm install && nvm use`
- pnpm through Corepack (version pinned in `packageManager`). Node 25+ no longer
  ships Corepack, so once: `npm install -g corepack && corepack enable pnpm`
- `pnpm install`

Tasks run through [Turborepo](https://turborepo.com):

| Command | |
|---|---|
| `pnpm package` | `.vsix` for every extension (cached by turbo) |
| `pnpm turbo run package --filter=chgame-emulator` | one extension |
| `pnpm changeset` | add a release note |

Press <kbd>F5</kbd> in VS Code to run an extension (see `.vscode/launch.json`).

## Adding an extension

1. A new directory in `packages/` with its own `package.json` (`"private": true`,
   `publisher`, `repository.directory`) and a `package` script:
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

It also publishes each of them to the stores:

- **VS Code Marketplace** with [Trusted Publishing](https://code.visualstudio.com/api/working-with-extensions/publishing-extension)
  (`vsce publish --oidc`, no token): the publisher `devchew` needs a Trusted Publishing policy
  for `devchew/vsc-chgame-plugins`, workflow `release.yml`, no environment.
- **Open VSX** (VSCodium, Cursor, Windsurf…) when the `OVSX_PAT` secret is set: a token from
  https://open-vsx.org/user-settings/tokens; create the namespace once with
  `pnpm dlx ovsx create-namespace devchew -p <token>`.

*Actions → Release → Run workflow* publishes the current version of one extension to
the stores again (a version already there is skipped), e.g. after a failed publish.

The repository needs *Settings → Actions → General → Allow GitHub Actions to create
and approve pull requests* switched on for the Version Packages PR.
