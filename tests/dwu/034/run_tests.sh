#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$ROOT_DIR"
DWU034_EVALUATOR=""
DWU034_ARGS=("$@")
for ((index=0; index<${#DWU034_ARGS[@]}; index++)); do
  if [[ "${DWU034_ARGS[index]}" == "--evaluator" ]]; then
    DWU034_EVALUATOR="${DWU034_ARGS[index+1]:?--evaluator requires a path}"
  fi
done
if [[ -z "$DWU034_EVALUATOR" ]]; then
  DWU034_BUILD_DIR="$(mktemp -d "${TMPDIR:-/tmp}/dwu034-build.XXXXXX")"
  trap 'rm -rf "$DWU034_BUILD_DIR"' EXIT
  DWU034_EVALUATOR="$DWU034_BUILD_DIR/evaluator"
  "${KOVA_BIN:-${KEELC:-kova}}" build -O2 tests/test262_runner/evaluator.kova -o "$DWU034_EVALUATOR"
fi
export DWU034_EVALUATOR
node --test tests/dwu/034/runner.test.mjs
node tests/dwu/034/gate.mjs --evaluator "$DWU034_EVALUATOR" "$@"
