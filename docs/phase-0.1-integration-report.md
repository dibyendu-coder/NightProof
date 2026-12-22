# NightProof Phase 0.1 — Integration validation

**Historical verdict: NO-GO.** Phase 0.1 required Omega model-driven coding delegation. A supplied receipt showed native CLI launch of a prompt-only Tirion worker in normal PowerShell, but no repair or live model call by Omega. See the [sanitized execution record](evidence/phase-0.1/execution.md). This verdict predates the deterministic architecture and later [Phase 0.4 repair](phase-0.4-bounded-repair.md).

| Component | Verified version | Executable or runtime |
|---|---|---|
| Windows | NT 10.0.26300.0 | Windows PowerShell 5.1 |
| Node.js | v26.15.1 | `node.exe` |
| npm | 11.17.0 | `npm.cmd` |
| Git | 2.50.1.windows.1 | `git.exe` |
| Omega | 1.7.0 | `omega.cmd` |
| Tirion | 0.5.0.983+a793bae22837 | `tirion.exe` |

| Status | Phase 0.1 criteria |
|---|---|
| PASS | A01 Tirion installation; A02 Omega installation; A03 local Node compatibility; A05 headless Tirion in the supplied receipt; A06 documented native CLI mechanism; A07 intended baseline failure |
| BLOCKED | A04 live Omega OAuth invocation; A08 model-directed repair delegation; A14 complete repair evidence; A15 reproducible end-to-end repair at this phase |
| NOT TESTED | A09 worker modification; A10 independent post-repair success; A11 post-run verifier integrity; A12 unauthorized-modification audit; A13 noninteractive repair completion |

Omega's configured OAuth login was confirmed by status only. The managed-shell Tirion attempt failed to initialize workspace state (OS error 5); it did not test the provider. The native receipt was supplied by the user and not independently corroborated from a session store. The reported Omega headless `maxOutputTokens` incompatibility was not reproduced at this phase.

## Reproduce the failing baseline

From the checkout root, the independent verifier should exit `1`: two arithmetic mismatches and one passing assertion.

```powershell
Get-FileHash -Algorithm SHA256 docs/evidence/phase-0.1/verify-add.cjs
node docs/evidence/phase-0.1/verify-add.cjs docs/evidence/phase-0.1/add-broken.cjs
$LASTEXITCODE
```

The standalone headless attempt is summarized under [Workspace-local Tirion attempt](evidence/phase-0.1/execution.md#workspace-local-tirion-attempt). The [repair runbook](evidence/phase-0.1/repair-runbook.md) is historical; see Phase 0.4 for the bounded launch actually used.
