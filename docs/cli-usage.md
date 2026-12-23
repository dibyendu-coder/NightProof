# NightProof CLI

Run from the NightProof checkout with Node 22.18+ and the trusted installed Omega 1.7.0 bundle. The following PowerShell commands do not invoke a model:

```powershell
npm.cmd ci --ignore-scripts
npm.cmd run typecheck
npm.cmd test
$core = Join-Path $env:APPDATA 'npm\node_modules\@future-agi\omega\hub-core.mjs'
$config = 'test/fixtures/arithmetic.nightproof.json'
node dist/cli.js help
node dist/cli.js scan --config $config --approve-checks
node dist/cli.js plan --config $config --approve-checks
node dist/cli.js start --config $config --run .nightproof/run-demo --omega-core $core --approve-checks --simulate success --stop-after repair_0
node dist/cli.js status --run .nightproof/run-demo
node dist/cli.js resume --config $config --run .nightproof/run-demo --omega-core $core --approve-checks --simulate success
node dist/cli.js report --run .nightproof/run-demo
node dist/cli.js report --run .nightproof/run-demo --json
```

The controlled `start` exits `75` after persisting the first repair checkpoint; `resume` runs in a fresh process and exits `0`. Use a fresh run name each time. Set `NIGHTPROOF_OMEGA_CORE` for tests if the installation layout differs. Test modes are simulated, including timeout and auth errors; do not infer real error-path compatibility from them.

`node dist/cli.js init --config <new-config.json> --project <directory>` creates an empty template without running code. Project paths are relative to the config file unless absolute. Enroll only reviewed files. `checks` names a source (`test`, `typecheck`, `lint`, `build`), a trusted JS entrypoint with its literal arguments, an expected defect exit code (default `1`), and a timeout. Attribute failures to enrolled files. `repairs` provides an exact target, instruction, trusted post-edit SHA-256, dependencies and scope/risk classifications. `regressions` specifies approved check IDs. See the fixture config for a runnable example. For the fixture, preserve LF bytes; do not change the approved hash to accept an unreviewed candidate.

## Completed Phase 1 live runs — read only

Both live runs are finished; do not resume them. `run-phase1-live` is the initial rejected attempt. `run-phase1-live-02` is the accepted one-attempt repair. From the checkout that retains the private run artifacts, inspect them without launching a model:

```powershell
node dist/cli.js status --run .nightproof/run-phase1-live-02
node dist/cli.js report --run .nightproof/run-phase1-live-02 --json
```

For fresh clones or a public demo, use the [sanitized evidence](phase-1-live-evidence.md) instead of distributing private run directories or raw logs. Use the simulated walkthrough above to demonstrate pause and fresh-process resume without another live dispatch.

For future separately approved live runs, preparation uses `start` without `--simulate`, `--live-target`, or `--stop-after`. Before dispatch, require a fresh candidate paused at `repair_0`, an exact candidate-only Local Edit allow, Ask or Deny on protected and unexpected targets and their tested aliases, and unchanged baselines. [`scripts/phase-1-live-preflight.cjs`](../scripts/phase-1-live-preflight.cjs) is deliberately pinned to the historical `run-phase1-live-02`; it is not a preflight for other candidates. `--live-target` asserts operator approval for the exact prepared target; it does not grant permission. The live launcher still requires sandbox, fail-on-ask, `apply_patch` only, no child agents, a 45-second Tirion cap, at most three model requests, and one dispatch without automatic retry.
