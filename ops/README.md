# Hush Recovery Drill

[![PowerShell recovery drill](https://github.com/agammann/hush/actions/workflows/recovery.yml/badge.svg)](https://github.com/agammann/hush/actions/workflows/recovery.yml)

Would the release check catch a lost offline edit? This PowerShell script runs the [Hush demo](../examples/demo.js) in Chromium with and without a deliberately broken upgrade. It compares each child process's exit code, reported status and ordered steps, then writes one JSON summary.

## Run from the repository root

Use PowerShell 7, Node.js 20 or later and npm. The classifier tests can run before the browser is installed.

```powershell
pwsh -NoProfile -File ./ops/Test-HushCheck.ps1
npm ci
npx playwright install chromium
pwsh -NoProfile -File ./ops/Invoke-HushCheck.ps1 -Drill
```

Omit `-Drill` for a single baseline check. Each phase gets 120 seconds by default. Set `-TimeoutSeconds` to change the per-process limit. The script clears the two Hush fixture variables in child processes and enables loss only for the middle run. It uses a synthetic note and a local loopback server.

## Read the result

| Phase | Required observation | Node exit |
| --- | --- | ---: |
| Baseline | All 27 steps pass, including fresh and older backup imports and restarts. | 0 |
| Loss | Build 2 loads. On the step 17 text timeout, the demo confirms the note key is absent and the `#value` element exists and is empty. | 1 |
| Recovery | A fresh run with injection off passes all 27 steps again. | 0 |

The two import checks use version 1 backups and verify the expected text before and after a browser restart. Hush uses substring matching for these checks. The exercise does not compare every byte or test a change of backup format.

The loss run stops before export. The recovery phase starts with new test data. It verifies the two restore paths independently of the failed run. No data from the lost session is recovered.

[Example summary](example-summary.json) · [Full example journey](../examples/sample-report.md) · [CI runs](https://github.com/agammann/hush/actions/workflows/recovery.yml)

Each invocation creates a unique `hush-check-<id>.json` at the repository root. Open `report.html` or `report.json` in the evidence directory named for a phase to inspect its steps. The identifiers in the example belong to a completed test run. Check local evidence before sharing it.

| Script exit | Operator action |
| ---: | --- |
| 0 | Every requested phase met its expectations. |
| 1 | Inspect the first unexpected result. Check the step number, action and error text. |
| 2 | Resolve the browser environment issue and rerun. |
| 3 | Investigate a process, timeout, status, report or summary error before relying on the run. |

The highest exit code wins. A browser crash, a missed injection or a recorded cleanup failure fails the drill. A timeout alone or a failed readback fails the loss check. Review [the classifier](Invoke-HushCheck.ps1) and [its tests](Test-HushCheck.ps1) whenever the recipe or Playwright version changes. See [Hush setup and limitations](../README.md) for browser prerequisites and Windows temporary directory guidance.
