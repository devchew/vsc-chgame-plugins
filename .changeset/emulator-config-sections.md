---
"chgame-emulator": minor
---

**Breaking:** `chgame.ini` now has sections, shared with the other CHGame extensions. `rom_path` moves to `[emulator]`; `board` stays a global key at the top. A `rom_path` at the top of the file is ignored, with a warning that offers to move it. *Generate CHGame Emulator Config* writes the new layout, and on an existing `chgame.ini` adds only what is missing (and moves an old `rom_path`) instead of just opening it.
