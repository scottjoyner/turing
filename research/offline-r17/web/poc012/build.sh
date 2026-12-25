#!/bin/sh
set -eu
cd "$(dirname "$0")"
clang --target=wasm32 -O2 -msimd128 -ffp-contract=off -fno-builtin -nostdlib -Wl,--no-entry -Wl,--export-all -Wl,--initial-memory=262144 -Wl,--max-memory=262144 engine.c -o engine.wasm
