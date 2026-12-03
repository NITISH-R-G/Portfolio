# Reference resolution

A small agent environment: edit the right element of a drawing you cannot see.

The agent gets an instruction that refers to an element by how it looks when rendered, and a
document source that says nothing about size or position. It has to spend a limited number of
comparisons to work out which element is meant, edit that one element, and submit.

> Change the fill of the leftmost circle left of the smallest circle left of the third largest
> grey element to blue (#2c6fa8).

This is an independent project with its own small programmatic interface. A thin
[OpenEnv adapter](../../../adapters/openenv/README.md) serves it through OpenEnv 0.2.3. It does
not implement the Gymnasium interface and is **not** a HackerRank environment.

## Why this task

In a [separate pre-registered study](https://github.com/NITISH-R-G/svg-ambiguity-bench), small
local models edited the right SVG element far less often when the instruction described it
visually than when it named its id. That study measures one-shot editing. This environment turns
the same gap into something an agent can act in: the missing information is obtainable, but only
by asking for it, one comparison at a time.

## Task, state and observation

|              |                                                                                                                                   |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| Task         | A pure function of `(seed, level, secret)`: elements, a reference chain, a target colour, budgets.                                |
| Hidden state | Each element's area and position, and the target.                                                                                 |
| Observation  | Instruction, document (`id`, `shape`, `fill`, `geometry: "{{hidden}}"`), comparisons left, steps left, result of the last action. |

| Level | Elements | Reference hops | Comparison budget | Step limit |
| ----- | -------- | -------------- | ----------------- | ---------- |
| 1     | 8        | 1              | 16                | 24         |
| 2     | 12       | 2              | 60                | 68         |
| 3     | 16       | 3              | 128               | 136        |

The first reference names the largest, second largest or third largest element of a colour. Each
further hop names the extreme or second extreme element of a shape on one side of the previous
one ("the second leftmost circle below ...").

Areas, x positions and y positions are drawn without replacement, so there are no ties. A task is
rejected at generation unless every stage of the chain has more candidates than the requested
rank.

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
generator, the ground truth or the verifier, none is told the seed, and a test checks that.

- `guess`: edit a random element.
- `attributes`: edit a random element matching the visible shape or colour in the instruction.
- `reference`: parse the instruction, find the anchor by comparing areas, then filter and take the
  extreme or second extreme at each hop.

Success rate over public seeds 0 to 999 ([`baselines.json`](./baselines.json)):

| Level | `guess`              | `attributes`         | `reference` | `reference` comparisons, mean / max / budget |
| ----- | -------------------- | -------------------- | ----------- | -------------------------------------------- |
| 1     | 12.2% (10.3 to 14.4) | 30.8% (28.0 to 33.7) | 100%        | 3.1 / 11 / 16                                |
| 2     | 6.8% (5.4 to 8.5)    | 17.3% (15.1 to 19.8) | 100%        | 14.3 / 32 / 60                               |
| 3     | 5.0% (3.8 to 6.5)    | 12.2% (10.3 to 14.4) | 100%        | 31.5 / 56 / 128                              |

The budget is the reference solution's analytic worst case: `2n` comparisons to find the anchor,
plus `3n` for each further hop.

## Trust boundaries

| Party              | What it holds                                     | What it is trusted with                                                    |
| ------------------ | ------------------------------------------------- | -------------------------------------------------------------------------- |
| Trusted host       | The env object, seeds, the secret, `reveal()`     | Everything. It chooses tasks and reports results.                          |
| Untrusted agent    | Observations, as data                             | Nothing. Its only effect is the actions the host passes to `step`.         |
| Evaluation harness | Host code that sits between the two               | Keeping seeds, secret and revealed answers out of what the agent receives. |
| Reference solver   | Observations only, but runs in the host's process | It is our own code. It shows solvability; it is not an isolation test.     |
| Browser demo       | All of the above, in a page the reader controls   | Nothing can be hidden from a reader with developer tools and this source.  |

**Public mode** (no secret) is for development, tests, the published baselines and the demo:
anyone can regenerate any task from its seed, answer included. **Keyed mode**
(`createEnv({ secret })`) derives the scene and the element ids from a SHA-256 stream over the
secret, seed and level. Without the secret, knowing the seed, the source and an observation does
not let anyone regenerate the task. That is a property of the generator. It is **not** process or
network isolation: an agent that can read the host's memory, files or environment variables can
read the secret.

## Adversarial review

What was looked for, and what holds it. Each row marked "test" has a regression test.

| Route                                      | Status                                                                                                     |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| Regenerate the task from the seed          | Was possible. Closed in keyed mode (test). Still possible in public mode, by design.                       |
| Geometry in observations                   | Only id, shape, fill and an opaque token (test).                                                           |
| Answer in the instruction                  | It names the reference chain, which is the task. The target id and sizes never appear.                     |
| Document order or ids tied to the answer   | Order is shuffled and ids use their own stream. Target position is checked for bias (test).                |
| Painting everything, or collateral edits   | Verifier fails them (test).                                                                                |
| Mutating returned observations or verdicts | Everything returned is a copy (test).                                                                      |
| Getters that change between reads          | Each action field is read once; a throwing read is a rejected action (test).                               |
| Acting after the end, early `reveal()`     | Rejected (test).                                                                                           |
| Farming reward                             | No positive reward except one `+1` on verified success (test).                                             |
| Budget evasion                             | Rejected actions cost steps; repeated comparisons cost budget; the override is bounded (test).             |
| Calling solver or generator code           | An agent that is only given observations cannot. Code run in the host's process can, and is not sandboxed. |
| Skipping comparisons                       | The `attributes` shortcut succeeds 12% to 31% of the time, so one-shot success is not proof of reasoning.  |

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
observations; keyed tasks; hostile getters and mutated return values; painting every element; every wrong element on 60 seeds per level (to catch false
positives); agreement with a second oracle written separately from the instruction text on 1500
seeds per level (to catch false negatives); and that the committed baselines match the code.

## Limitations

- **No language model has been evaluated here.** Whether this is hard for any particular model is
  unmeasured. The baselines show only that two obvious shortcuts fail most of the time.
- **A scripted solver gets 100%.** The instruction grammar is fixed and regular, so the challenge
  for a model is following the chain within budget, not understanding open language.
- **Not an isolation boundary.** Keyed mode stops regeneration from public information. It does
  not sandbox anything. The browser demo runs in public mode.
- **Scenes are synthetic.** Elements have an area and a centre. There is no real SVG layout,
  overlap, grouping or transforms, and the demo drawing is only a view of the hidden values.
- **Memorisation** is limited by seeded generation, but the instruction template is learnable.
- The verifier and generator share one resolver (`reference.js`). The second oracle in the tests
  guards against a shared mistake but was written by the same author.
