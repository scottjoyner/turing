#!/bin/sh
set -eu
cd "$(dirname "$0")"
clang --target=wasm32 -O2 -ffp-contract=off -fno-builtin -nostdlib -Wl,--no-entry -Wl,--export-all -Wl,--initial-memory=131072 -Wl,--max-memory=131072 model.c -o model.wasm
