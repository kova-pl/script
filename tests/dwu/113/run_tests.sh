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

unicode_dir=""
for candidate in \
    "${UNICODE_PROPERTIES_DIR:-}" \
    "$root/std/unicode/properties" \
    "$(dirname "$compiler")/../std/unicode/properties" \
    "/tmp/keel-wt-w3-038/std/unicode/properties"
do
    if [[ -n "$candidate" && -f "$candidate/properties.kova" &&
        -f "$candidate/tables.kova" ]]; then
        unicode_dir="$candidate"
        break
    fi
done
if [[ -z "$unicode_dir" ]]; then
    for candidate in /tmp/keel-wt-w3-*/std/unicode/properties; do
        if [[ -f "$candidate/properties.kova" &&
            -f "$candidate/tables.kova" ]]; then
            unicode_dir="$candidate"
            break
        fi
    done
fi
if [[ -z "$unicode_dir" ]]; then
    printf 'error: Unicode 16 properties not found; set UNICODE_PROPERTIES_DIR\n' >&2
    exit 1
fi

scratch="$(mktemp -d "${TMPDIR:-/tmp}/kscript-dwu-113.XXXXXX")"
cleanup() {
    rm -rf -- "$scratch"
}
trap cleanup EXIT HUP INT TERM

export TMPDIR="$scratch/tmp"
mkdir -p "$TMPDIR"

scope_before="$(
    cd "$root"
    git status --porcelain --untracked-files=all -- \
        src/regexp/grammar_gate tests/dwu/113
)"
outside_before="$(
    cd "$root"
    git status --porcelain --untracked-files=all -- \
        . ':(exclude)src/regexp/grammar_gate/**' ':(exclude)tests/dwu/113/**'
)"

project="$scratch/project"
mkdir -p "$project/src/regexp" "$project/tests" "$project/std/unicode"
cp -R "$root/src/regexp/grammar_gate" "$project/src/regexp/grammar_gate"
cp -R "$root/src/regexp/property_escape" "$project/src/regexp/property_escape"
cp -R "$root/src/regexp/v_sets" "$project/src/regexp/v_sets"
cp "$here/grammar_gate_test.kova" "$project/tests/grammar_gate_test.kova"
cp -R "$unicode_dir" "$project/std/unicode/properties"

cat > "$project/mod.kova" <<'EOF'
pub const mod_info = Mod {
    name: "dwu_grammar_gate",
    version: "0.1.0",
    kova: "0.4.5",
    paths: ["src", "tests", "mod.kova"],
    capabilities: [],
}
EOF
while IFS= read -r -d '' s; do cp "$s" "${s%.kova}.kova"; done < <(find "$project" -type f -name '*.kova' ! -name 'mod.kova' -print0)

run_gate_suite() {
    local label="$1"
    shift
    local log="$scratch/gate-$label.log"
    echo "==> Running grammar gate tests ($label)"
    "$compiler" test "$@" tests/grammar_gate_test.kova 2>&1 | tee "$log"
    if grep -q '\[SKIP\]' "$log"; then
        printf 'error: DWU 113 reported skipped tests in %s mode\n' "$label" >&2
        exit 1
    fi
    if ! grep -q '\[PASS\]' "$log"; then
        printf 'error: DWU 113 reported no passing tests in %s mode\n' "$label" >&2
        exit 1
    fi
}

cd "$root"
echo "==> Checking formatting"
"$compiler" fmt --check \
    src/regexp/grammar_gate \
    tests/dwu/113/grammar_gate_test.kova

cd "$project"
run_gate_suite regular
run_gate_suite sanitize-mem --sanitize=mem

cd "$root"
echo "==> Re-running DWU 090"
bash tests/dwu/090/run_tests.sh 2>&1 | tee "$scratch/dwu-090.log"
echo "==> Re-running DWU 091"
bash tests/dwu/091/run_tests.sh 2>&1 | tee "$scratch/dwu-091.log"

if grep -q '\[SKIP\]' "$scratch/dwu-090.log" "$scratch/dwu-091.log"; then
    printf 'error: an upstream RegExp suite reported skipped tests\n' >&2
    exit 1
fi

echo "==> Checking whitespace"
git diff --check

scope_after="$(
    git status --porcelain --untracked-files=all -- \
        src/regexp/grammar_gate tests/dwu/113
)"
outside_after="$(
    git status --porcelain --untracked-files=all -- \
        . ':(exclude)src/regexp/grammar_gate/**' ':(exclude)tests/dwu/113/**'
)"
if [[ "$scope_before" != "$scope_after" ]]; then
    printf 'error: DWU 113 verification changed its scoped worktree\n' >&2
    diff <(printf '%s\n' "$scope_before") <(printf '%s\n' "$scope_after") >&2 || true
    exit 1
fi
if [[ "$outside_before" != "$outside_after" ]]; then
    printf 'error: DWU 113 verification changed the out-of-scope worktree\n' >&2
    diff <(printf '%s\n' "$outside_before") <(printf '%s\n' "$outside_after") >&2 || true
    exit 1
fi

echo "DWU 113 PASS"
