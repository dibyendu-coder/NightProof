# NightProof

NightProof is a local maintenance agent built with **Tirion** for WeMakeDevs Night Shift. **Omega** runs the workflow and saves its checkpoints. The daytime CLI can delegate a single, explicitly approved repair to Tirion and independently verify it. The unattended watch keeps inspecting the repository, running approved checks on pinned copies, and triaging changes without making unapproved edits or spending model quota.

## Start here

Use Windows PowerShell, Node.js 22.18+, Git, and a trusted installation of `@future-agi/omega` 1.7.0. A configured Tirion is needed only for separately approved live repairs.

```powershell
npm install -g @future-agi/omega@1.7.0
npm.cmd ci --ignore-scripts
npm.cmd run build
npm.cmd run typecheck
# If Omega is not in the default Windows npm global directory, point to its installed bundle:
# $env:NIGHTPROOF_OMEGA_CORE = 'C:\path\to\@future-agi\omega\hub-core.mjs'
npm.cmd test
```

The default test lookup is `$env:APPDATA\npm\node_modules\@future-agi\omega\hub-core.mjs`. See [coverage and CI](docs/sonar-ci.md) for the pinned CI setup and the difference between local coverage and a passing SonarQube gate.

- [Unattended watch, progress, and recovery](docs/phase-2-watch.md)
- [Phase 1 CLI guide](docs/cli-usage.md) and [architecture](docs/architecture.md)
- [Verified single live repair](docs/phase-1-live-evidence.md), sanitized for public review

Only run enrolled checks you trust. Keep raw journals, worker receipts, credentials, and `.nightproof` out of Git. Sonar issue import is offline; a passing quality gate on the submitted `main` revision must be verified separately. A resumed watch is recovery evidence, not proof of an uninterrupted six-hour shift.

[MIT License](LICENSE)
