#!/bin/sh
# Local qualification work unit: no network, deployment or repository mutation.
set -eu
test "$#" = 1 || { echo "usage: sh run-fleet.sh NEW_OUTPUT_DIRECTORY" >&2; exit 2; }
src=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
out=$1
mkdir -m 700 -- "$out"
out=$(CDPATH='' cd -- "$out" && pwd)
guard() {
  awk '/^MemAvailable:/{m=$2;hm=1}/^SwapFree:/{s=$2;hs=1}END{exit (!hm||!hs||(s==0&&m<1048576))}' /proc/meminfo
}
guard
free -m > "$out/resources-before.txt"
node --version > "$out/node-version.txt"
timeout 60s node --test "$src/policy.test.mjs" "$src/receipt.test.mjs" > "$out/unit-tests.log" 2>&1
for i in 1 2; do
  guard
  timeout 100s node "$src/benchmark.mjs" > "$out/benchmark-$i.json" 2> "$out/benchmark-$i.err"
done
node "$src/receipt.mjs" "$out/benchmark-1.json" "$out/benchmark-2.json" > "$out/comparison.json"
free -m > "$out/resources-after.txt"
(cd "$out" && sha256sum benchmark-1.json benchmark-2.json benchmark-1.err benchmark-2.err comparison.json node-version.txt unit-tests.log resources-before.txt resources-after.txt > SHA256SUMS && sha256sum -c SHA256SUMS)
