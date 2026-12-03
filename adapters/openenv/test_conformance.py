"""The adapter must behave exactly like the environment it wraps.

    python -m pytest adapters/openenv -q
"""

import json
import socket
import subprocess
import threading
import time
from pathlib import Path

import pytest
import uvicorn
from openenv.cli._validation import validate_running_environment
from openenv.core.generic_client import GenericEnvClient

from reference_resolution_env import (
    ReferenceResolutionAction,
    ReferenceResolutionEnvironment,
    build_app,
)

ROOT = Path(__file__).resolve().parents[2]

# Drives the JavaScript environment directly, with no adapter involved.
DIRECT = """
import { createEnv } from './src/environments/reference-resolution/env.js'
import { policies } from './src/environments/reference-resolution/policies.js'
const episodes = []
for (const level of [1, 2, 3]) for (const seed of [0, 1, 2, 41]) {
  const env = createEnv({ secret: process.env.ENV_EVAL_SECRET ?? '' })
  const start = env.reset({ seed, level })
  const steps = []
  policies.reference({ step(action) { const result = env.step(action); steps.push({ action, result }); return result } }, start)
  episodes.push({ seed, level, start, steps })
}
console.log(JSON.stringify(episodes))
"""


def direct_episodes():
    out = subprocess.run(
        ["node", "--input-type=module", "-e", DIRECT], cwd=ROOT, capture_output=True, text=True, check=True
    )
    return json.loads(out.stdout)


def same(observation, result):
    seen = result["observation"]
    assert observation.instruction == seen["instruction"]
    assert observation.document == seen["document"]
    assert observation.comparisons_left == seen["comparisonsLeft"]
    assert observation.steps_left == seen["stepsLeft"]
    assert observation.last == seen["last"]
    assert observation.verification == result["verification"]
    assert observation.reward == result["reward"]
    assert observation.done == result["done"]


@pytest.fixture
def env():
    instance = ReferenceResolutionEnvironment()
    yield instance
    instance.close()


def test_reset_and_every_step_match_the_environment(env):
    episodes = direct_episodes()
    assert len(episodes) == 12
    for episode in episodes:
        same(env.reset(seed=episode["seed"], level=episode["level"]), episode["start"])
        for step in episode["steps"]:
            observation = env.step(ReferenceResolutionAction(**step["action"]))
            same(observation, step["result"])
        assert observation.terminated and not observation.truncated
        assert observation.verification["success"]
        assert env.state.step_count == len(episode["steps"])


def test_running_out_of_steps_is_truncation(env):
    observation = env.reset(seed=3, level=1)
    while not observation.done:
        observation = env.step(ReferenceResolutionAction(type="nothing"))
        assert observation.reward == pytest.approx(-0.02)
        assert observation.last["error"] == "unknown-action"
    assert observation.truncated and not observation.terminated
    assert observation.verification["success"] is False
    after = env.step(ReferenceResolutionAction(type="submit"))
    assert after.reward == 0 and after.last["error"] == "episode-over"


def test_invalid_field_values_are_judged_by_the_environment(env):
    observation = env.reset(seed=5, level=1)
    bad = env.step(ReferenceResolutionAction(type="compare", a=1, b=["x"], by="area"))
    assert bad.last["error"] == "unknown-element"
    assert bad.steps_left == observation.steps_left - 1


def test_a_step_after_the_end_is_not_counted(env):
    env.reset(seed=3, level=1)
    env.step(ReferenceResolutionAction(type="submit"))
    late = env.step(ReferenceResolutionAction(type="submit"))
    assert late.last["error"] == "episode-over"
    assert env.state.step_count == 1


def test_seeding_and_hidden_state(env):
    first = env.reset(seed=77, level=2)
    assert env.reset(seed=77, level=2) == first
    assert env.reset(seed=78, level=2) != first
    assert env.reset(level=2).instruction
    assert "seed" not in env.state.model_dump()
    with pytest.raises(ValueError, match="unknown level"):
        env.reset(seed=1, level=9)


@pytest.fixture(scope="module")
def server():
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    instance = uvicorn.Server(uvicorn.Config(build_app(), host="127.0.0.1", port=port, log_level="warning"))
    thread = threading.Thread(target=instance.run, daemon=True)
    thread.start()
    deadline = time.time() + 60
    while not instance.started:
        assert time.time() < deadline, "server did not start"
        time.sleep(0.05)
    yield f"http://127.0.0.1:{port}"
    instance.should_exit = True
    thread.join(timeout=20)


def test_a_client_session_over_websocket_matches(server):
    episode = next(e for e in direct_episodes() if e["level"] == 2)
    with GenericEnvClient(base_url=server).sync() as client:
        start = client.reset(seed=episode["seed"], level=2)
        assert start.observation["instruction"] == episode["start"]["observation"]["instruction"]
        for step in episode["steps"]:
            result = client.step(step["action"])
            assert result.reward == step["result"]["reward"]
            assert result.done == step["result"]["done"]
            assert result.observation["last"] == step["result"]["observation"]["last"]
        assert result.observation["verification"]["success"]


def test_openenv_runtime_validator_passes(server):
    report = validate_running_environment(server, timeout_s=30)
    failed = [c for c in report["criteria"] if not c["passed"]]
    assert report["passed"], json.dumps(failed, indent=2)
