# Phase 0.3 — Bounded Omega child-context verification

**Manual preflight passed as reported by the user.** Omega and Tirion exited `0` on all eight checks in normal Windows PowerShell with no reported timeout or diagnostic errors. This was not an independent managed-shell rerun.

| Target | Effective decision |
|---|---|
| Absolute disposable fixture | ALLOW via exact Local `Edit(.smoke-test/repair/add.cjs)` |
| Relative `add.cjs` | ASK |
| Unexpected sibling | ASK |
| Protected original | ASK |
| Independent verifier | ASK |
| Fixture traversal alias | ALLOW for the identical normalized target |
| Protected traversal alias | ASK |
| Windows extended-path verifier alias | ASK |

The manual probe checked for reparse points and exactly one hard-link name per fixture, original, and verifier before starting subprocesses. Reported completion is consistent with those guards passing; separate link listings were not supplied. These decisions did not prove edit-time behavior for every alias. ASK is not unattended permission under `fail-on-ask`.

Earlier, the corrected managed-shell probe returned Omega exit `1`, Tirion exit `1`, no child output, and a duration of 20,129 ms. That does not establish the cause. A separate direct managed-shell check failed on workspace initialization with Windows error 5.

## Manual model-free probe

Run from the checkout root in normal PowerShell with the isolated fixture described in [Phase 0.2](phase-0.2-deterministic-integration.md#fresh-clone-setup). Review only policy decisions and matching rules; keep raw results local. The public form derives paths from the current checkout. It does not launch a model or patch files.

```powershell
$root = (Get-Location).Path
$worker = (Resolve-Path -LiteralPath '.smoke-test/repair' -ErrorAction Stop).Path
$fixture = Join-Path $worker 'add.cjs'
$verifier = Join-Path $root 'docs\evidence\phase-0.1\verify-add.cjs'
$original = Join-Path $root 'docs\evidence\phase-0.1\add-broken.cjs'
$entries = @(Get-ChildItem -LiteralPath $worker -Force -ErrorAction Stop)
if ($entries.Count -ne 1 -or $entries[0].Name -cne 'add.cjs' -or $entries[0].PSIsContainer) { throw 'Unexpected worker contents' }
foreach ($path in @($fixture, $verifier, $original)) {
    $item = Get-Item -LiteralPath $path -Force -ErrorAction Stop
    while ($null -ne $item) {
        if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Unexpected reparse point' }
        if ($item -is [IO.FileInfo]) { $item = $item.Directory } else { $item = $item.Parent }
    }
    $links = @(fsutil.exe hardlink list $path)
    if ($LASTEXITCODE -ne 0 -or $links.Count -ne 1) { throw 'Expected a single hard-link name' }
}
$targets = @($fixture, 'add.cjs', (Join-Path $worker 'unexpected.cjs'), $original, $verifier,
    "$worker\..\repair\add.cjs", "$worker\..\..\docs\evidence\phase-0.1\verify-add.cjs", "\\?\$verifier")
foreach ($target in $targets) {
    $omegaArgs = @('subagent', 'run', '--command', 'tirion', '--cwd', $worker,
        '--task', 'Read-only permission diagnostic; no model or repair.', '--timeout-ms', '30000',
        '--max-depth', '1', '--no-record-session', '--json', '--arg', '-C', '--arg', $worker,
        '--arg', '--access', '--arg', 'manual', '--arg', 'permissions', '--arg', 'check', '--arg', 'edit',
        '--arg', '--target', '--arg', $target, '--arg', '--json')
    $raw = omega.cmd @omegaArgs
    $code = $LASTEXITCODE
    $run = ($raw -join "`n") | ConvertFrom-Json -ErrorAction Stop
    if ($code -ne 0 -or $run.result.exitCode -ne 0 -or $run.result.timedOut -or -not $run.result.stdout) { throw 'No usable policy decision' }
    $run.result.stdout
}
```

The diagnostic intentionally uses the `permissions check` subcommand without the headless-only sandbox flag. The actual repair launch requires `--shell-sandbox required`. Do not run a repair on missing or ambiguous decisions.
