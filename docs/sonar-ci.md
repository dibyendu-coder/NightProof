# Coverage and SonarQube CI

Run these commands from the root of your isolated development checkout, where `package.json` and `sonar-project.properties` are located, and only after approval. Use Node 22.18 or later. The [Omega installation documentation](https://docs.futureagi.com/docs/omega/get-started/installation/) documents the npm distribution; NightProof’s adapter requires version 1.7.0 and CI checks that its `hub-core.mjs` exists. No AI credentials are needed by these deterministic integration tests.

```powershell
$env:NIGHTPROOF_OMEGA_CORE = Join-Path $env:APPDATA 'npm\node_modules\@future-agi\omega\hub-core.mjs'
if (!(Test-Path -LiteralPath $env:NIGHTPROOF_OMEGA_CORE -PathType Leaf)) { throw 'Set the trusted Omega 1.7.0 bundle path' }
npm.cmd ci --ignore-scripts
if ($LASTEXITCODE -ne 0) { throw 'Dependency install failed' }
npm.cmd run typecheck
if ($LASTEXITCODE -ne 0) { throw 'Typecheck failed' }
npm.cmd run coverage
if ($LASTEXITCODE -ne 0) { throw 'Coverage run or LCOV validation failed' }
```

`coverage` builds with TypeScript source maps and runs the compiled suite under [c8](https://github.com/bcoe/c8). It fetches the specified c8 release through `npm exec` if not cached; it does not change the project dependency lockfile. c8 aggregates V8 reports from the test runner and normally exiting Node subprocesses that inherit `NODE_V8_COVERAGE`. The production worker and approved verifier environments are unchanged. A hard-killed child may not flush coverage. The suite also runs separate normally completing commands. The worker receipt tests use a synthetic Node fixture, not a live worker.

The report includes all TypeScript in `src/` and executable JavaScript in `scripts/`, including unexecuted files. `npm run coverage:validate` checks the LCOV source inventory and requires recorded execution for both TypeScript CLI entrypoints. It does not rewrite coverage or enforce a local substitute for Sonar’s new-code metric.

The GitHub workflow tests on Windows with full Git history. Only a trusted push to `main` runs the [official SonarSource scan action](https://github.com/SonarSource/sonarqube-scan-action/releases); pull requests never receive the scanner token. Before publishing, confirm the project/organization identifiers, configure a project-scoped `SONAR_TOKEN` in GitHub Secrets, and have the authorized project owner switch from automatic to CI analysis so [SonarQube Cloud can import LCOV](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/test-coverage/javascript-typescript-test-coverage). Do not change Sonar way, its thresholds, the new-code definition, or the status of hotspots to work around a failure. Check the actual conditions and gate result for the submitted commit; local coverage is not gate evidence.
