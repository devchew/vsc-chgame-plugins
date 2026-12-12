#!/bin/sh
# Replaces media/emulator/ with the web build from a joyrider3774/chgame_emulator
# release (default: the latest).
#   sh scripts/update-emulator.sh          latest release
#   sh scripts/update-emulator.sh v1.3     a given tag
set -e
REPO=joyrider3774/chgame_emulator
TAG=${1:-$(curl -fsSL "https://api.github.com/repos/$REPO/releases/latest" | sed -n 's/.*"tag_name": *"\([^"]*\)".*/\1/p' | head -1)}
[ -n "$TAG" ] || { echo "could not find the latest release"; exit 1; }
HERE=$(cd "$(dirname "$0")/.." && pwd)
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
echo "Downloading $REPO $TAG web build"
curl -fsSL -o "$TMP/web.zip" "https://github.com/$REPO/releases/download/$TAG/CHGame_Emulator-web.zip"
unzip -q "$TMP/web.zip" -d "$TMP"
SRC=$(dirname "$(find "$TMP" -name CHGame_Emulator.wasm | head -1)")
cp "$SRC/CHGame_Emulator.js" "$SRC/CHGame_Emulator.wasm" "$SRC/LICENSE" "$HERE/media/emulator/"
echo "$TAG" > "$HERE/media/emulator/VERSION"
echo "media/emulator/ is now $TAG"
