# Changesets

Every change worth a release note gets a changeset: run `npx changeset`, pick
patch / minor / major, write one line, commit the file it makes here.

On `main`, the Release workflow keeps a "Version Packages" pull request open
that bumps `package.json` and writes `CHANGELOG.md`. Merging it releases.
