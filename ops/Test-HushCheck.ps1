#Requires -Version 7.0
# Run with pwsh -NoProfile -File ops/Test-HushCheck.ps1. No browser or modules needed.
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'Invoke-HushCheck.ps1')

$script:checks = 0
function Assert-Equal($Actual, $Expected, $Case) {
    if (!$Expected.Equals($Actual)) { throw "Failed check: $Case" }
    $script:checks++
}

function New-Report([switch]$Loss) {
    $actions = -split (
        'goto serviceWorkerReady fill click expectText offline fill click reload ' +
        'expectText restart expectText offline switchBuild reload expectText expectText ' +
        'export import expectText restart expectText import expectText restart expectText screenshot'
    )
    $steps = for ($i = 0; $i -lt $actions.Length; $i++) {
        @{ index = $i + 1; action = $actions[$i]; status = 'passed' }
    }
    if ($Loss) {
        $steps[16].status = 'failed'
        $steps[16].detail = 'page.waitForFunction: Timeout 5000ms exceeded.'
        $steps[16].timeoutEvidence = @{ noteAbsent = $true; displayEmpty = $true }
        return @{ status = 'failed'; steps = $steps[0..16] }
    }
    return @{ status = 'passed'; steps = $steps }
}

$normal = New-Report
$loss = New-Report -Loss
Assert-Equal (Get-HushOutcome $normal 0 "passed" $false) 'passed' 'baseline and recovery'
Assert-Equal (Get-HushOutcome $loss 1 'failed' $true) 'expected-loss' 'loss detected'
Assert-Equal (Get-HushOutcome $normal 0 'passed' $true) 'loss-undetected' 'missing injection'
Assert-Equal (Get-HushOutcome $loss 1 'failed' $false) 'unexpected-failure' 'loss outside drill'
Assert-Equal (Get-HushOutcome $loss 2 'failed' $true) 'status-mismatch' 'wrong exit'
Assert-Equal (Get-HushOutcome $normal 0 'failed' $false) 'invalid-report' 'wrong stdout'
Assert-Equal (Get-HushOutcome @{} 0 'passed' $false) 'invalid-report' 'missing fields'

$blocked = @{ status = 'environment-blocked'; steps = @(
    @{ action = 'setup'; status = 'environment-blocked' }
) }
Assert-Equal (Get-HushOutcome $blocked 2 'environment-blocked' $true) 'environment-blocked' 'blocked'

foreach ($index in 19, 21, 22, 23, 25, 26) {
    $bad = New-Report
    $bad.steps[$index - 1].action = 'click'
    Assert-Equal (Get-HushOutcome $bad 0 'passed' $false) 'unexpected-steps' "restore step $index"
}
$bad = New-Report
$bad.steps += @{ action = 'cleanup'; status = 'failed' }
Assert-Equal (Get-HushOutcome $bad 0 'passed' $false) 'unexpected-steps' 'cleanup after success'
$bad = New-Report
$bad.steps[25].status = 'failed'
Assert-Equal (Get-HushOutcome $bad 0 'passed' $false) 'unexpected-steps' 'failed old restore'
$bad.steps = $bad.steps[0..21]
Assert-Equal (Get-HushOutcome $bad 0 'passed' $false) 'unexpected-steps' 'truncated pass'
$normal.steps[16].index = '17'
Assert-Equal (Get-HushOutcome $normal 0 'passed' $false) 'unexpected-steps' 'non-integer index'
# All of these produce the same step-17 timeout as genuine loss.
foreach ($evidence in @(
    @{ noteAbsent = $false; displayEmpty = $false } # Different note
    @{ noteAbsent = $false; displayEmpty = $true }  # Stored empty string
    @{ noteAbsent = $true; displayEmpty = $false }  # Missing display
    @{ noteAbsent = 'true'; displayEmpty = $true }
    @{ noteAbsent = $true }
    $null
)) {
    $bad = New-Report -Loss
    $bad.steps[16].timeoutEvidence = $evidence
    Assert-Equal (Get-HushOutcome $bad 1 'failed' $true) 'unexpected-failure' 'unconfirmed loss'
}
$loss.steps[16].detail = 'Timeout with different wording'
Assert-Equal (Get-HushOutcome $loss 1 'failed' $true) 'expected-loss' 'diagnostic wording'
$loss.steps[16].Remove('timeoutEvidence')
$loss.steps[16].detail = 'Browser closed'
Assert-Equal (Get-HushOutcome $loss 1 'failed' $true) 'unexpected-failure' 'unrelated error'
foreach ($change in @(
    { $bad.steps[15].status = 'failed' }
    { $bad.steps[16].action = 'reload' }
    { $bad.steps[16].index = 16 }
    { $bad.steps[16].status = 'environment-blocked' }
    { $bad.steps += @{ action = 'cleanup'; status = 'failed' } }
    { $bad.steps += @{ action = 'evidence'; status = 'failed' } }
)) {
    $bad = New-Report -Loss
    & $change
    Assert-Equal (Get-HushOutcome $bad 1 'failed' $true) 'unexpected-steps' "$change"
}

$dir = 'example-evidence-12345678-abcd-4321-8901-123456789abc'
$line = "Report: $dir/report.html"
Assert-Equal (Get-HushDirectory $line @('unrelated')) $dir 'stderr selection'
Assert-Equal (Get-HushDirectory "failed`r`nReport: $dir\report.html`r`n" @()) $dir 'Windows'
foreach ($lineToReject in '', "Report: ../$dir/report.html", "$line`n$line", $line) {
    $stale = if ($lineToReject -eq $line) { $dir }
    $rejected = $false
    try { $null = Get-HushDirectory $lineToReject $stale } catch { $rejected = $true }
    Assert-Equal $rejected $true 'missing, unsafe, ambiguous or stale report'
}
Write-Host "$checks checks passed"
