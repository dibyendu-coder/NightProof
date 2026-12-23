# Phase 1 — Core local MVP

**GO for the controlled Phase 1 MVP.** The deterministic core and CLI passed with installed Omega, and a separately authorized live run accepted a verified Tirion repair. The earlier rejected live run remains separate evidence; it was not retried.

## Verified

- Phase 1 closeout on Windows: `npm.cmd run build`, `npm.cmd run typecheck`, and `npm.cmd test` all passed; the complete suite reported 9 passed, 0 failed, 0 skipped. It used deterministic simulated workers and the Omega workflow integration; it did not dispatch a live worker.
- Simulated valid repair: failing targeted check became passing; regression passed; original source remained unchanged. An expected-hash candidate with incorrect arithmetic failed independent verification. Unexpected files and protected verifier edits were rejected before candidate execution.
- Simulated timeout, auth failure and missing worker produced rejected outcomes. No real failure was induced and no model quota was used.
- An Omega checkpoint after the first repaired task was persisted; CLI restart in a fresh process resumed and completed the run, and repeating resume did not redispatch the completed task. These tests do not establish exactly-once behavior after a hard crash.
- Synthetic Sonar fixture normalized, unsupported findings stayed blocked, and deterministic priority, dependency cycles, and report generation were tested. No authenticated SonarQube request, CI configuration, or analysis setting change.
- Separate `run-phase1-live` preparation exited `75` at the approval gate. Status showed native next node `repair_0`, no outcomes, and the exact fixture target `.nightproof/run-phase1-live/candidate-0/add.cjs`. No worker was launched.

## Authorized live attempt — `run-phase1-live`

- The operator confirmed all 11 model-free child-context policy checks and probe exit `0`. The built adapter was checked for the exact target, required sandbox, `fail-on-ask`, `apply_patch` only, no child agents, 45-second Tirion cap and three model requests.
- Omega resumed at `repair_0` and persisted its finished checkpoint. The application exited `0`, which means the workflow finished reporting, **not** that repair passed. The sanitized receipt records one attempt, `permission` classification, Omega exit `1`, Tirion exit `1`, and worker duration 37,876 ms. The exact failing permission is not established from the sanitized receipt; no Tirion session directory was present among the attempt artifacts.
- Independent pre-repair targeted check failed (exit `1`); the regression check passed (exit `0`). The worker failure prevented post-repair test execution. No repair was accepted, and there was no retry.
- An independent post-attempt inventory and SHA-256 check found only the three enrolled candidate files. Candidate `add.cjs`, both candidate check files, and all three protected originals matched the saved baseline. Raw artifacts are private; the CLI generated `report.json` and `report.md` under the ignored run directory. Active run time was 43,739 ms.

## Model-free startup follow-up

The operator reported successful storage diagnostics in normal Windows PowerShell, both directly and through the Omega child: both Tirion processes exited `0`, Doctor reported `ok=true` and zero failures, `state_store` and `session_store` were `ok`, and the session roots matched. Omega exited `0` and forwarded the expected arguments. Neither context reported access denied. The sole `session_paths` warning was one session still marked running after 24 hours, not a storage write failure. The old session was left alone.

This is a **storage-startup pass only**. The earlier Phase 1.2 diagnostic incorrectly required zero warnings. The corrected gate requires successful process exits, valid report/forwarding, zero failures, and one `ok` result for each store check. Accept `session_paths=ok` or the specifically confirmed stale-running-session warning without a write failure; missing, duplicate, failed, or unclassified results remain blockers. This does not verify the headless worker or provider login.

## Successful live attempt — `run-phase1-live-02`

- Preparation exited `75` before dispatch, at native next node `repair_0`. The operator reported all 12 model-free child policy checks passed with exit `0`, including non-Allow on the previous failed candidate. The Local TOML syntax error was corrected before dispatch. The probe accepts omitted Omega session status only for its unrecorded diagnostic receipts; child exit, argument, timeout, cancellation and policy checks still gate success. The recorded live-worker checks were unchanged.
- One operator-run live attempt resumed the checkpoint and finished. Omega and Tirion exited `0`; `simulation=false`, one attempt, accepted. Targeted verification went from fail (`1`) to pass (`0`); regression passed before and after (`0`). The synthetic SonarQube finding was blocked with zero attempts. Active workflow time was 24,238 ms, including a 20,738 ms live worker.
- The independent closeout audit matched every enrolled original to both saved baselines, both protected copies to their baselines, and the candidate's exact reconstructed bytes to the preapproved hash. The candidate held only the three enrolled files. See the [sanitized submission evidence](phase-1-live-evidence.md).

## Demo and next gate

Both live runs are finished. Preserve them without retrying. For the demo, show the saved live report and one-line repair alongside the independent before/after results, then show native pause/resume in a fresh, explicitly labeled simulated run. See [CLI usage](cli-usage.md) and [architecture](architecture.md). No new live call, dashboard, authenticated SonarQube retrieval, or six-hour run is needed for that demo.

**Phase 2 entry, only after separate approval:** the controlled live MVP gate is met. Before claiming unattended readiness, verify process-tree and interruption behavior for real tools, test model-free recovery with in-flight work, and separately authorize and conduct the six-hour run. Exactly-once execution remains unproven.
