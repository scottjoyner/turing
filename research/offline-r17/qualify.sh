#!/bin/sh
set -eu
cd "$(dirname "$0")"
case "$#" in 0) mode=reference;; 1) mode=$1;; *) exit 2;; esac
case "$mode" in reference|quality) ;; *) echo 'usage: sh qualify.sh [reference|quality]' >&2; exit 2;; esac
node --version
clang --version | head -1
for p in web/graph/build.sh web/affine/build.sh web/poc012/build.sh web/poc013/build.sh web/transformer-int8/build.sh; do
 sh "$p"
done
node --input-type=module -e "import {writeFile} from 'node:fs/promises'; import {encode,fixture,digest} from './web/transformer-int8/weights.mjs'; const b=encode(fixture(7));if(await digest(b)!=='73bf4cf85c972d2e3de7a596a0c1762957eb3ae539e44e32397525a583f0b088')throw Error('fixture drift');await writeFile('web/transformer-int8/fixture.bin',b)"
if [ "$mode" = quality ]; then
 TURING_REQUIRE_FP32_PARITY=1 node --test web/transformer-int8/test.mjs
else
 node --test web/transformer-int8/test.mjs web/transformer-int8/e2e.test.mjs
fi
