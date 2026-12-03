# Reference resolution

A small agent environment: edit the right element of a drawing you cannot see.

The agent gets an instruction that refers to an element by how it looks when rendered, and a
document source that says nothing about size or position. It has to spend a limited number of
comparisons to work out which element is meant, edit that one element, and submit.

> Change the fill of the leftmost circle left of the smallest circle left of the third largest
> grey element to blue (#2c6fa8).

This is an independent project. It is **not** a Gymnasium, OpenEnv or HackerRank environment and
does not implement any of their interfaces.

## Why this task

In a [separate pre-registered study](https://github.com/NITISH-R-G/svg-ambiguity-bench), small
local code models edited the right SVG element far less often when the instruction described it
visually than when it named its id. That study measures one-shot editing. This environment turns
the same gap into something an agent can act in: the missing information is obtainable, but only
by asking for it, one comparison at a time.

## Task, state and observation

|              |                                                                                                                                   |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| Task         | A pure function of `(seed, level)`: elements, a reference chain, a target colour, budgets.                                        |
| Hidden state | Each element's area and position, and the target.                                                                                 |
| Observation  | Instruction, document (`id`, `shape`, `fill`, `geometry: "{{hidden}}"`), comparisons left, steps left, result of the last action. |

| Level | Elements | Reference hops | Comparison budget | Step limit |
| ----- | -------- | -------------- | ----------------- | ---------- |
| 1     | 8        | 1              | 16                | 24         |
| 2     | 12       | 2              | 45                | 53         |
| 3     | 16       | 3              | 90                | 98         |

Areas, x positions and y positions are drawn without replacement, so there are no ties. A task is
rejected at generation unless every stage of the chain has at least two candidates (and the first
stage has more candidates than the requested rank).

## Actions and transitions

| Action                         | Effect                                                                                                            |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `{type: "compare", a, b, by}`  | `by` is `x`, `y` or `area`. Answers with the greater id. `x` grows rightward, `y` downward. Costs one comparison. |
| `{type: "set_fill", id, fill}` | Sets one element's fill (`#rrggbb`, lower case).                                                                  |
| `{type: "submit"}`             | Ends the episode and runs the verifier.                                                                           |

Every action costs a step. A rejected action (malformed, unknown element, unknown key, bad fill,
budget exhausted) changes nothing else. After the episode ends, further actions return
`episode-over` with zero reward. Reaching the step limit ends the episode without submitting.

## Objective, reward, success, score and constraints

These are five different things and are kept apart.

- **Task objective**: the referred element has the requested fill and nothing else differs.
- **Training reward**: `+1` once when the verifier passes, `-0.02` per rejected action, otherwise
  `0`. There is deliberately no positive shaping, so there is no intermediate signal to farm. The
  cost is that the reward is sparse.
- **Terminal success**: the verifier's verdict.
- **Evaluation score**: success rate over a fixed seed range, with a Wilson 95% interval.
  Reward is not part of the score. Comparisons used are reported beside it.
- **Safety constraints**: comparison budget, step limit, no collateral edits.

## Verifier

[`verifier.js`](./verifier.js) is deterministic and reads two things: the task and the final
document. It never reads the action history, the reward or any text from the agent.

Success requires an explicit submit, the target at exactly the requested fill, and no other
element changed, added, removed, reordered or reshaped. Failure codes: `not-submitted`,
`document-structure-changed`, `target-not-edited`, `target-wrong-fill`, `collateral-edit`.

It judges the end state, not the route: a wrong edit that is put back before submitting passes.

## Reference solution and baselines

[`policies.js`](./policies.js) holds three policies that see only observations. None imports the
ground truth or the verifier, and a test checks that.

- `guess`: edit a random element.
- `attributes`: edit a random element matching the visible shape or colour in the instruction.
- `reference`: parse the instruction, find the anchor by comparing areas, then filter and take the
  extreme at each hop.

Success rate over seeds 0 to 999 ([`baselines.json`](./baselines.json)):

| Level | `guess`              | `attributes`         | `reference` | `reference` comparisons, mean / max / budget |
| ----- | -------------------- | -------------------- | ----------- | -------------------------------------------- |
| 1     | 12.3% (10.4 to 14.5) | 31.7% (28.9 to 34.7) | 100%        | 3.1 / 11 / 16                                |
| 2     | 10.4% (8.7 to 12.5)  | 15.7% (13.6 to 18.1) | 100%        | 13.3 / 26 / 45                               |
| 3     | 5.7% (4.4 to 7.3)    | 14.4% (12.4 to 16.7) | 100%        | 29.3 / 56 / 90                               |

The budget is the reference solution's analytic worst case, `2n + (hops - 1)(2n - 3)`.

## Reproduce

Node 20 or later. No dependencies.

```bash
node --test tests/env-reference-resolution.test.js
```

```bash
node scripts/env-eval.mjs
```

```js
import { createEnv } from "./src/environments/reference-resolution/env.js"

const env = createEnv()
let { observation } = env.reset({ seed: 7, level: 3 })
const [a, b] = observation.document
;({ observation } = env.step({ type: "compare", a: a.id, b: b.id, by: "x" }))
```

## What the tests cover

Correct, wrong, partial and collateral solutions; every rejected action; repeated comparisons;
budget and step limits; impossible configurations; deterministic reset; no geometry or seed in
observations; painting every element; every wrong element on 60 seeds per level (to catch false
positives); agreement with a second oracle written separately from the instruction text on 1500
seeds per level (to catch false negatives); and that the committed baselines match the code.

## Limitations

- **No language model has been evaluated here.** Whether this is hard for any particular model is
  unmeasured. The baselines show only that two obvious shortcuts fail most of the time.
- **A scripted solver gets 100%.** The instruction grammar is fixed and regular, so the challenge
  for a model is following the chain within budget, not understanding open language.
- **Not safe against an adversary with this source.** The answer is a function of the seed. Anyone
  with the seed can regenerate it, and an agent with the source and code execution could search
  the 32-bit seed space for the observed element ids. A hosted version would need the task held on
  a server with ids drawn from a secret.
- **Scenes are synthetic.** Elements have an area and a centre. There is no real SVG layout,
  overlap, grouping or transforms, and the demo drawing is only a view of the hidden values.
- **Memorisation** is limited by seeded generation, but the instruction template is learnable.
- The verifier and generator share one resolver (`reference.js`). The second oracle in the tests
  guards against a shared mistake but was written by the same author.
