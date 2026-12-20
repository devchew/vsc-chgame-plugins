# Changesets

Every change worth a release note gets a changeset: run `pnpm changeset`, pick
the extension(s) and patch / minor / major, write one line, commit the file it
makes here.

On `main`, the Release workflow keeps a "Version Packages" pull request open
that bumps each extension's `package.json` and writes its `CHANGELOG.md`.
Merging it releases.
