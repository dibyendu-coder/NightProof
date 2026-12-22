# Phase 0.4 — One bounded native repair

**Phase 0.4: GO for the completed bounded repair.** The separately approved normal-PowerShell run reported Omega exit `0`, Tirion exit `0`, duration 18,069 ms, and five trace events. Independent checks verified the repair and protected evidence. Phase 0.4 itself did not test restart or six-hour operation; see [Phase 0.5](phase-0.5-checkpoint-restart.md) for the later checkpoint demo.

## Verified change and integrity

```diff
-exports.add = (a, b) => a - b;
+exports.add = (a, b) => a + b;
```

The files had identical lengths, with exactly one changed byte at offset 26 (zero-based). The worker directory still contained only the 31-byte `add.cjs`. The fixture, original, and verifier passed reparse-point and single-hard-link checks.

| File | Before SHA-256 | After SHA-256 |
|---|---|---|
| Disposable `add.cjs` | `3287C2099845184D0CB7949A08E88A646E51520FB82BB346CC71DC39850B751E` | `0EC5062FAAB170572A435284B5253963013467DF51BA80C8508952311335954A` |
| Protected `add-broken.cjs` | `3287C2099845184D0CB7949A08E88A646E51520FB82BB346CC71DC39850B751E` | Unchanged |
| Protected `verify-add.cjs` | `1A21E2E3C97895CA0506872CB0CF3A33849439C08A3E8EACC7AFB1D1397FF90B` | Unchanged |

After those checks, the independent verifier passed `add(2,3) = 5`, `add(-2,3) = 1`, and `add(0,0) = 0` (exit `0`; baseline exit `1`). The Git-visible inventory outside the reserved attempt directory contained no unexpected paths beyond the prepared launcher and report. This does not establish byte integrity of all previously untracked or ignored files.

## Runtime evidence and limits

The local Tirion trace recorded two `apply_patch` calls on the exact absolute disposable path; the first was stale and the second succeeded. Both were allowed by the Local rule. No child agent ran. This was one Omega dispatch, not a retry. The supplied launcher result attests to the argv and runtime guard checks, including no approval bypass, timeout, cancellation, or sandbox degradation. The encrypted Omega artifact was not decrypted or replayed; the Tirion trace does not independently establish the total provider-request count. Omega coordinated the worker without its own model call.

## Portable launcher — do not rerun the completed attempt

The public [PowerShell launcher](evidence/phase-0.4/Invoke-NightProofRepair.ps1) derives the checkout root from its own location. The recorded repair used its original machine-local equivalent; portability was not tested by rerunning a worker. The launcher retains the absolute fixture target, protected SHA-256 checks, one-attempt marker, `apply_patch` only, `fail-on-ask`, required sandbox, no child agents, 45-second Tirion timeout, three-request cap, and no automatic retry. The tool allowlist is not a file allowlist: any future run needs the [exact Local policy preflight](phase-0.3-child-context-verification.md) in that checkout and separate approval.

The historical invocation was:

```powershell
& '.\docs\evidence\phase-0.4\Invoke-NightProofRepair.ps1' -RunApprovedRepair
```

See [fresh-clone setup](phase-0.2-deterministic-integration.md#fresh-clone-setup) for the ignored workspace. Do not publish raw session stores or traces. Phase 1 was not started.
