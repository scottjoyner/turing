# R26–R27: wider learned transformer and period-three qualification

A separate, additive 6,144-parameter candidate: width 16, four heads, two layers, FF width 32, 32 symbols, context 64. R23–R25 remain unchanged.

## Local reproduction

From research/offline-r17:

```sh
python web/learned-wide/train.py --steps 1000 --seed 26
sh web/transformer-adaptive/build.sh
sh web/tokenizer/build.sh
sh web/learned-wide/build.sh
node web/learned-wide/qualify.mjs
```

Python needs PyTorch (tested 2.10.0+cpu). Node 22 and wasm-capable clang/wasm-ld are used for qualification. Training uses a deterministic seed and single CPU thread; exact floating-point bytes across toolchains are not guaranteed. Generated artifacts are intentionally excluded from Git; training.json and qualification.json record the measured local build. The exact original FP32 and adaptive checkpoint are in the separate local archive, not in this commit. R26 uses the distinct TURINGW1 checkpoint ABI, so old R20 binaries cannot be substituted. A trusted expected digest is required to admit artifacts. The text manifest is a distinct wide-text-session version.

The task is synthetic periodic copying, not a language benchmark. Held-out unordered triple families include all six permutations, preventing those exact families from appearing in training. All symbols appear in training. Training and held-out metrics are teacher-forced across complete splits; WASM free-generation and oracle evaluation use 128 deterministic samples per split. No browser, remote or production qualification is claimed.
