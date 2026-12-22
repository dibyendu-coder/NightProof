# Phase 0.2 — Deterministic Omega integration

**Historical verdict: NO-GO for live repair.** Omega v1.7.0 is the deterministic coordinator; Tirion alone supplies model-backed coding. This architecture does not depend on the reported Omega headless `maxOutputTokens` limitation. No live repair ran during this phase.

The disposable fixture matched the original broken fixture; the protected verifier hash matched its baseline. A managed-shell `tirion permissions check` could not initialize its workspace state (Windows error 5). It returned no effective edit decisions. Later normal-PowerShell results supplied by the user showed:

| Target | Decision |
|---|---|
| Absolute path to `.smoke-test/repair/add.cjs` | ALLOW via exact Local `Edit(.smoke-test/repair/add.cjs)` |
| Relative `add.cjs`, unexpected sibling, original fixture, verifier | ASK |

These checks did not establish the Omega child's effective policy: Omega starts the child with a minimal environment. See [Phase 0.3](phase-0.3-child-context-verification.md) for that child-context check.

## Exact proposed native repair command — do not run yet

The historical Phase 0.2 proposal was superseded by the bounded [Phase 0.4 launcher](phase-0.4-bounded-repair.md). `apply_patch`-only limits tool selection, not edited paths. The exact Local rule and child-context preflight remain mandatory; `fail-on-ask` cannot authorize an otherwise unapproved edit. Do not broaden permissions or disable the sandbox.

## Fresh-clone setup

For a fresh Windows clone, use `git -c core.autocrlf=false clone <repository-url>` to preserve the LF bytes required by the repair launcher's SHA-256 checks. Do not bypass those checks if the working-copy hashes differ. From the checkout root in PowerShell, create the ignored work directory for the [model-free checkpoint demo](phase-0.5-checkpoint-restart.md):

```powershell
New-Item -ItemType Directory -Path '.smoke-test' -ErrorAction Stop | Out-Null
```

Run that line only if the directory does not exist. The checkpoint script creates a fresh child directory there. For a separately approved future repair, prepare an isolated `.smoke-test/repair` containing only a byte-identical `add.cjs` copied from the public broken fixture. Verify the exact Local rule in the Omega child before dispatch; a clone does not inherit historical permissions or session state.

## Restart scope

[Recipe 52](https://github.com/future-agi/omega/blob/v1.0.1/examples/cookbook/52-supervise-cli-subagents/index.mjs) documents native CLI/stdin supervision and a separate mailbox recovery pattern. Installed `omega workers recovery-plan --help` exited `0`; that was not a running checkpoint. [Phase 0.5](phase-0.5-checkpoint-restart.md) separately demonstrates model-free workflow resume at a completed-task boundary, not recovery of an in-flight repair.
