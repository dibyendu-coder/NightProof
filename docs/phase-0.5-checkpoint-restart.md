# Phase 0.5 — Omega checkpoint and restart

**Phase 0.5: GO. Phase 1 readiness: GO to start the MVP, not to claim unattended reliability.** This demo was run on Windows using the locally installed Omega v1.7.0 bundle and Node.js v26.15.1. It did not invoke a model or repair worker, change permissions, or touch Phase 0.4 evidence. Phase 1 was not started.

## Native Omega vs. NightProof

[Omega v1.7.0 Cookbook Recipe 39](https://github.com/future-agi/omega/blob/v1.7.0/examples/cookbook/39-crash-safe-workflow/index.mjs) documents the native `AgentWorkflowRunner`, the awaited `workflow.checkpointed` event, and `resume(workflow, input, { checkpoint })`. Omega executes the workflow, creates the checkpoint with completed nodes, saved outputs and the next node, and resumes from that state in a fresh process. The demo uses the installed bundle's `hub-core.mjs` exports for these APIs; the bundle filename is distribution-specific, not a public npm import path.

NightProof supplies three deterministic local tool tasks and an empty provider registry. NightProof creates a fresh disposable directory, writes Omega's checkpoint to a temporary file and renames it into place, appends an audit log, and controls the exit and fresh process launch. NightProof does not implement step skipping or reconstruct the workflow cursor. The audit verifier reads persisted effects separately and does not instantiate Omega or a provider.

## Sanitized execution evidence

Verified repeat run completed at `2026-12-22T12:13:49.857Z` in `.smoke-test/checkpoint-RkjvIZ`:

| Point | Process ID | Result |
|---|---:|---|
| First process, after `seed` | 37468 | Wrote `seed = 2`, persisted completed `input, seed` with next `double`, and exited `75` at the checkpoint. The parent found exactly one effect and no final result before restarting. |
| Fresh process, native resume | 14032 | Wrote `double = 4` and `finish = 5`, then exited `0`. |
| Audit check | — | Exactly three effects in order, `seed` once, distinct process IDs, persisted progress for all three tasks, final Omega status `succeeded`, output `{ "value": 5 }`, and an empty final next-node list. Demo command exited `0`. |

The first development run produced the same persisted outcome but the verifier incorrectly expected `completed` instead of Omega's `succeeded`. After correcting that assertion, the read-only verifier passed against the original artifacts and a fresh end-to-end run passed. `node --check` passed on the final script.

Omega emitted `OMEGA_WORKFLOW_TOOL_JOURNAL_ABSENT`. The verified stop was **after** the first completed task's checkpoint, not inside a tool or in the gap between an external side effect and its checkpoint. This is not proof of exactly-once execution for in-flight work, power-loss durability, or six-hour reliability. Before using non-repeatable effects, provide a durable tool journal or design idempotent effects. The next MVP milestone is its own end-to-end restart test and six-hour unattended run.

## Reproduce

From the NightProof root in PowerShell, first [create the ignored `.smoke-test` directory](phase-0.2-deterministic-integration.md#fresh-clone-setup) if it does not exist. Then use the same installed Omega layout:

```powershell
$core = Join-Path $env:APPDATA 'npm\node_modules\@future-agi\omega\hub-core.mjs'
node scripts/phase-0.5-checkpoint.mjs demo $core
```

The command prints the fresh `.smoke-test/checkpoint-*` directory, process IDs, exit statuses, effects and checkpoints. The first child exit `75` is intentional; the overall command must exit `0`. Pass the directory printed by your run to verify it without launching Omega. The example placeholder is not a directory shipped with the repository:

```powershell
node scripts/phase-0.5-checkpoint.mjs verify '.smoke-test/checkpoint-REPLACE_WITH_YOUR_RUN'
```
