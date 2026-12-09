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
    if [[ -n "$candidate" && -f "$candidate/properties.kova" && -f "$candidate/tables.kova" ]]; then
        unicode_dir="$candidate"
        break
    fi
done
if [[ -z "$unicode_dir" ]]; then
    for candidate in /tmp/keel-wt-w3-*/std/unicode/properties; do
        if [[ -f "$candidate/properties.kova" && -f "$candidate/tables.kova" ]]; then
            unicode_dir="$candidate"
            break
        fi
    done
fi
if [[ -z "$unicode_dir" ]]; then
    printf 'error: Unicode 16 properties not found; set UNICODE_PROPERTIES_DIR\n' >&2
    exit 1
fi

scratch="$(mktemp -d "${TMPDIR:-/tmp}/kscript-dwu-090.XXXXXX")"
cleanup() {
    rm -rf -- "$scratch"
}
trap cleanup EXIT HUP INT TERM

export TMPDIR="$scratch/tmp"
mkdir -p "$TMPDIR"

project="$scratch/project"
mkdir -p "$project/src/regexp" "$project/tests" "$project/std/unicode"
cp -R "$root/src/regexp/property_escape" "$project/src/regexp/property_escape"
cp "$here/property_escape_test.kova" "$project/tests/property_escape_test.kova"
cp -R "$unicode_dir" "$project/std/unicode/properties"

cat > "$project/mod.kova" <<'EOF'
pub const mod_info = Mod {
    name: "dwu_property_escape",
    version: "0.1.0",
    kova: "0.4.5",
    paths: ["src", "tests", "mod.kova"],
    capabilities: [],
}
EOF
while IFS= read -r -d '' s; do cp "$s" "${s%.kova}.kova"; done < <(find "$project" -type f -name '*.kova' ! -name 'mod.kova' -print0)

cd "$root"
echo "==> Checking formatting"
"$compiler" fmt --check \
    src/regexp/property_escape/property_escape.kova \
    src/regexp/property_escape/aliases.kova \
    src/regexp/property_escape/case_fold_data.kova \
    tests/dwu/090/property_escape_test.kova

cd "$project"
echo "==> Checking property escape module"
"$compiler" check tests/property_escape_test.kova

echo "==> Running property escape tests"
"$compiler" run tests/property_escape_test.kova

echo "==> Running property escape tests (--sanitize=mem)"
"$compiler" run --sanitize=mem tests/property_escape_test.kova

echo "==> DWU 090 passed"
