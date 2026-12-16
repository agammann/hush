# Hush

Hush runs maintainer-authored Chromium journeys to check whether specific app content survives offline edits, reload, browser restart, an upgrade and backup restore. It writes local JSON and HTML reports, a browser log, and any screenshots and backups requested by the recipe. Results cover the content and conditions asserted by that recipe.

## Try the synthetic example

[Read a sample report](examples/sample-report.md) without installing Chromium.

Requires Node 20+, npm and a Playwright-compatible Chromium. From a fresh checkout (the committed lockfile pins the package resolution):

```sh
npm ci
npx playwright install chromium
npm test
npm run demo
```

Open the `report.html` path printed at the end of the run. Both the demo and CLI print it to stderr relative to the working directory when possible, including for failed and environment-blocked runs that wrote a report. The status line stays on stdout. Check directory names for sensitive information before sharing terminal output.

The demo uses synthetic notes, starts and closes a loopback server, and writes to a fresh `example-evidence-...` directory. It checks offline edits, a build switch, and that both a newly exported backup and an older fixture survive a restart after import. Tests use mock browser objects and an isolated missing-browser check. The demo runs in Chromium.

Exit 0 means the authored assertions and evidence collection passed. Exit 1 indicates a recorded setup, journey, cleanup or evidence failure. If Playwright cannot find its Chromium executable, the report shows `environment-blocked`. Run `npx playwright install chromium` from the checkout and retry. Exit 2 covers invalid input, recognized environment restrictions, or an error that prevents writing the report.

On Windows, if the local demo loads but `serviceWorkerReady` times out with a deeply nested temporary directory, try a shorter writable location for `TEMP` and `TMP` in the current shell. Chromium stores service-worker state under the temporary test profile.

## Automate a recovery drill

The [PowerShell recovery drill](ops/) runs this example three times. It checks a clean baseline, expects a specific failure when the upgrade drops a note, then checks both backup imports in a fresh run. Run `pwsh -NoProfile -File ./ops/Invoke-HushCheck.ps1 -Drill` after the setup above.

## Author a journey

Run `node cli.js recipe.json output-directory`. If you omit the output directory, Hush uses `hush-evidence` in the current directory. Hush reserves the directory exclusively. Use a new name under an existing parent for every run.

A recipe has a `name` and ordered `steps`. Supported actions include `goto` (`url`), `fill` (`selector`, `value`), `click` (`selector`), `expectText` (`selector`, `value`, substring match), `offline` (boolean `value`), `reload`, `restart`, `serviceWorkerReady`, `export` (`selector`, triggers a download), `import` (`selector`, file input in a fresh context), and `screenshot`. `switchBuild` sends a POST to a same-origin endpoint on the maintainer’s test server. The endpoint must atomically make the next build available. Use the same origin for both builds.

`restart` closes Chromium and reopens its current profile. `import` starts a new profile, loads the backup and keeps that profile for later restarts. It can read an optional `fixture` path relative to the working directory. See `examples/demo.js` for a complete recipe with assertions after each restore.

A failed journey step stops execution and attempts a screenshot. The report records recognized browser launch or navigation restrictions as `environment-blocked`. Failed cleanup appears in the report as a failure. Unsupported actions are rejected before a report is created. Browser actions execute against the supplied app, so use trusted recipes on controlled test targets. Reports, downloads, screenshots, logs and temporary profiles may contain app data. Use synthetic data and review evidence before sharing.

## Scope and limitations

Hush supports Chromium and recipe-authored checks. Its offline mode uses browser emulation, and its restart is a graceful browser close and open. Forced crashes, real devices, storage eviction or pressure, additional network paths, OS upgrades, and installability are outside this workflow. The maintainer provides migration fixtures and a build switch endpoint. Export assumes a browser download and import assumes a file input. The sample service worker is for the synthetic test app. Verify that your assertions cover the data you intend to check.

## Related work

Related tools include [pwa-check](https://github.com/pwa-today/pwa-check), [pwa-offline-check](https://github.com/INNERLUXES/pwa-offline-check) and [PWA Today](https://pwa.today/).

MIT licensed; Playwright is a separate dependency with its own license.
