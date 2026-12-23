# Phase 4.4 — isolated recovery and coverage evidence

The Windows file-sharing probe held the destination open without delete sharing. Node's actual rename returned `EPERM` with `syscall=rename`. The earlier failed recovery journal retained a stranded `check_started` snapshot, but did not record its original OS error. The replacement retries Windows `EPERM` with the same fsynced temporary file at most four times (185 ms total delay). Exhaustion and other errors leave the previous journal in place; there is no delete-and-rewrite fallback.

| Validation run | Actual interruption | Resumed native checkpoint | Result |
|---|---|---|---|
| `run-watch-test-bf413ccc` | `SIGKILL` | `watch_check`, fresh process | finished, zero error cycles |
| `run-watch-test-6d650970` | `SIGKILL` | `watch_check`, fresh process | finished, zero error cycles |
| `run-watch-test-f1f0d514` | `SIGKILL` | `watch_check`, fresh process | finished, zero error cycles |
| `run-watch-test-be73d5a7` (coverage suite) | `SIGKILL` | `watch_check`, fresh process | finished, zero error cycles |

Each test verified one completed inspection, two starts of the interrupted read-only check, and one successful check return. It did not claim exactly-once effects. The raw journals remain private in the isolated checkout's ignored `.nightproof/` directory. These short tests are not evidence for the separate six-hour monitoring requirement.

The isolated typecheck, build and coverage workflow passed. The suite reported 23 passed, zero failed or skipped. c8 measured 88.07% overall lines and statements, 78.94% branches, and 94.94% functions. The LCOV validator confirmed all 11 expected source records and coverage hits in both CLI entrypoints. This is local coverage across the configured scope, not SonarQube new-code coverage or a passing gate.

For a fresh demo, build first and run from the isolated checkout in PowerShell:

```powershell
$env:NIGHTPROOF_OMEGA_CORE = Join-Path $env:APPDATA 'npm\node_modules\@future-agi\omega\hub-core.mjs'
node --test --test-name-pattern 'hard-killed watch' test/watch.test.mjs
```

Record the successful test, including its diagnostic line with the new run ID, observed termination signal, checkpoint, and outcome. No live worker was dispatched.
