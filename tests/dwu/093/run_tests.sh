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

scratch="$(mktemp -d "${TMPDIR:-/tmp}/kscript-dwu-093.XXXXXX")"
cleanup() {
    rm -rf -- "$scratch"
}
trap cleanup EXIT HUP INT TERM

export TMPDIR="$scratch/tmp"
mkdir -p "$TMPDIR"

cd "$root"
before="$(git status --porcelain --untracked-files=all -- src/builtins/url tests/dwu/093)"

echo "==> Checking formatting"
"$compiler" fmt --check \
    src/builtins/url/url_encoding.kova \
    src/builtins/url/unicode_normalization.kova \
    src/builtins/url/unicode_normalization_data.kova \
    src/builtins/url/host.kova \
    src/builtins/url/search_params.kova \
    src/builtins/url/url.kova \
    tests/dwu/093/url_test.kova

echo "==> Running WHATWG URL conformance vectors"
"$compiler" test tests/dwu/093/url_test.kova

echo "==> Running WHATWG URL conformance vectors (--sanitize=mem)"
"$compiler" test --sanitize=mem tests/dwu/093/url_test.kova

echo "==> Checking whitespace"
git diff --check

after="$(git status --porcelain --untracked-files=all -- src/builtins/url tests/dwu/093)"
if [[ "$before" != "$after" ]]; then
    printf 'error: DWU 093 verification changed the scoped worktree\n' >&2
    diff <(printf '%s\n' "$before") <(printf '%s\n' "$after") >&2 || true
    exit 1
fi

echo "DWU 093 PASS"
