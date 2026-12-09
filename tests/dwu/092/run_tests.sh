#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
root="$(cd "$here/../../.." && pwd -P)"

if [[ -n "${KOVA_BIN:-${KEEL_BIN:-${KEELC:-}}}" ]]; then
    compiler="${KOVA_BIN:-${KEEL_BIN:-${KEELC:-}}}"
elif [[ -x "$root/../kova/build/kova" ]]; then
    compiler="$root/../kova/build/kova"
elif [[ -x "$root/build/kova" ]]; then
    compiler="$root/build/kova"
elif command -v kova >/dev/null 2>&1; then
    compiler="$(command -v kova)"
else
    printf 'error: keelc not found; set KEEL_BIN, KOVA_BIN, or KEELC, or build %s\n' "$root/../kova/build/kova" >&2
    exit 1
fi

if [[ "$compiler" == */* && "$compiler" != /* ]]; then
    compiler="$PWD/$compiler"
fi
if [[ ! -x "$compiler" ]]; then
    if command -v "$compiler" >/dev/null 2>&1; then
        compiler="$(command -v "$compiler")"
    else
        printf 'error: compiler is not executable: %s\n' "$compiler" >&2
        exit 1
    fi
fi

scratch="$(mktemp -d "${TMPDIR:-/tmp}/kscript-dwu-092.XXXXXX")"
cleanup() {
    rm -rf -- "$scratch"
}
trap cleanup EXIT HUP INT TERM

export TMPDIR="$scratch/tmp"
mkdir -p "$TMPDIR"

cd "$root"
before="$(git status --porcelain --untracked-files=all -- src/builtins/text_codec tests/dwu/092)"

echo "==> Checking formatting"
"$compiler" fmt --check \
    src/builtins/text_codec \
    tests/dwu/092/text_codec_test.kova

echo "==> Running text codec tests"
"$compiler" test tests/dwu/092/text_codec_test.kova

echo "==> Running text codec tests (--sanitize=mem)"
"$compiler" test --sanitize=mem tests/dwu/092/text_codec_test.kova

echo "==> Checking patch whitespace"
git diff --check

after="$(git status --porcelain --untracked-files=all -- src/builtins/text_codec tests/dwu/092)"
if [[ "$before" != "$after" ]]; then
    printf 'error: DWU 092 verification changed the scoped worktree\n' >&2
    diff <(printf '%s\n' "$before") <(printf '%s\n' "$after") >&2 || true
    exit 1
fi

echo "DWU 092 PASS"
