---
"chgame-emulator": minor
---

**Breaking:** `chgame.ini` now has sections, shared with the other CHGame extensions. `rom_path` moves to `[emulator]`; `board` stays a global key at the top. A `rom_path` at the top of the file is ignored, with a warning that offers to move it. The command is now *Generate chgame.ini (Emulator)*: it writes every section of every CHGame extension, and on an existing `chgame.ini` adds only what is missing (and moves an old `rom_path`) instead of just opening it. New settings `chgame.emulator.romPath` and `chgame.board` stand in for `chgame.ini` when it does not set them.
