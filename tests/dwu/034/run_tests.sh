#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$ROOT_DIR"
node --test tests/dwu/034/runner.test.mjs
node tests/dwu/034/gate.mjs "$@"
