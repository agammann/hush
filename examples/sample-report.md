# Synthetic note survival and upgrade

**Chromium · 27 of 27 steps passed** in this run of the [synthetic demo](demo.js).

| Steps | Check | Result |
| --- | --- | --- |
| 1–5 | Save the first note | The page showed `seed`. |
| 6–12 | Edit offline, reload and restart Chromium | The note still showed `edited offline` after both checks. |
| 13–17 | Reconnect and switch to build 2 | The heading showed `build 2` and the note kept the offline edit. |
| 18–22 | Export and import into a fresh profile | `edited offline` survived a restart. |
| 23–26 | Import the [older backup](fixtures/note-v1.json) | `old backup fixture` survived a restart. |
| 27 | Capture the final page | Chromium saved a screenshot. |
