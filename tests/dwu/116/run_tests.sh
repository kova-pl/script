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

if [[ "$compiler" != /* && "$compiler" == */* ]]; then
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

scratch="$(mktemp -d "${TMPDIR:-/tmp}/kscript-dwu-116.XXXXXX")"
cleanup() {
    rm -rf -- "$scratch"
}
trap cleanup EXIT HUP INT TERM

export TMPDIR="$scratch/tmp"
mkdir -p "$TMPDIR"

project="$scratch/project"
mkdir -p "$project/src/builtins" "$project/tests"
cp -R "$root/src/builtins/temporal" "$project/src/builtins/temporal"
cp "$here/temporal_test.kova" "$project/tests/temporal_test.kova"
cp "$here/zoned_arithmetic_test.kova" "$project/tests/zoned_arithmetic_test.kova"

cat > "$project/mod.kova" <<'EOF'
pub const mod_info = Mod {
    name: "dwu_temporal",
    version: "0.1.0",
    kova: "0.4.5",
    paths: ["src", "tests", "mod.kova"],
    capabilities: [],
}
EOF
while IFS= read -r -d '' s; do cp "$s" "${s%.kova}.kova"; done < <(find "$project" -type f -name '*.kova' ! -name 'mod.kova' -print0)

cd "$root"
before="$(git status --porcelain --untracked-files=all -- src/builtins/temporal tests/dwu/116)"

echo "==> Checking formatting"
"$compiler" fmt --check \
    src/builtins/temporal/date_math.kova \
    src/builtins/temporal/timezone.kova \
    src/builtins/temporal/temporal.kova \
    tests/dwu/116/temporal_test.kova \
    tests/dwu/116/zoned_arithmetic_test.kova

cd "$project"
test_files=(tests/temporal_test.kova tests/zoned_arithmetic_test.keel)
for file in "${test_files[@]}"; do
    echo "==> Checking $file"
    "$compiler" check "$file"
done

for file in "${test_files[@]}"; do
    echo "==> Running $file"
    "$compiler" run "$file"
done

for file in "${test_files[@]}"; do
    echo "==> Running $file (--sanitize=mem)"
    "$compiler" run --sanitize=mem "$file"
done

cd "$root"
echo "==> Checking for whitespace errors"
git diff --check

after="$(git status --porcelain --untracked-files=all -- src/builtins/temporal tests/dwu/116)"
if [[ "$before" != "$after" ]]; then
    printf 'error: DWU 116 verification changed the scoped worktree\n' >&2
    diff <(printf '%s\n' "$before") <(printf '%s\n' "$after") >&2 || true
    exit 1
fi

echo "DWU 116 PASS"
