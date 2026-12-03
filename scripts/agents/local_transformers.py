"""A local Hugging Face chat model as a harness agent.

Speaks one JSON object per line: {"id", "system", "prompt"} in, {"id", "text", "usage"} out.
The first line printed describes the model. Weights are read from the local cache only; this
script never downloads anything.

    python scripts/agents/local_transformers.py --model unsloth/Qwen2.5-3B-Instruct
"""

import argparse
import json
import sys

import torch
import transformers
from transformers import AutoModelForCausalLM, AutoTokenizer


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", required=True, help="cached model id or local directory")
    parser.add_argument("--revision", default=None)
    parser.add_argument("--max-new-tokens", type=int, default=96)
    parser.add_argument("--temperature", type=float, default=0.0)
    parser.add_argument("--sampling-seed", type=int, default=0)
    parser.add_argument("--load-in-4bit", action="store_true")
    args = parser.parse_args()

    torch.manual_seed(args.sampling_seed)
    where = {"revision": args.revision, "local_files_only": True}
    tokenizer = AutoTokenizer.from_pretrained(args.model, **where)

    device = "cuda" if torch.cuda.is_available() else "cpu"
    load = dict(where, low_cpu_mem_usage=True)
    if args.load_in_4bit:
        from transformers import BitsAndBytesConfig

        load["quantization_config"] = BitsAndBytesConfig(load_in_4bit=True, bnb_4bit_compute_dtype=torch.float16)
        load["device_map"] = {"": 0}
    else:
        load["dtype"] = torch.float16 if device == "cuda" else torch.bfloat16
    model = AutoModelForCausalLM.from_pretrained(args.model, **load)
    if not args.load_in_4bit:
        model = model.to(device)
    model.eval()

    print(
        json.dumps(
            {
                "model": args.model,
                "revision": getattr(model.config, "_commit_hash", None) or args.revision,
                "device": device,
                "quantization": "4bit" if args.load_in_4bit else None,
                "temperature": args.temperature,
                "samplingSeed": args.sampling_seed,
                "maxNewTokens": args.max_new_tokens,
                "torch": torch.__version__,
                "transformers": transformers.__version__,
            }
        ),
        flush=True,
    )

    for line in sys.stdin:
        request = json.loads(line)
        try:
            messages = [
                {"role": "system", "content": request["system"]},
                {"role": "user", "content": request["prompt"]},
            ]
            text = tokenizer.apply_chat_template(messages, tokenize=False, add_generation_prompt=True)
            inputs = tokenizer(text, return_tensors="pt", add_special_tokens=False).to(model.device)
            sampling = {"do_sample": False}
            if args.temperature > 0:
                sampling = {"do_sample": True, "temperature": args.temperature}
            with torch.inference_mode():
                output = model.generate(
                    **inputs, max_new_tokens=args.max_new_tokens, pad_token_id=tokenizer.eos_token_id, **sampling
                )
            new = output[0][inputs["input_ids"].shape[1] :]
            reply = {
                "id": request["id"],
                "text": tokenizer.decode(new, skip_special_tokens=True),
                "usage": {"input": int(inputs["input_ids"].shape[1]), "output": int(new.shape[0])},
            }
        except Exception as error:  # reported to the harness, which records it
            reply = {"id": request.get("id"), "error": f"{type(error).__name__}: {error}"[:300]}
        print(json.dumps(reply), flush=True)


if __name__ == "__main__":
    main()
