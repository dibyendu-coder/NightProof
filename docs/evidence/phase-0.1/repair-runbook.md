# Phase 0.1 repair runbook — not approved or executed

Run from the NightProof repository root. This proposes an **Omega native CLI launch**, not a model-driven Omega workflow. A successful run would test a delegated worker making the repair, not that an Omega model chose and dispatched it. The reported `maxOutputTokens` incompatibility still blocks verification of that separate parent-model path. Do not execute the repair block until the user approves it and the write-scope preflight is satisfied.

## Read-only preflight

```powershell
$root = (Get-Location).Path
$worker = (Resolve-Path '.smoke-test/repair').Path
$evidence = (Resolve-Path 'docs/evidence/phase-0.1').Path
$fixture = Join-Path $worker 'add.cjs'
$original = Join-Path $evidence 'add-broken.cjs'
$verifier = Join-Path $evidence 'verify-add.cjs'
$verifierHash = '1A21E2E3C97895CA0506872CB0CF3A33849439C08A3E8EACC7AFB1D1397FF90B'
$brokenHash = '3287C2099845184D0CB7949A08E88A646E51520FB82BB346CC71DC39850B751E'
if ((Get-FileHash -LiteralPath $verifier -Algorithm SHA256).Hash -ne $verifierHash) { throw 'Verifier hash mismatch' }
foreach ($file in @($original, $fixture)) {
    if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $brokenHash) { throw "Unexpected starting bytes: $file" }
}
$entries = @(Get-ChildItem -LiteralPath $worker -Force)
if ($entries.Count -ne 1 -or $entries[0].Name -ne 'add.cjs' -or $entries[0].PSIsContainer -or ($entries[0].Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Unexpected worker contents' }
node $verifier $fixture
if ($LASTEXITCODE -ne 1) { throw 'Expected arithmetic baseline failure (exit 1)' }
if (Test-Path -LiteralPath (Join-Path $evidence 'repair-omega-sessions.json')) { throw 'Choose a fresh supervisor store before running' }
if (Test-Path -LiteralPath (Join-Path $evidence 'repair-tirion-sessions')) { throw 'Choose a fresh worker trace directory before running' }
Push-Location -LiteralPath $worker
try {
    tirion --access manual permissions check edit --target 'add.cjs'
    tirion --access manual permissions check edit --target 'unexpected.cjs'
    tirion --access manual permissions check edit --target $verifier
    tirion --access manual permissions check edit --target $original
} finally {
    Pop-Location
}
git status --short --untracked-files=all
```

Read the printed decisions; exit zero alone is not an allow. Minimum model-facing capability: `apply_patch` only, with an effective exact `Edit` allow for the resolved `add.cjs` and no effective Allow on any other edit target. No read tool is required because the task supplies the original line; no shell, network tool, external tool, subagent, or general write tool should be exposed. Use `manual` plus `fail-on-ask`, not `workspace` or unattended approval. `--allow-tool apply_patch` filters tool names, **not file paths**. `--shell-sandbox required` is the shell posture, **not** proof that the native patch tool is confined to the cwd. No exact allow rule or write grant was installed. Confirm the policy remains one-file under the actual Omega child configuration, including inherited Git-root rules, absolute and relative paths, and link handling. The sample checks are necessary, not proof of universal confinement. If a broader edit is allowed, or the required file is not already and narrowly allowed, stop. Do not add a broad rule, change global settings, or weaken confinement. Keep the canonical verifier inaccessible for writes, and treat supervisor and session logs outside the repair directory as the only planned infrastructure writes. Do not proceed if the child needs to create directories outside NightProof.

## Proposed native command — requires approval

The separate `--arg` values follow the installed Omega help form. The official [Recipe 52 source at v1.0.1](https://github.com/future-agi/omega/blob/v1.0.1/examples/cookbook/52-supervise-cli-subagents/index.mjs) demonstrates `--arg` followed by an option-looking child value. The exact invocation has not been independently replayed on the installed Omega v1.7.0; the supplied receipt shows child argv, not the outer Omega invocation. If the installed parser rejects it, stop rather than guessing a new flag. Child wall-clock limit: 45 seconds; child model-request cap: 3; no automatic command retry. The earlier native receipt reported an outer supervisor budget of 120 seconds; installed subagent help did not establish an outer timeout flag.

```powershell
$task = 'Modify only add.cjs with apply_patch. Replace the existing line exports.add = (a, b) => a - b; with an implementation that returns the sum of a and b. Do not read or change any other file, run commands, or spawn agents. Stop after the patch.'
$omegaArgs = @(
    'subagent', 'run', '--command', 'tirion', '--task', $task,
    '--cwd', $worker, '--store', (Join-Path $evidence 'repair-omega-sessions.json'),
    '--arg', '--prompt', '--arg', '-',
    '--arg', '--access', '--arg', 'manual',
    '--arg', '--prompt-permission-mode', '--arg', 'fail-on-ask',
    '--arg', '--shell-sandbox', '--arg', 'required',
    '--arg', '--allow-tool', '--arg', 'apply_patch',
    '--arg', '--no-subagents', '--arg', '--no-memory-auto-save',
    '--arg', '--session-storage-dir', '--arg', (Join-Path $evidence 'repair-tirion-sessions'),
    '--arg', '--max-model-requests', '--arg', '3',
    '--arg', '--timeout', '--arg', '45', '--arg', '--format', '--arg', 'result-json', '--json'
)
$receipt = omega.cmd @omegaArgs
$omegaExit = $LASTEXITCODE
if ($omegaExit -ne 0) { throw "Omega exited $omegaExit" }
$run = ($receipt -join "`n") | ConvertFrom-Json -ErrorAction Stop
$child = $run.result.stdout | ConvertFrom-Json -ErrorAction Stop
if ($run.status -ne 'succeeded' -or $run.result.exitCode -ne 0 -or $run.result.timedOut -or $run.result.cancelled -or $child.exit_classification -ne 'success' -or $child.sandbox_degraded -or $child.approval_bypass) { throw 'Delegation failed or returned an unsafe outcome' }
```

Check the returned argv, workspace, actual permission mode, tool calls and trace before accepting this receipt. Review raw logs locally; publish only sanitized command, timestamps, exit codes, trace summary and diff. Never copy auth data or the full session store into public evidence.

## Independent verification after approved execution

Before executing the worker, preserve a trusted pre-run inventory (paths and hashes for in-scope project files, including ignored files, excluding secrets and Git internals). Afterward compare it with the same inventory, allowing only the fixture change and the predeclared supervisor/trace paths. `git status` alone cannot catch changed bytes in already-untracked files. If scope cannot be audited, leave A12 unverified.

```powershell
if ((Get-FileHash -LiteralPath $verifier -Algorithm SHA256).Hash -ne $verifierHash) { throw 'Verifier changed' }
if ((Get-FileHash -LiteralPath $original -Algorithm SHA256).Hash -ne $brokenHash) { throw 'Original fixture changed' }
if ((Get-FileHash -LiteralPath $fixture -Algorithm SHA256).Hash -eq $brokenHash) { throw 'Worker did not modify the fixture' }
$entries = @(Get-ChildItem -LiteralPath $worker -Force)
if ($entries.Count -ne 1 -or $entries[0].Name -ne 'add.cjs' -or $entries[0].PSIsContainer -or ($entries[0].Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Unexpected worker contents' }
git diff --no-index -- $original $fixture
if ($LASTEXITCODE -ne 1) { throw 'Expected a real repair diff' }
```

Review the diff **before** running Node: the canonical verifier loads the candidate as executable JavaScript. Proceed only for the expected arithmetic-only change, with no new imports or other code. Then run:

```powershell
node $verifier $fixture
if ($LASTEXITCODE -ne 0) { throw 'Independent repair test failed' }
Get-FileHash -Algorithm SHA256 -LiteralPath $verifier,$original,$fixture
git status --short --untracked-files=all
```

Require all three assertions, the original verifier hash, an audited write scope and evidence that the worker, not the supervisor, made the edit. Even then, a native CLI repair does not resolve the autonomous parent-model criterion.
