# Hush Recovery Drill

[![PowerShell recovery drill](https://github.com/agammann/hush/actions/workflows/recovery.yml/badge.svg?branch=main)](https://github.com/agammann/hush/actions/workflows/recovery.yml)

Would an upgrade check catch a lost offline edit? This PowerShell drill runs [Hush](../README.md) three times in Chromium. It accepts the deliberately broken upgrade only when the stored note is gone and the page still contains an empty display element.

[Example JSON summary](example-summary.json) · [Successful browser journey](../examples/sample-report.md) · [Windows workflow](../.github/workflows/recovery.yml)

## Run from a fresh checkout

Use **PowerShell 7**, **Node.js 20+** and npm. Run everything from the repository root, even if you opened this guide in the `ops` folder. No separate web server is needed.

```powershell
git clone https://github.com/agammann/hush.git
cd hush
npm ci
npx playwright install chromium
```

If you already ran the [Hush demo](../README.md#run-the-demo), skip installation and start here.

```powershell
pwsh -NoProfile -File ./ops/Test-HushCheck.ps1
pwsh -NoProfile -File ./ops/Invoke-HushCheck.ps1 -Drill
$LASTEXITCODE
```

The [PowerShell tests](Test-HushCheck.ps1) check how reports are classified. The [drill](Invoke-HushCheck.ps1) launches Chromium. A successful drill prints these three phase results, a unique summary filename and a final PowerShell exit code of **0**.

```text
baseline  passed  steps=27  node=0
loss  expected-loss  steps=17  node=1
recovery  passed  steps=27  node=0
```

## Why the middle run fails

| Phase | Required evidence |
| --- | --- |
| Baseline | All 27 steps pass, including two imports into fresh profiles and checks after restart. |
| Loss | Build 2 loads. At step 17 the text assertion times out. The JSON entry must also show `timeoutEvidence.noteAbsent` and `timeoutEvidence.displayEmpty` as `true`. |
| Recovery | A new run with loss injection off passes all 27 steps again. |

The middle Node process exits 1 on purpose. A missing element, different note, browser crash or failed readback cannot count as the expected loss. A cleanup failure also fails the drill.

The loss run stops before export. The recovery run starts with fresh data and verifies a new export and an older version 1 fixture. It does **not** recover the lost session. Both backups use version 1, and the assertions check for matching text.

## Read your report

Each run writes `hush-check-<id>.json` in the repository root. The following commands show the most recently written summary and the paths to its browser reports. If you run checks concurrently, use the exact filename printed by the run you want.

```powershell
$summary = Get-ChildItem -File -Filter 'hush-check-*.json' |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
$run = Get-Content -LiteralPath $summary.FullName -Raw | ConvertFrom-Json
$run.phases | Format-Table phase, outcome, steps, nodeExit
$run.phases | Where-Object evidence | ForEach-Object { Join-Path $_.evidence 'report.html' }
```

Open a phase’s `report.html` for the step list. Look in the neighboring `report.json` for the timeout evidence. If a phase never wrote evidence, inspect its outcome in the summary first. The identifiers in [the example](example-summary.json) refer to a previous run.

## Interpret the exit code

| PowerShell exit | Meaning and next step |
| ---: | --- |
| 0 | Every requested phase met its expectations. |
| 1 | A journey or step differed from the expected result. Inspect the first unexpected step. |
| 2 | The browser environment blocked a phase. Check the [Chromium setup](../README.md#run-the-demo). |
| 3 | A process, timeout, status or report problem prevented reliable verification. Check the output path and time limit. |

The highest code across phases wins. Each child has a 120-second limit by default. Use `-TimeoutSeconds` to change it. The script clears `HUSH_FIXTURE` and `HUSH_INJECT_LOSS` for its child processes and enables loss only for the middle run.

For a single baseline check without the deliberate failure, omit `-Drill`.

```powershell
pwsh -NoProfile -File ./ops/Invoke-HushCheck.ps1
```
