#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0 OR MIT
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
KOVA_BIN="${KOVA_BIN:-${KEEL_BIN:-${KEELC:-kova}}}"
if [[ "$KOVA_BIN" == */* && "$KOVA_BIN" != /* ]]; then
  KOVA_BIN="$PWD/$KOVA_BIN"
fi
if ! command -v "$KOVA_BIN" >/dev/null 2>&1 && [[ ! -x "$KOVA_BIN" ]]; then
  echo "error: kova binary not found (set KOVA_BIN=/path/to/kova or add kova to PATH)" >&2
  exit 1
fi
if [[ "$KOVA_BIN" != */* ]]; then
  KOVA_BIN="$(command -v "$KOVA_BIN")"
fi
export KOVA_BIN
export KEELC="$KOVA_BIN"

echo "==> Running Test262 runner unit tests"
(cd "$ROOT_DIR" && node --test scripts/test262_runner.test.mjs)

SCRATCH="$(mktemp -d "${TMPDIR:-/tmp}/kova-script-test.XXXXXX")"
trap 'rm -rf -- "$SCRATCH"' EXIT
mkdir -p "$SCRATCH/project" "$SCRATCH/tmp"
(
  cd "$ROOT_DIR"
  tar -c --exclude=.git --exclude=.kova-cache --exclude=.keel-cache --exclude=node_modules -f - .
) | tar -x -f - -C "$SCRATCH/project"

# Stage .keel module mirrors in temporary scratch until Stage-1 loader resolves .kova imports directly.
while IFS= read -r -d '' src; do
  compat="${src%.kova}.keel"
  [[ -e "$compat" ]] || cp "$src" "$compat"
done < <(find "$SCRATCH/project" -type f -name '*.kova' ! -name 'mod.kova' -print0)

cd "$SCRATCH/project"
export TMPDIR="$SCRATCH/tmp"
export KOVA_CACHE_DIR="$SCRATCH/cache"
export KOVA_LOCAL_CACHE_DIR="$SCRATCH/local-cache"
export KOVA_GLOBAL_CACHE_DIR="$SCRATCH/global-cache"
export KEEL_CACHE_DIR="$SCRATCH/cache"
export KEEL_LOCAL_CACHE_DIR="$SCRATCH/local-cache"
export KEEL_GLOBAL_CACHE_DIR="$SCRATCH/global-cache"

RUN_FILES=(
  tests/fixtures/x_script_demo.kova
  tests/fixtures/x_script_conformance_test.kova
  tests/fixtures/x_script_security_stress.kova
  examples/rule_engine_host/main.kova
)

echo "==> Running x.script & x.script.ts acceptance suite"
for file in "${RUN_FILES[@]}"; do
  "$KOVA_BIN" run "$file"
done

echo "==> Running x.script & x.script.ts acceptance suite (--sanitize=mem)"
for file in "${RUN_FILES[@]}"; do
  "$KOVA_BIN" run --sanitize=mem "$file"
done

echo "==> Verifying onlyStrict prelude ordering"
strict_first_line="$(
  "$KOVA_BIN" run tools/kova_script_eval.kova -- --print-composed --strict \
    --harness tests/test262/harness/assert.js \
    --harness tests/test262/harness/sta.js \
    tests/test262/cases/core-ts7/flags/only-strict-harness-body-directive.js |
    sed -n '1p'
)"
if [[ "$strict_first_line" != '"use strict";' ]]; then
  echo "error: onlyStrict composed source must start with a strict directive" >&2
  exit 1
fi

echo "==> Running strict Test262 conformance suite"
node scripts/test262_runner.mjs --strict
