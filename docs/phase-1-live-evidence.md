# Phase 1 live repair — submission evidence

**Run `run-phase1-live-02`: accepted.** The operator ran one live, non-simulated Omega-to-Tirion attempt from normal Windows PowerShell. The operator reported all 12 model-free permission checks passed before dispatch, with the checkpoint and six baseline hashes unchanged. This evidence is an allowlisted summary, independently cross-checked against the locally preserved NightProof report, run journal, Omega checkpoint metadata, fixture configuration, and file bytes.

| Recorded field | Result |
|---|---|
| Worker and outcome | Tirion, `simulation=false`, `accepted`, one attempt |
| Process exits | Omega `0`; Tirion `0` |
| Active workflow / live worker time | 24,238 ms / 20,738 ms; active time excludes approval wait |
| Native Omega checkpoint | Saved with `repair_0` next; resumed to `finished`, no remaining nodes |
| Candidate inventory | Exactly `add.cjs`, `regression.cjs`, and `verify.cjs`; regular, single-link files |
| Synthetic SonarQube finding | `blocked`, zero attempts; no live retrieval |

| Independent workflow check | Before repair | After repair |
|---|---|---|
| Targeted sum test | Fail (exit `1`) | Pass (exit `0`) |
| Regression test | Pass (exit `0`) | Pass (exit `0`) |

## Independent file audit

All three enrolled originals matched both saved Phase 1 live-run baselines. Both protected candidate check files were byte-for-byte identical to their originals. Reconstructing the authorized one-operator change (`a - b` → `a + b`) from the baseline source produced exactly the candidate bytes; the SHA-256 also matched the preapproved fixture pin and the accepted outcome record.

| File | Saved baseline and original SHA-256 | Candidate SHA-256 |
|---|---|---|
| `add.cjs` | `3287c2099845184d0cb7949a08e88a646e51520fb82bb346cc71dc39850b751e` | `0ec5062faab170572a435284b5253963013467df51ba80c8508952311335954a` |
| `regression.cjs` | `40c38c467bfc4193cca51548ecba3e7e5c0472f3718a2fb15db865f89bd6665e` | unchanged |
| `verify.cjs` | `22b76bcfbaa40675c0d18271aaa206b6e0126228a62761e089f698280946b27e` | unchanged |

The audit did not rerun the live worker or rewrite either run. Both run directories remain in the ignored local state store. This submission record intentionally excludes prompts, raw subprocess output, session identifiers, credentials, absolute paths, and approval-wait timing. It demonstrates a single bounded repair on a controlled fixture, not live SonarQube retrieval, exactly-once execution, or unattended reliability.
