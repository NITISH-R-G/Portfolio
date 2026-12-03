# Proof of work: evidence inventory

What each public claim about agent environments and evaluation rests on. Audited 2026-12-03 by
reading source and committed artifacts. Third-party code was not executed.

**Classes.** A: verified directly (read or recomputed). B: documented by the project but not
reproduced here. C: transferable engineering, not RL. D: unsupported, kept off the site.

## Claims on the site

### EV Grid Oracle, at `c110413`

| Claim | Evidence (symbol) | Class | Limitation |
| --- | --- | --- | --- |
| OpenEnv environment | `openenv.yaml`, `server/ev_grid_environment.py` wrapping `EVGridCore` | A | Not Gymnasium. |
| Seeded 48 step episodes with route, defer, load shift | `ev_grid_oracle/env.py` (`reset`, `step`) | A | Simulated stations. |
| Component reward with reward hacking checks | `reward.py` (`compute_reward`, `RewardWeights`), `reward_hack.py` (`RewardHackDetector`) | A | Heuristic checks, see known defect below. |
| Determinism and reward tests | `tests/test_env_determinism.py`, `tests/test_reward.py` | B | Not run in this audit. |
| GRPO notebook on a road routing variant | `training/train_grpo.ipynb`, `ev_grid_oracle/road_env.py` | A | No cell outputs or training logs committed. |
| LoRA adapter published | Hugging Face `NITISHRG15102007/ev-oracle-lora` | B | Blank model card. |
| No measured improvement over baseline | `artifacts/fair_eval_results.json` (25 episodes), `training/eval_results.json` | A | The model policy can fall back to the baseline. |

**Known defect, not yet fixed upstream.** In `reward.py`, the teleportation and state of charge
check reads `ev`, a loop variable left over from an earlier loop, where `ev_req` is meant. The
time window detail has the same problem. Do not present the anti hacking checks as verified.

### Reference resolution environment, in this repository

| Claim | Evidence | Class | Limitation |
| --- | --- | --- | --- |
| Seeded environment with hidden state and a comparison budget | `src/environments/reference-resolution/` | A | Synthetic scenes. |
| Deterministic end state verifier | `verifier.js`, `tests/env-reference-resolution.test.js` | A | Shares a resolver with the generator; cross checked by a second oracle by the same author. |
| Scripted solver succeeds; shortcuts mostly fail | `baselines.json`, `node scripts/env-eval.mjs` | A | No model evaluated. Seed plus source reveals answers. |

### svg-ambiguity-bench, at `305ae55`

| Claim | Evidence | Class | Limitation |
| --- | --- | --- | --- |
| Pre-registered format matched control | `src/fmtcontrol/SPEC.md`, `docs/07-study-v3-preregistration.md`, tag `instrument-freeze-v1` | A | |
| Context did not beat its shuffled control on admissible models | `docs/08-study-v3-results.md` | A | The excluded 7B model did show the effect. |
| Description 4.4% versus named id 92.8%, Qwen2.5-Coder 3B, n=180 | committed `evaluations.jsonl`, recounted | A | Model runs not repeated. Small local models only. |
| Archived release | DOI `10.5281/zenodo.21682240` | A | |

### ScreenSaathi, at `2575808`

| Claim | Evidence | Class | Limitation |
| --- | --- | --- | --- |
| Highlights and never taps | accessibility service config without gesture capability | A | Not an RL environment. |
| Safety guard and action policy | `SafetyGuard.kt`, `ActionPolicy.kt` and their tests | A | Tests not run in this audit. |
| Released APK with checksum | release `v0.1.0` | A | Debug build. |
| Built solo; award and origin | author statement | B | |

### Multi-Modal Evidence Review, at `3cf366f`

| Claim | Evidence | Class | Limitation |
| --- | --- | --- | --- |
| Two pass vision pipeline with typed output | `code/agent.py`, `code/schema.py` | A | Fork of the organiser's starter. |
| Deterministic contract checks | `code/postprocessor.py` | A | Checks shape and consistency, not truth. |
| Single pass: claim status 0.85, issue type 0.45 on 20 rows | `code/evaluation/` | B | Two pass was not measured. Many submitted rows are safe defaults. |

### support-resolution-engine, at `fed767d`

| Claim | Evidence | Class | Limitation |
| --- | --- | --- | --- |
| Intent accuracy 43.0%, false auto handle 38.7% | `reports/golden_eval/metrics.json`, `summary.md` | A | 159 of 160 assisted labels equal the model suggestion; one reviewer; judge agreement unmeasured. |

False auto handle rate is the share of messages that should have escalated and were handled
automatically.

### Transferable engineering (class C)

Portfolio Engine (provenance, overrides, tests, CI) and the Windows port in the `clicky` fork
(17 commits by the author on top of `farzaa/clicky`; upstream pull request closed unmerged).

## Competition results

Stated as given by the author (class B): HackerRank Orchestrate June 2026, #73 globally, top 5%,
Silver. May 2026, #384 globally, top 29%. Placements are about the competition and are not
evidence about any one repository.

## Excluded (class D)

- Detection precision, document volume and graph analysis claims for RAVEN.
- Operating hours and station counts for RailATC.
- Retrieval metrics for the RAG assistant.
- Community size, member countries and event counts.
- Per internship metrics (error reduction, load time, coverage, model counts).
- Participant totals for competitions.
- A funding claim about the upstream `clicky` project.
- Any improvement from training in EV Grid Oracle.
- Anything about how frontier models perform on either benchmark or environment.
- A project with no public repository.

## Not presented

`rag-context-optimizer` (grader is keyword coverage and easy to game), the `OpenEnv` fork (no
authored commits), an upstream pull request that is still open, and `atlas-agent-security-demo`
(candidate for later review).

## Rechecking

Links on project cards are pinned to commits where the target is a file. Recount before changing
any number, and move a claim to excluded if its evidence disappears.
