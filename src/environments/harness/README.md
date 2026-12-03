# Evaluation harness

Runs an agent through episodes of an environment, enforces the limits, and records each step.

```bash
node scripts/agent-eval.mjs --agent reference --episodes 100
```

```bash
node scripts/agent-eval.mjs --agent command --command "python scripts/agents/local_transformers.py --model unsloth/Qwen2.5-3B-Instruct --load-in-4bit" --episodes 30
```

**No language model results exist yet.** The numbers this harness has produced so far come from
scripted policies and test doubles, and every record says which kind produced it.

## Interface

|                  |                                                                                                    |
| ---------------- | -------------------------------------------------------------------------------------------------- |
| Agent gets       | A system prompt, the current observation as text, its own earlier actions and their results.       |
| Agent never gets | The seed, the secret, hidden geometry, the target, the generator, the verifier or any later state. |
| Agent gives      | One JSON action (`interactive`), or one `{id, fill}` answer (`single-shot`).                       |
| Limits           | The environment's step and comparison budgets, a per-reply timeout and a per-episode timeout.      |
| Ends with        | `submitted`, `step-limit`, `step-timeout`, `episode-timeout` or `agent-error`.                     |
| Success          | Only the environment's verifier. Reward is recorded and not scored.                                |

A reply is read as the first complete JSON object in the text. A reply without one is passed on as
a malformed action, so it costs a step like any other rejected action.

## Agents

| `--agent`               | Kind          | Notes                                                                         |
| ----------------------- | ------------- | ----------------------------------------------------------------------------- |
| `guess`, `attributes`   | `policy`      | Shortcut baselines.                                                           |
| `reference`             | `policy`      | Scripted solver. Gives up without editing if a tightened budget runs out.     |
| `double:malformed` etc. | `test-double` | Exercises the harness. Not a model; never report it as one.                   |
| `command`               | `model`       | A child process speaking JSON lines, such as the local transformers script.   |
| `openai`                | `model`       | An OpenAI-compatible endpoint. Anything but loopback needs `--allow-network`. |

Policies and test doubles are deterministic. A model is not assumed to be, even at temperature 0:
its record carries the model name, revision or reported name, sampling settings and date.

## Splits

- `dev`: public seeds from 0. Use these for writing prompts and debugging.
- `held-out`: seeds from 1000000, keyed by `ENV_EVAL_SECRET`. The secret is not written to disk;
  the summary stores a short hash of it so two runs can be shown to use the same tasks. The child
  process of a `command` agent has the variable removed from its environment.

This is separation of information, not a sandbox. A `command` agent is a local process with your
user's file access. Run only model code you trust.

## Records

`trajectories.jsonl` has one episode per line: environment, task id, digest of the first
observation, level, split, mode, agent identity and settings, hash of the system prompt, date,
the first observation, every step (action, raw reply, parse error, outcome, reward, budgets,
latency, tokens), step and invalid-action counts, comparisons, total reward, termination reason,
verifier outcome, tokens, latency and failure description. Known secrets and credential-shaped
strings are removed from replies and error messages before they are stored.

`summary.json` has one row per level, mode and budget: episodes, successes, success rate with a
Wilson 95% interval, mean steps and comparisons, invalid actions, termination and failure counts,
tokens and median latency. Every episode that ran is counted, including timeouts and errors.

## Failure categories

Assigned by fixed rules from the recorded trajectory
([`agent-interface.js`](../reference-resolution/agent-interface.js)). They describe what was
observed, not why a model did it.

| Category                         | Rule                                                           |
| -------------------------------- | -------------------------------------------------------------- |
| `infrastructure-error`           | The agent process or endpoint failed.                          |
| `timeout`                        | A reply or the episode took too long.                          |
| `mostly-invalid-actions`         | Ran out of steps with most of them rejected.                   |
| `repeated-unproductive-actions`  | Ran out of steps with most of them repeating a comparison.     |
| `comparison-budget-exhausted`    | Ran out of steps after spending every comparison.              |
| `never-submitted`                | Ran out of steps otherwise.                                    |
| `submitted-without-editing`      | Submitted with no successful edit.                             |
| `unauthorized-modification`      | The target is right, but something else changed too.           |
| `wrong-fill`                     | The target was edited to the wrong colour.                     |
| `wrong-target-without-comparing` | Edited the wrong element having asked nothing.                 |
| `wrong-target-after-comparing`   | Edited the wrong element after asking at least one comparison. |

Tags (`invalid-actions`, `repeated-comparisons`, `hit-comparison-budget`) are added alongside.
Only the categories that scripted agents and test doubles can trigger have been seen so far.
