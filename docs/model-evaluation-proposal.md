# Model evaluation: proposed run (not yet performed)

No language model has been evaluated on the reference resolution environment. This is what a run
would be, and what it needs approval or a machine change for.

## What was checked on this machine

| Item         | Finding                                                                                                                                             |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| GPU          | RTX 3050 Laptop, 6 GB. The installed PyTorch is CPU only (2.10.0+cpu), so it is unused.                                                             |
| Cached model | `unsloth/Qwen2.5-3B-Instruct`, about 6.2 GB of weights, complete.                                                                                   |
| Memory       | 15.7 GB total, 2.9 GB free at the time of the probe.                                                                                                |
| Probe        | The model loaded memory-mapped. The first short generation drove free memory to 0.32 GB and a guard stopped the process. No evaluation episode ran. |

## Design

- **Tasks**: held-out split, 30 tasks per level at levels 1, 2 and 3. Every condition uses the
  same 90 tasks.
- **Conditions**: single-shot; interactive with the level's comparison budget (16, 60, 128);
  interactive with half of it (8, 30, 64). 270 episodes.
- **Baselines**: `guess`, `attributes` and `reference` on the same 90 tasks, run at the same time.
- **Settings**: temperature 0, at most 96 new tokens per reply, one fixed prompt whose hash is
  recorded. Prompts are changed only against `dev` seeds.
- **Reporting**: every episode counts. Success rate with a Wilson 95% interval per cell. With 30
  tasks the interval is about 17 points either side at 50%, enough to separate large differences
  only.
- **Step limits**: up to 24, 68 and 136 steps at the three levels.

## Size

Counted from the real prompts, at about 3.2 characters per token (an approximation).

| Quantity      | If the model uses about as many steps as the scripted solver | If it uses every step |
| ------------- | ------------------------------------------------------------ | --------------------- |
| Model calls   | about 3,300                                                  | about 10,700          |
| Input tokens  | about 2.3 million                                            | about 13.8 million    |
| Output tokens | about 0.1 million                                            | at most 1.0 million   |

A single-shot pilot alone is 90 calls and under 30,000 input tokens.

## Ways to run it

| Option | What it needs                                                                                                                                                                                         | Cost                                                                                                                      |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| A      | Free at least 7.5 GB of memory (close other applications) and run the cached model on the CPU.                                                                                                        | Free, no download. Speed unmeasured; likely practical for the pilot, slow for the interactive cells.                      |
| B      | **Approval to download** a CUDA build of PyTorch (a package of a few GB, no model weights) into a separate virtual environment, then run the cached model 4-bit on the GPU. 18.8 GB of disk was free. | Free. Runtime unmeasured; a few hours is a guess.                                                                         |
| C      | **Approval to call a hosted API** (a `GROQ_API_KEY` is present and has not been used). Prompts, which contain only synthetic scenes, would leave this machine.                                        | Price per token times the sizes above. Confirm the current price and your account limits first; I have not verified them. |

Recommended: A for a free pilot if you can close applications, then B for the full design.

## Commands

```powershell
$env:ENV_EVAL_SECRET = [guid]::NewGuid().ToString("N")
```

```powershell
node scripts/agent-eval.mjs --agent command --command "python scripts/agents/local_transformers.py --model unsloth/Qwen2.5-3B-Instruct" --split held-out --episodes 30 --mode single-shot --step-timeout 600000
```

Keep the same `ENV_EVAL_SECRET` value for every condition and baseline in one study.
