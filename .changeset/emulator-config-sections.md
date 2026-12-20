---
"chgame-emulator": minor
---

**Breaking:** `chgame.ini` now has sections, shared with the other CHGame extensions. `rom_path` moves to `[emulator]`; `board` stays a global key at the top. A `rom_path` at the top of the file is ignored, with a warning. *Generate CHGame Emulator Config* writes the new layout.
