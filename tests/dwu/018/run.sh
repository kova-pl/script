#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
root="$(cd "$here/../../.." && pwd -P)"

resolve_executable() {
  local candidate="$1"
  local resolved=""
  if [[ "$candidate" == */* ]]; then
    resolved="$candidate"
  else
    resolved="$(command -v -- "$candidate" 2>/dev/null || true)"
  fi
  if [[ -z "$resolved" ]]; then
    return 1
  fi
  if [[ "$resolved" != /* ]]; then
    resolved="$(cd "$(dirname -- "$resolved")" && pwd -P)/$(basename -- "$resolved")"
  fi
  if [[ ! -x "$resolved" ]]; then
    return 1
  fi
  printf '%s\n' "$resolved"
}

if ! kova="$(resolve_executable "${KOVA_BIN:-kova}")"; then
  echo "error: kova binary not found (set KOVA_BIN=/path/to/kova)" >&2
  exit 1
fi

sanitize=""
for arg in "$@"; do
  case "$arg" in
    --sanitize=mem)
      sanitize="mem"
      ;;
    *)
      echo "error: unsupported argument: $arg" >&2
      exit 2
      ;;
  esac
done

work="$(mktemp -d "${TMPDIR:-/tmp}/dwu-018.XXXXXXXX")"
trap 'rm -rf -- "$work"' EXIT

mkdir -p "$work/src/bytecode/wire_format" "$work/tests/fixtures"
for file in codec model wire_format; do
  cp "$root/src/bytecode/wire_format/$file.kova" "$work/src/bytecode/wire_format/$file.kova"
done
cp "$here/wire_format_test.kova" "$work/tests/wire_format_test.kova"
cp "$here/test_support.kova" "$work/tests/test_support.kova"
cp "$here/fixtures/golden_basic.kbc" "$work/tests/fixtures/golden_basic.kbc"
cp "$here/fixtures/golden_basic.hex" "$work/tests/fixtures/golden_basic.hex"

cat > "$work/kova.mod" <<'EOF'
{
    name: "dwu_wire_format",
    version: "0.1.0",
    kova: "0.2.0",
    paths: ["src", "tests", "kova.mod"],
    capabilities: [],
}
EOF

cd "$work"
"$kova" check tests/wire_format_test.kova
if [[ "$sanitize" == "mem" ]]; then
  "$kova" run --sanitize=mem tests/wire_format_test.kova
else
  "$kova" run tests/wire_format_test.kova
fi
