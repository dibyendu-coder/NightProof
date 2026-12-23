# NightProof unattended watch

The watch runs real Omega 1.7.0 workflows with three deterministic roles: repository inspection, approved checks, and triage. It inspects local HEAD and staged changes, checks enrolled inputs for drift, runs approved targeted and regression checks on a pinned copy, and reports new, changed, or resolved findings. Incomplete sweeps preserve prior issue state. Repair-eligible work is deferred without blocking other checks. Synthetic Sonar findings are offline data. The watch does not invoke Tirion, edit the project, push, or access live Sonar. Approved check scripts are trusted code; the verifier is not an OS sandbox for arbitrary scripts.

## Six-hour run — only after explicit approval

From the checkout root in normal Windows PowerShell, build first, keep the machine awake and the terminal open, and don't edit the enrolled inputs or approval configuration. Choose a fresh run ID. The default schedule performs real checks immediately, about every 10 minutes, and at the six-hour boundary. The [organizer rules](https://www.wemakedevs.org/hackathons/nightshift/rules) require six uninterrupted hours. Confirm with organizers that periodic, deterministic Omega roles qualify. The program can flag a run as an evidence candidate, not confer official eligibility.

```powershell
$core = Join-Path $env:APPDATA 'npm\node_modules\@future-agi\omega\hub-core.mjs'
$run = '.nightproof/run-nightshift-01'
node dist/watch.js start --run $run --config test/fixtures/arithmetic.nightproof.json --omega-core $core --approve-checks
```

Allow slightly more than six hours for the final sweep, plus time to review and submit. Dec 23 at 17:59 IST is the mathematical cutoff, not a safe start time. Expect about 37 sweeps with two approved Node checks and two read-only Git calls each, one pinned copy, and a small JSON journal. Test budget is capped at 60 seconds per sweep, further limited by individual check timeouts. Git calls are capped at five seconds each. There are zero model requests and repair dispatches. The journal records actual watcher CPU/RSS, not estimates of subprocess CPU or tokens. Interruptions, schedule gaps and errors remain visible; a recovered run never qualifies as uninterrupted.

## Progress and evidence

From a second terminal at the checkout root, without sending commands to the watch process:

```powershell
node dist/watch.js status --run .nightproof/run-nightshift-01
node dist/watch.js evidence --run .nightproof/run-nightshift-01
```

`status` reads the last atomic snapshot, not a heartbeat between sweeps. `evidence` exports the UTC and monotonic timeline, outcomes, native checkpoints, errors/recovery, and usage without raw output, prompts, file paths, or process IDs. Review the export before submission. Keep the raw `.nightproof` directory private. Never submit a short validation run or recovery run as the qualifying shift.

## Pull the plug — isolated validation only

```powershell
node --test --test-name-pattern='hard-killed watch' test/watch.test.mjs
```

The test uses a slow **test-only** verifier so the interruption can be reproduced. It starts a real Omega watch, waits until inspection is checkpointed and a check has begun, hard-kills only its spawned watcher, then starts a fresh process from that durable checkpoint. It verifies completed inspection is not repeated and the uncheckpointed read-only check can replay. It is not a graceful pause, process-tree containment test, or exactly-once guarantee. Capture the actual test in the demo, not a reenactment presented as the qualifying shift.

For manual recovery on a **separate** run, confirm the watcher and any checks are stopped, then use `node dist/watch.js resume --run <same-run> --config <same-config> --omega-core <same-core> --approve-checks --recover-pid <stopped-pid>`. Do not override a live lease. Resumed elapsed time starts from the last saved value and excludes downtime.

## Validation and submission status

Build and typecheck passed, and the complete suite passed 11 tests. The real Omega interruption test confirmed one completed inspection across process restart and an uncheckpointed check replay. The separate short recurring watch test also passed; neither result is six-hour evidence.

SonarQube Cloud's read-only assignment lookup returned `Sonar way` (default), and the explicit `main` status lookup returned `NONE` with no gate conditions, not `OK`. Neither the current branch result nor the organizer's acceptance of that gate is verified as passing. See SonarSource's [assignment lookup](https://api-docs.sonarsource.com/content/cloud/v1/openapi/apiqualitygates/api_qualitygates_get_by_project) and [branch status lookup](https://api-docs.sonarsource.com/content/cloud/v1/openapi/apiqualitygates/api_qualitygates_project_status). No gate setting was changed.

## Publish and verify the gate

- Review the staged tree and history for secrets before publication. The README and MIT license are local until published.
- In the [NightProof SonarQube Cloud project](https://sonarcloud.io/project/overview?id=dibyendu-coder_NightProof), read the assigned gate and its conditions without editing them. Compare them to the organizer-prescribed gate; do not assume the default gate qualifies. Select `main`, verify its completed analysis matches the submitted Git revision, and capture its `Passed` status and project link. A ratings snapshot, stale analysis, or synthetic fixture is not gate evidence. Use the owner’s signed-in view if the assignment is private; never share tokens. See the [SonarQube Cloud GitHub guide](https://docs.sonarsource.com/sonarqube-cloud/getting-started/github).
- Record up to three minutes showing Tirion building the project, Omega performing actual work, the real pull-the-plug recovery, and the saved six-hour handover once it exists. Submit the public repository, passing project link, genuine sanitized run log, video, and organizer feedback form.
