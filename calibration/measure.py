"""Collect local CUDA timing samples for a small causal Transformer stack."""
import argparse
import json
import random
import statistics
from pathlib import Path

import torch
from torch import nn
from torch.nn import functional as F

H = 1024
DEPTH = 4
TRAIN = [128, 512, 1024]
HOLDOUT = [256, 384, 768]
REPEATS = 21


class Block(nn.Module):
    def __init__(self):
        super().__init__()
        self.norm = nn.LayerNorm(H)
        self.qkv = nn.Linear(H, 3 * H, bias=False)
        self.proj = nn.Linear(H, H, bias=False)
        self.ff = nn.Sequential(nn.LayerNorm(H), nn.Linear(H, 4 * H, bias=False),
                                nn.GELU(), nn.Linear(4 * H, H, bias=False))

    def forward(self, x):
        q, k, v = self.qkv(self.norm(x)).view(1, -1, 3, H // 64, 64).permute(2, 0, 3, 1, 4)
        y = F.scaled_dot_product_attention(q, k, v, is_causal=True)
        x = x + self.proj(y.transpose(1, 2).reshape_as(x))
        return x + self.ff(x)


def main():
    global H
    parser = argparse.ArgumentParser()
    parser.add_argument("--run", choices=["samples", "repeat", "confirm", "test1", "test2", "location1", "location2", "guard1", "guard2", "wide1", "wide2", "wide3", "wide4", "wide5"], default="samples")
    args = parser.parse_args()
    if args.run.startswith("wide"):
        H = 2048
    if not torch.cuda.is_available():
        raise RuntimeError("CUDA is required. No CPU fallback for GPU calibration.")
    torch.manual_seed(42)
    model = nn.Sequential(*(Block() for _ in range(DEPTH))).cuda().half().train()
    prospective = args.run in {"wide3", "wide4", "wide5"}
    lengths = [512] if prospective else sorted(TRAIN + HOLDOUT)
    tensors = {}
    for s in lengths:
        x = torch.randn(1, s, H, device="cuda", dtype=torch.float16, requires_grad=True)
        tensors[s] = (x, torch.randn_like(x))

    start, mid, end = [torch.cuda.Event(enable_timing=True) for _ in range(3)]

    def step(s):
        x, grad = tensors[s]
        model.zero_grad(set_to_none=True)
        x.grad = None
        base = torch.cuda.memory_allocated()
        start.record()
        y = model(x)
        mid.record()
        retained = torch.cuda.memory_allocated() - base
        y.backward(grad)
        end.record()
        end.synchronize()
        if not torch.isfinite(x.grad).all().item():
            raise RuntimeError("Non-finite input gradient")
        return [round(start.elapsed_time(mid) / DEPTH, 6),
                round(mid.elapsed_time(end) / DEPTH, 6), retained // DEPTH]

    rng = random.Random(42)
    samples = {s: [] for s in lengths}
    for _ in range(10):
        for s in lengths:
            step(s)
    for _ in range(84 if prospective else REPEATS):
        rng.shuffle(lengths)
        for s in lengths:
            samples[s].append(step(s))
    out = dict(gpu=torch.cuda.get_device_name(), torch=torch.__version__,
               cuda=torch.version.cuda, dtype="fp16", depth=DEPTH, hidden=H,
               train=TRAIN, holdout=HOLDOUT,
               columns=["forward_ms", "backward_ms", "retained_bytes"], samples=samples)
    if prospective:
        del out["train"], out["holdout"]
        out["probe_count"] = 21
    for s in sorted(lengths):
        print(s, [statistics.median(col) for col in zip(*samples[s])])
    Path(__file__).with_name(args.run + ".json").write_text(
        json.dumps(out, indent=2, sort_keys=True) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
