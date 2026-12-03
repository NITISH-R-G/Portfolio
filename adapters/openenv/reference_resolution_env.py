"""OpenEnv interface for the reference resolution environment.

A translation layer only. Task generation, transitions, reward and verification all happen in
the JavaScript environment, reached through ``bridge.mjs``. Tested against openenv-core 0.2.3.
"""

import json
import secrets
import shutil
import subprocess
import uuid
from pathlib import Path
from typing import Any, Optional

from openenv.core.env_server.http_server import create_app
from openenv.core.env_server.interfaces import Environment
from openenv.core.env_server.types import Action, Observation, State

BRIDGE = Path(__file__).with_name("bridge.mjs")


class ReferenceResolutionAction(Action):
    """Fields are untyped on purpose: the environment judges validity, and charges a step for it."""

    type: Any = None
    a: Any = None
    b: Any = None
    by: Any = None
    id: Any = None
    fill: Any = None


class ReferenceResolutionObservation(Observation):
    instruction: str
    document: list[dict[str, str]]
    comparisons_left: int
    steps_left: int
    last: Optional[dict[str, Any]] = None
    verification: Optional[dict[str, Any]] = None
    terminated: bool = False
    """The agent submitted."""
    truncated: bool = False
    """The step limit ended the episode before a submit."""


class ReferenceResolutionEnvironment(Environment):
    SUPPORTS_CONCURRENT_SESSIONS = True

    def __init__(self, level: int = 1):
        super().__init__()
        node = shutil.which("node")
        if node is None:
            raise RuntimeError("node is required: the environment is implemented in JavaScript")
        self.level = level
        self._state = State(episode_id=None, step_count=0)
        self._process = subprocess.Popen(
            [node, str(BRIDGE)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf-8"
        )

    def _call(self, request: dict[str, Any]) -> ReferenceResolutionObservation:
        self._process.stdin.write(json.dumps(request) + "\n")
        self._process.stdin.flush()
        line = self._process.stdout.readline()
        if not line:
            raise RuntimeError("environment process ended")
        reply = json.loads(line)
        if "error" in reply:
            raise ValueError(reply["error"])
        result = reply["result"]
        seen, verification = result["observation"], result["verification"]
        cut = bool(verification) and "not-submitted" in verification["failures"]
        return ReferenceResolutionObservation(
            instruction=seen["instruction"],
            document=seen["document"],
            comparisons_left=seen["comparisonsLeft"],
            steps_left=seen["stepsLeft"],
            last=seen["last"],
            verification=verification,
            reward=result["reward"],
            done=result["done"],
            terminated=result["done"] and not cut,
            truncated=cut,
        )

    def reset(
        self, seed: Optional[int] = None, episode_id: Optional[str] = None, level: Optional[int] = None, **_: Any
    ) -> ReferenceResolutionObservation:
        if seed is None:
            seed = secrets.randbelow(2**32)
        observation = self._call({"op": "reset", "seed": seed, "level": self.level if level is None else level})
        # The state is readable by clients, so it carries no seed.
        self._state = State(episode_id=episode_id or str(uuid.uuid4()), step_count=0)
        return observation

    def step(
        self, action: ReferenceResolutionAction, timeout_s: Optional[float] = None, **_: Any
    ) -> ReferenceResolutionObservation:
        observation = self._call({"op": "step", "action": action.model_dump(exclude={"metadata"}, exclude_none=True)})
        if (observation.last or {}).get("error") != "episode-over":
            self._state.step_count += 1
        return observation

    @property
    def state(self) -> State:
        return self._state

    def close(self) -> None:
        if self._process.poll() is None:
            self._process.stdin.close()
            self._process.wait(timeout=10)


def build_app():
    return create_app(
        ReferenceResolutionEnvironment,
        ReferenceResolutionAction,
        ReferenceResolutionObservation,
        env_name="reference-resolution",
        max_concurrent_envs=4,
    )
