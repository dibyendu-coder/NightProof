# NightProof architecture

NightProof Phase 1 is a local maintenance CLI. It reads an explicitly approved configuration, enrolls named regular single-link files, runs trusted Node check entry points on copies, prioritizes attributed failures, and produces a repair plan. It never applies a candidate back to the source project.

| Responsibility | Owner |
|---|---|
| Tool registry, sequential workflow graph, completed-step checkpoints and fresh-process `resume` | Native Omega `AgentWorkflowRunner`, using the installed 1.7.0 bundle and an empty provider registry |
| Subprocess launch, timeout and child result | Native Omega `subagent run`, using the installed CLI launcher via Node without a shell |
| AI repair, only after the separate approval gate | Tirion using its existing OpenAI subscription; no Omega model call |
| Check approval, exact target, file inventory, expected repair hash, independent checks, one-attempt journal, atomic state files and reports | NightProof |

Omega runs discovery, prioritization/planning, ordered repair slots and the report stage. Repair slots handle eligibility, dependencies, pre-repair intent, dispatch, verification and outcome persistence. NightProof writes the native checkpoint and a small application journal; if a recorded dispatch has no outcome on resume, the task is blocked rather than redispatched. Controlled stops exit `75` after releasing the active-run lock. If a hard crash leaves an active lock, confirm the recorded process and any worker are stopped before an operator clears the stale lock or abandons the run. This is not an exactly-once guarantee, an in-flight tool journal, or a system-wide process-tree containment guarantee.

## Safety model

- Treat the config, Omega installation, enrolled project/check scripts, and expected repaired bytes as trusted inputs. The verifier runs reviewed Node scripts under a reduced environment; it is **not** an OS sandbox for untrusted code. No project package script or discovered command is executed. Do not enroll secrets. Scope does not extend to detecting edits to unenrolled project files.
- Each task works in a new candidate directory with its own inventory. Reject changes to protected files, extra paths, deleted files, link aliases, no-op repairs, and bytes that do not match the preapproved candidate hash. Only after this check does Node execute the candidate via the enrolled verifier. Check targeted and regression outcomes and recheck inventories afterward. Accepted task artifacts are available locally; applied only to subsequent copies within the run, never back to the source project.
- A live run prepares its path without invoking either model. Before approving that exact path, repeat the Phase 0 child-context policy checks **for that new scope** in the same launch context; other check results are not transferable. `apply_patch`-only filters tool names, not file paths. The operator must establish the exact Local allow and exclude broader edit allows. NightProof does not create or change policy rules. Keep `--shell-sandbox required`, manual access, `fail-on-ask`, no subagents, at most three model requests, up to 45 seconds per Tirion worker, one live dispatch per run, and no automatic retries. If any preflight fails, keep the run paused. The approval flag records the exact prepared target, not a machine-verifiable proof of global policy.
- Rejected candidates are quarantined: never reused or applied, and left in the private ignored run directory for diagnosis rather than deleted. Worker logs and stores are private. Reports persist fixed receipt fields, not raw subprocess output, credentials or prompts.
- Offline SonarQube normalization accepts bounded representative legacy `/api/issues/search` fields (`issues`, `key`, `rule`, `severity`, `component`, `message`, optional `line`). Imported findings are blocked until an approved verification mechanism exists. `FutureSonarRetrieval` is interface-only; no authenticated issue retrieval is implemented. The separate [coverage and CI workflow](sonar-ci.md) submits analysis, not issue data to the watch.

## Verified Phase 1 execution

In `run-phase1-live-02`, native Omega resumed the persisted checkpoint at `repair_0`, used `subagent run` for one live Tirion subprocess, and completed its workflow. Both process exits were `0`. NightProof independently enforced the approved bytes and inventory, ran targeted and regression verification, and accepted the isolated candidate. A separate closeout audit confirmed the unchanged originals and protected copies. The active workflow took 24,238 ms; the worker took 20,738 ms. The imported synthetic SonarQube finding was blocked with zero attempts. See the [sanitized evidence](phase-1-live-evidence.md) for the recorded results and hash audit.

This verifies native orchestration and the application acceptance gate on one controlled live run. It does not demonstrate that in-flight external calls can be replayed exactly once, that live SonarQube retrieval works, or that the system can run unattended for six hours.

## Unattended monitoring and interruption recovery

The [Phase 2 watch](phase-2-watch.md) runs a separate model-free Omega workflow for each sweep. The interruption test demonstrates that a checkpointed inspection step is not repeated after restart, while an uncheckpointed read-only check can replay. It does not demonstrate recovery of an in-flight live repair or exactly-once side effects. A resumed run is not qualifying uninterrupted evidence.

## MVP boundaries

Hash-pinned repairs suit controlled, reviewed defects, not arbitrary candidate code. Verification checks must use a trusted JavaScript entrypoint with enrolled inputs; complex projects and language tools need reviewed wrappers and additional isolation. Explicit project copies are necessary but do not sandbox verification. Builds and tests are bounded by configured timeouts and the persisted active-runtime budget, excluding approval waits. Retain independent evidence before expanding beyond controlled fixtures.
