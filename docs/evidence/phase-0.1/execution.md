# Phase 0.1 sanitized execution record

Public summary of observed commands and supplied receipts. Host paths, private identifiers, and account/runtime metadata are omitted.

| Check | Exit | Result |
|---|---:|---|
| `node --version`, `npm.cmd --version`, `git --version` | 0 each | Node v26.15.1; npm 11.17.0; Git 2.50.1.windows.1 |
| `omega.cmd --version`, `omega.cmd --help` | 0 each | Omega 1.7.0; native `subagent run` available |
| `tirion --version`, `tirion --help` | 0 each | Tirion 0.5.0.983+a793bae22837; headless options available |
| `node docs/evidence/phase-0.1/verify-add.cjs docs/evidence/phase-0.1/add-broken.cjs` | 1 | Actual results: `-1`, `-5`, `0`; only the zero case passed |
| `omega.cmd auth status` | 0 | OpenAI OAuth configured; no live Omega model call verified |

The canonical verifier SHA-256 was `1A21E2E3C97895CA0506872CB0CF3A33849439C08A3E8EACC7AFB1D1397FF90B`; the original and disposable broken fixtures both measured `3287C2099845184D0CB7949A08E88A646E51520FB82BB346CC71DC39850B751E`. The disposable copy also failed as expected with Node exit `1`.

## Workspace-local Tirion attempt

The managed-shell launch used `--prompt-permission-mode fail-on-ask --timeout 45 --format result-json` with workspace-local session storage. It exited `1` after about 34.85 seconds with zero model steps and no tool calls. Windows rejected initialization of Tirion workspace state (OS error 5); the attempt did not test network access or provider authentication.

## Native Omega CLI launch (user-supplied receipt)

A separate normal-PowerShell prompt-only run reported exit `0`, 5.372 seconds, the expected `NIGHTPROOF_DELEGATION_OK` response, one accepted Tirion model request, no tool calls, no timeout or cancellation, and no reported approval bypass or sandbox degradation. The receipt was checked for internal consistency, not independently corroborated from an Omega session store. The child used a literal prompt, so this was not an isolated stdin-forwarding test or a repair. It was not a model call by Omega itself.

Installed help documents Omega `subagent run --task` forwarding to child stdin and Tirion `--prompt -` reading it. `omega agents run` explicitly excludes shell and delegation. The [event organizer](https://www.wemakedevs.org/hackathons/nightshift) points to [Omega Cookbook Recipe 52](https://github.com/future-agi/omega/blob/v1.0.1/examples/cookbook/52-supervise-cli-subagents/index.mjs), which documents native subprocess supervision using a stand-in worker and no model. The separately reported Omega headless `maxOutputTokens` incompatibility was not reproduced here.
