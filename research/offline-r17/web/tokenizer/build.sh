#!/bin/sh
set -eu
cd "$(dirname "$0")"
clang --target=wasm32 -O2 -fno-builtin -nostdlib -Wl,--no-entry -Wl,--export-all -Wl,--initial-memory=262144 -Wl,--max-memory=262144 tokenizer.c -o tokenizer.wasm
