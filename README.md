# Hush

[![Browser tests](https://github.com/agammann/hush/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/agammann/hush/actions/workflows/test.yml) [![PowerShell recovery drill](https://github.com/agammann/hush/actions/workflows/recovery.yml/badge.svg?branch=main)](https://github.com/agammann/hush/actions/workflows/recovery.yml)

Hush checks whether browser data survives an offline edit, a restart, an app upgrade and a backup restore. A Playwright recipe drives Chromium and records the first failing step in an HTML report and a JSON file.

**[Replay the offline edit](https://project-demos.alx21.chatgpt.site/hush/)** · [Demo source](https://github.com/agammann/hush/blob/main/docs/try-it.html)

Did the offline edit survive? After a restart, upgrade and restore into a fresh browser profile, the sample note still read **`edited offline`**.

[See all 27 passing Chromium checks](examples/sample-report.md) · [Run the PowerShell recovery drill](ops/README.md) · [Try a six-step recipe](#try-a-six-step-recipe)

## Run the demo

Use **Node.js 20+** and npm. CI uses Node.js 22. The initial install needs network access to download the locked dependencies and Chromium.

```sh
git clone https://github.com/agammann/hush.git
cd hush
npm ci
npx playwright install chromium
npm run demo
```

If you [download the ZIP](https://github.com/agammann/hush/archive/refs/heads/main.zip), extract it, open the folder containing `package.json` and start at `npm ci`. On Linux hosts missing browser libraries, use `npx playwright install --with-deps chromium` in an environment where you can install system packages.

The demo starts a local server on a temporary port, uses a fictional note and shuts the server down when it finishes. Expect `passed` and a path like `example-evidence-<id>/report.html`. Open **the path printed by your run** to review the steps.

| Demo steps | What to look for |
| --- | --- |
| 1–12 | Save a note, edit it offline and find the edit after a reload and browser restart. |
| 13–17 | Reconnect, switch to build 2 and check that the edit survives the upgrade. |
| 18–22 | Export the note, import it into a fresh browser profile and check it again after restart. |
| 23–27 | Load the [older backup](examples/fixtures/note-v1.json) in another fresh profile, restart and capture the final page. |

Run `npm test` after installing Chromium as shown above. The suite uses real headless Chromium as well as mock browsers and a missing-browser check. The [demo](examples/demo.js) and the [restart recipe](examples/restart.json) run in real Chromium during [CI](.github/workflows/test.yml). To check that an intentionally broken upgrade is detected, run the [PowerShell drill](ops/README.md).

## Find the evidence

| File in the run directory | Use |
| --- | --- |
| `report.html` | Review the journey and the first failing action. |
| `report.json` | Inspect each step’s index, action, status and any failure details. |
| `browser.log` | Check browser console output and page errors. |
| `backup.bin`, `step-27.png` | Inspect the exported backup and final screenshot from a successful demo. |

A failed step stops the journey. Hush attempts to save a failure screenshot. Review reports, logs, screenshots and downloads before sharing them. They can contain application data.

## Try a six-step recipe

The [restart recipe](examples/restart.json) saves a rehearsal note, closes Chromium, reopens the same profile and checks the note again. It uses the sample app on a fixed port. The demo above closes its own server, so this example needs a separate one.

**Terminal 1** — From the repository root, serve the sample on loopback with Python 3. Leave this command running.

```sh
python3 -m http.server 4173 --bind 127.0.0.1 --directory examples
```

On Windows, use `py -3` in place of `python3` if you use the Python launcher.

**Terminal 2** — In the same folder, run the recipe with Node.

```sh
node cli.js examples/restart.json
```

A successful run prints the following lines.

```text
passed: Keep a rehearsal note across a browser restart
Report: hush-evidence/report.html
```

Open `hush-evidence/report.html` and confirm all six steps passed. Stop the server with Ctrl+C when finished. Each run reserves a new output directory. If `hush-evidence` already exists, supply a new name such as `node cli.js examples/restart.json hush-evidence-retry`. The parent folder must exist.

## Write a recipe

Run `node cli.js recipe.json output-directory` with a JSON object containing a `name` and an ordered `steps` array. Use trusted recipes with synthetic data on an application you control. Start from [restart.json](examples/restart.json) and change the URL, selectors and expected values.

| Action | Fields and behavior |
| --- | --- |
| `goto` | `url` opens an HTTP or HTTPS page. |
| `fill` / `click` | Both take a `selector`. Supply a string `value` for `fill`. |
| `expectText` | Wait for the selected element’s visible text to contain `value`. |
| `expectValue` | Wait for the selected `input`, `textarea` or `select` to have a current `.value` that exactly matches the string `value`. Use `""` to check that a field is empty. |
| `serviceWorkerReady` | Wait for the service worker to control the page. |
| `offline` | Set `value` to `true` or `false` to toggle browser network emulation. |
| `reload` / `restart` | Refresh the page or close and reopen Chromium with the same profile. |
| `switchBuild` | POST to a same-origin `url` that makes the next build available. The static Python server cannot switch builds. |
| `export` | Click a `selector` that triggers a browser download. |
| `import` | Open a fresh profile, then load the export through a file input `selector`. An optional `fixture` path is relative to the working directory. Later restarts keep this new profile. |
| `screenshot` | Save a PNG for the current step. |

Use `expectValue` after `fill` because editing a textarea changes its value without changing the text that `expectText` reads. Both assertions accept an optional `description` such as `The saved note survives a restart`. Leave out private data because the description appears in both reports.

## Interpret a CLI run

The [CLI](cli.js) prints the status to stdout and the report path to stderr when it writes a report. The PowerShell wrapper has its [own exit codes](ops/README.md#interpret-the-exit-code).

| CLI exit | Next step |
| ---: | --- |
| 0 | Check the assertions cover the content you care about. |
| 1 | Inspect the failed setup, journey, evidence or cleanup entry in the report. |
| 2 | Check the recipe, output directory and browser environment. A report may be unavailable. |

If Chromium is missing, run `npx playwright install chromium` from this checkout. For a Windows `serviceWorkerReady` timeout with a deeply nested profile path, try a shorter writable `TEMP` and `TMP` in the current shell.

## Scope

Hush tests graceful restarts in Chromium. It checks visible text for substrings and form values for exact matches. It cannot establish byte-for-byte integrity, crash recovery, storage eviction behavior, real-device connectivity or OS upgrade behavior. The two sample backups use the same format version.

## Related work

[pwa-check](https://github.com/pwa-today/pwa-check) · [pwa-offline-check](https://github.com/INNERLUXES/pwa-offline-check) · [PWA Today](https://pwa.today/)

Hush uses the [MIT license](LICENSE). Playwright has its own license.
