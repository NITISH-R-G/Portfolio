# OpenEnv adapter for reference resolution

Serves the [reference resolution environment](../../src/environments/reference-resolution/README.md)
through OpenEnv's server interface. The rules exist once, in JavaScript. Python translates
messages and decides nothing.

```
OpenEnv client  <->  FastAPI app (openenv-core)  <->  ReferenceResolutionEnvironment  <->  bridge.mjs  <->  createEnv()
```

## What was verified

Against **openenv-core 0.2.3** ([`test_conformance.py`](./test_conformance.py), also run in CI):

- `reset` and every `step` of reference trajectories (12 tasks across the three levels) match the
  JavaScript environment field for field;
- a WebSocket session with OpenEnv's `GenericEnvClient` matches too;
- OpenEnv's runtime validator (`validate_running_environment`) passes against a running local
  server.

Not verified: other OpenEnv versions (0.3.0 exists and was not tested), `openenv validate` on a
packaged environment directory (there is no `openenv.yaml` or container here), Hugging Face
Spaces deployment, or any training library.

**Not implemented:** a Gymnasium interface. **No HackerRank compatibility is claimed.**

## Mapping

| OpenEnv                    | Environment                                                                                                        |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `reset(seed, level)`       | `reset({seed, level})`. Without a seed the adapter draws one at random and does not report it.                     |
| `step(action)`             | `step(action)`. Fields are untyped so that the environment, not the schema, rejects bad values and charges a step. |
| Action space               | `type`, `a`, `b`, `by`, `id`, `fill`.                                                                              |
| Observation                | `instruction`, `document`, `comparisons_left`, `steps_left`, `last`, `verification`.                               |
| `reward`, `done`           | Passed through.                                                                                                    |
| `terminated` / `truncated` | Observation fields. Submitted is terminated; hitting the step limit is truncated.                                  |
| `state`                    | `episode_id` and `step_count` only. No seed, no geometry.                                                          |

One difference from the native interface: an action with a field outside that list is refused by
OpenEnv's own schema before it reaches the environment, so it costs no step.

Keyed task generation works as it does natively: set `ENV_EVAL_SECRET` in the server's
environment. The server process is then the trusted host.

## Run

Needs Node 20 or later and Python 3.12, which CI tests and the lock file is resolved for.

```bash
pip install --only-binary :all: --require-hashes -r adapters/openenv/requirements.lock
```

```bash
python -m pytest adapters/openenv -q
```

```bash
uvicorn --app-dir adapters/openenv --factory reference_resolution_env:build_app --port 8000
```
