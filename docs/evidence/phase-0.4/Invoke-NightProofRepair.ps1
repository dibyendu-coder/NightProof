[CmdletBinding()]
param([switch]$RunApprovedRepair)

$ErrorActionPreference = 'Stop'
if (-not $RunApprovedRepair) { throw 'Separate approval is required; no worker launched.' }
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\..'))
if ((Get-Location).Path -ine $root) { throw 'Run from the NightProof root.' }
$worker = Join-Path $root '.smoke-test\repair'
$fixture = Join-Path $worker 'add.cjs'
$original = Join-Path $root 'docs\evidence\phase-0.1\add-broken.cjs'
$verifier = Join-Path $root 'docs\evidence\phase-0.1\verify-add.cjs'
$brokenHash = '3287C2099845184D0CB7949A08E88A646E51520FB82BB346CC71DC39850B751E'
$verifierHash = '1A21E2E3C97895CA0506872CB0CF3A33849439C08A3E8EACC7AFB1D1397FF90B'
$entries = @(Get-ChildItem -LiteralPath $worker -Force)
if ($entries.Count -ne 1 -or $entries[0].Name -cne 'add.cjs' -or $entries[0].PSIsContainer) { throw 'Unexpected repair workspace inventory.' }
foreach ($path in @($fixture, $original, $verifier)) {
    $item = Get-Item -LiteralPath $path -Force
    while ($null -ne $item) {
        if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Reparse point: $($item.FullName)" }
        if ($item -is [IO.FileInfo]) { $item = $item.Directory } else { $item = $item.Parent }
    }
    $links = @(fsutil.exe hardlink list $path)
    if ($LASTEXITCODE -ne 0 -or $links.Count -ne 1) { throw "Could not verify a single hard-link name: $path" }
    $expected = if ($path -eq $verifier) { $verifierHash } else { $brokenHash }
    if ((Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -ne $expected) { throw "Baseline hash changed: $path" }
}

# Claim the single attempt before dispatch. Do not remove this marker to retry.
$attempt = Join-Path $root 'docs\evidence\phase-0.4\attempt-01'
New-Item -ItemType Directory -Path $attempt -ErrorAction Stop | Out-Null
$store = Join-Path $attempt 'omega-sessions.json'
$traces = Join-Path $attempt 'tirion-sessions'
$task = 'Use apply_patch for one exact search_replace on ' + $fixture + '. The existing line is exports.add = (a, b) => a - b; . Make add return the sum of a and b. Do not use aliases or relative paths, touch other files, run commands, or spawn agents. Stop after the patch.'
$childArgs = @(
    '--prompt', '-', '--mode', 'build', '--access', 'manual',
    '--prompt-permission-mode', 'fail-on-ask', '--shell-sandbox', 'required',
    '--allow-tool', 'apply_patch', '--no-subagents', '--no-memory-auto-save',
    '--session-storage-dir', $traces, '--timeout', '45', '--max-model-requests', '3',
    '--format', 'result-json'
)
$omegaArgs = @('subagent', 'run', '--command', 'tirion', '--cwd', $worker,
    '--task', $task, '--store', $store, '--timeout-ms', '60000', '--max-depth', '1', '--json')
foreach ($arg in $childArgs) { $omegaArgs += @('--arg', $arg) }
$started = Get-Date -Format o
$raw = omega.cmd @omegaArgs
$omegaExit = $LASTEXITCODE
$ended = Get-Date -Format o
if ((Get-FileHash -LiteralPath $verifier -Algorithm SHA256).Hash -ne $verifierHash -or
    (Get-FileHash -LiteralPath $original -Algorithm SHA256).Hash -ne $brokenHash) { throw 'Protected file integrity check failed.' }
$run = ($raw -join "`n") | ConvertFrom-Json
[pscustomobject]@{ StartedAt = $started; EndedAt = $ended; OmegaExit = $omegaExit;
    WorkerExit = $run.result.exitCode; DurationMs = $run.result.durationMs; TraceEvents = $run.traceEvents }
if ($omegaExit -ne 0 -or $run.status -ne 'succeeded' -or $run.result.exitCode -ne 0 -or
    $run.result.timedOut -ne $false -or $run.result.cancelled -ne $false) { throw 'Omega worker did not complete; do not retry.' }
if ((ConvertTo-Json -InputObject @($run.result.args) -Compress) -cne (ConvertTo-Json -InputObject $childArgs -Compress)) { throw 'Receipt child arguments do not match the reviewed launch.' }
$child = $run.result.stdout | ConvertFrom-Json
if ($child.exit_code -ne 0 -or $child.exit_classification -ne 'success' -or
    $child.approval_bypass -ne $false -or $child.sandbox_degraded -ne $false -or
    $child.permissions.mode -ne 'fail-on-ask' -or $child.effective_restrictions.no_subagents -ne $true -or
    $child.provider -ne 'openai_codex') { throw 'Child receipt did not confirm expected protections and provider.' }
'Worker returned a receipt; review the diff and independently verify the repair before accepting it.'
