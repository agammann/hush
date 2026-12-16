#Requires -Version 7.0
<#
.SYNOPSIS
Run the pinned Hush demo once, or use -Drill for baseline, loss and recovery.
.DESCRIPTION
Requires Node 20+, npm ci and Playwright Chromium. Each child has its own
timeout. Keeps demo evidence and creates hush-check-<id>.json at repo root.
Exit 0 = expectations met, 1 = unexpected demo result, 2 = environment
blocked, 3 = execution, timeout, report or summary error. Highest code wins.
.EXAMPLE
pwsh -NoProfile -File ops/Invoke-HushCheck.ps1 -Drill -TimeoutSeconds 120
#>
[CmdletBinding()]
param(
    [switch]$Drill,
    [ValidateRange(1, 3600)][int]$TimeoutSeconds = 120
)

function Get-HushOutcome($Report, $NodeExit, $Stdout, [bool]$Inject) {
    if ($Report -isnot [Collections.IDictionary] -or $Report.steps -isnot [array] -or
        !$Report.steps.Length -or $Report.status -isnot [string] -or
        $Report.status -cne $Stdout.Trim()) { return 'invalid-report' }

    $codes = @{ passed = 0; failed = 1; 'environment-blocked' = 2 }
    if ($Report.status -cnotin $codes.Keys -or $codes[$Report.status] -ne $NodeExit) {
        return 'status-mismatch'
    }
    if ($Report.status -ceq 'environment-blocked') { return 'environment-blocked' }
    if ($Report.status -ceq 'failed' -and !$Inject) { return 'unexpected-failure' }
    if ($Report.status -ceq 'passed' -and $Inject) { return 'loss-undetected' }

    # Match the entire recipe, including both import/assert/restart/assert cycles.
    $actions = -split (
        'goto serviceWorkerReady fill click expectText offline fill click reload ' +
        'expectText restart expectText offline switchBuild reload expectText expectText ' +
        'export import expectText restart expectText import expectText restart expectText screenshot'
    )
    $count = if ($Inject) { 17 } else { $actions.Length }
    if ($Report.steps.Length -ne $count) { return 'unexpected-steps' }
    for ($i = 0; $i -lt $count; $i++) {
        $step = $Report.steps[$i]
        $expected = if ($Inject -and $i -eq 16) { 'failed' } else { 'passed' }
        if ($step -isnot [Collections.IDictionary] -or
            ($step.index -isnot [long] -and $step.index -isnot [int]) -or
            $step.index -ne ($i + 1) -or !$actions[$i].Equals($step.action) -or
            !$expected.Equals($step.status)) { return 'unexpected-steps' }
    }
    if (!$Inject) { return 'passed' }
    # Only the injected note assertion records these observations on a Playwright timeout.
    $evidence = $step.timeoutEvidence
    if ($evidence -is [Collections.IDictionary] -and
        $true.Equals($evidence.noteAbsent) -and $true.Equals($evidence.displayEmpty)) {
        return 'expected-loss'
    }
    return 'unexpected-failure'
}

function Get-HushDirectory($Stderr, $Existing) {
    $lines = @($Stderr -split '\r?\n' -cmatch '^Report:')
    $uuid = '[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}'
    if ($lines.Count -ne 1 -or
        $lines[0] -cnotmatch "^Report: (example-evidence-$uuid)[\\/]report\.html$" -or
        $Existing -contains $Matches[1]) { throw 'Missing, ambiguous or stale evidence' }
    return $Matches[1]
}

function Invoke-HushPhase($Root, $Phase, $Seconds) {
    $inject = $Phase -eq 'loss'
    $row = [ordered]@{
        phase = $Phase; outcome = 'process-error'; nodeExit = $null
        evidence = $null; steps = $null
    }
    $process = [Diagnostics.Process]::new()
    try {
        $info = $process.StartInfo
        $info.FileName = 'node'
        $info.ArgumentList.Add('examples/demo.js')
        $info.WorkingDirectory = $Root
        $info.UseShellExecute = $false
        $info.RedirectStandardOutput = $info.RedirectStandardError = $true
        [void]$info.Environment.Remove('HUSH_FIXTURE')
        [void]$info.Environment.Remove('HUSH_INJECT_LOSS')
        if ($inject) { $info.Environment['HUSH_INJECT_LOSS'] = '1' }

        $existing = @(Get-ChildItem -LiteralPath $Root -Filter 'example-evidence-*' -Force -Name)
        if (!$process.Start()) { return $row }
        $stdout = $process.StandardOutput.ReadToEndAsync()
        $stderr = $process.StandardError.ReadToEndAsync()
        if (!$process.WaitForExit(1000 * $Seconds)) {
            $row.outcome = 'timeout'
            $process.Kill($true)
            [void]$process.WaitForExit(5000)
            return $row
        }
        $row.nodeExit = $process.ExitCode
        if (![Threading.Tasks.Task]::WaitAll(@($stdout, $stderr), 5000)) { return $row }

        $row.outcome = 'invalid-report'
        $row.evidence = Get-HushDirectory $stderr.Result $existing
        $dir = Join-Path $Root $row.evidence
        $file = Join-Path $dir 'report.json'
        foreach ($path in $dir, $file) {
            if ([IO.File]::GetAttributes($path) -band [IO.FileAttributes]::ReparsePoint) { return $row }
        }
        $report = ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($file)) -AsHashtable -NoEnumerate
        if ($report.steps -is [array]) { $row.steps = $report.steps.Length }
        $row.outcome = Get-HushOutcome $report $row.nodeExit $stdout.Result $inject
    } catch {
        # Never copy child diagnostics, paths or exception text into the summary.
    } finally {
        $process.Dispose()
    }
    return $row
}

if ($MyInvocation.InvocationName -eq '.') { return } # Allow tests to load functions.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$phases = if ($Drill) { 'baseline', 'loss', 'recovery' } else { 'baseline' }
$code = 0
$results = foreach ($phase in $phases) {
    $row = Invoke-HushPhase $root $phase $TimeoutSeconds
    $severity = switch ($row.outcome) {
        'passed'              { 0 }
        'expected-loss'       { 0 }
        'environment-blocked' { 2 }
        'process-error'       { 3 }
        'timeout'             { 3 }
        'invalid-report'      { 3 }
        'status-mismatch'     { 3 }
        default               { 1 }
    }
    $code = [Math]::Max($code, $severity)
    $line = "$phase  $($row.outcome)"
    if ($null -ne $row.steps) { $line += "  steps=$($row.steps)" }
    if ($null -ne $row.nodeExit) { $line += "  node=$($row.nodeExit)" }
    Write-Host $line
    $row
}

try {
    $summary = [ordered]@{ exitCode = $code; phases = @($results) }
    $bytes = [Text.Encoding]::UTF8.GetBytes(($summary | ConvertTo-Json -Depth 4))
    $name = "hush-check-$([guid]::NewGuid()).json"
    $stream = [IO.File]::Open((Join-Path $root $name), [IO.FileMode]::CreateNew)
    try { $stream.Write($bytes, 0, $bytes.Length) } finally { $stream.Dispose() }
    Write-Host "Summary  $name"
} catch {
    [Console]::Error.WriteLine('Cannot create Hush summary.')
    exit 3
}
exit $code
