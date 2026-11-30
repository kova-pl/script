# DWU 034: official Test262 harness gate

Run the scoped acceptance entry point from any directory:

```sh
bash tests/dwu/034/run_tests.sh --json-out /tmp/test262-034-results.json
```

It builds `tests/test262_runner/evaluator.keel` with `KEELC` (default `keelc`)
in an isolated temporary directory, runs the regressions against that binary
and the V8 reference, and compares the smoke execution against `baseline.json`.
An existing binary built from this scoped evaluator can be reused with
`--evaluator /path/to/evaluator`. Temporary build files are removed
on success and failure. No environment variables are required beyond a usable
Keel compiler on PATH.

The smoke manifest is independent of the larger curated corpus. Its ten
cases expand to fourteen variants: positive scripts, parse/runtime/resolution
negatives, async success and async negatives, strict-only, sloppy-only, raw,
and modules with a pinned relative dependency. `smoke.mjs` assembles an isolated
temporary manifest using the existing official harness, license, and feature
catalog from `tools/test262_corpus`, at upstream commit
`4e4505c343d64b3c25da2338f2594504b0728594`. `smoke-manifest.json` holds independent
corpus, fixture, upstream, and harness pins without duplicating shared inputs.
The DWU-017 loader validates their
provenance and digests before execution. The cases themselves are local
runner acceptance fixtures, not claimed to be upstream Test262 cases.

The initial baseline was captured from the real Keel evaluator built with
`keelc 0.2.0 (stage1 self-hosted)`: **12 passing variants, 2 failing variants,
0 skips, 0 infrastructure errors**. The failures are `no-strict.js#sloppy`
and `raw.js#raw`: ordinary functions receive `undefined` as `this` even
without a strict directive. These failures remain visible as `FAIL`, and the
gate accepts only the pinned results. A fix to either behavior requires an
explicit baseline update. The V8 reference evaluator passes all fourteen
variants and is used only to test runner behavior, never to generate the
Keel baseline.

The runner enumerates both sloppy and strict variants for unflagged scripts,
one strict variant for `onlyStrict`, one sloppy variant for `noStrict`, one
module variant for `module`, and one unmodified variant for `raw`. Harness
includes run once and retain their declared order as separate global scripts
in the test's realm. Each script retains its own directive prologue. Only the
test receives the strict variant prefix; a test's existing leading strict
directive also remains effective in the sloppy variant. The scoped evaluator
is based on `tools/keel_script_eval.keel` and preserves its limits, diagnostics,
async completion checks, and module preloading while changing harness loading.
The shared evaluator is outside this write set. A combined `raw, module` case
keeps its single `#raw` result and suppresses harnesses while still requesting
module execution and relative dependency preloading.

Regressions cover strict runtime and syntax behavior in V8, independent harness
strictness, Keel's original test prologue and shared harness globals, and raw
module imports in both engines. Keel transport checks require the compiled
binary supplied automatically by `run_tests.sh`; direct `node --test` runs
record them as skipped unless `DWU034_EVALUATOR` names an existing binary.
Async cases load the unmodified official
`doneprintHandle.js`; `tests/test262_runner/async-host.js` connects its print
hook to the evaluator's completion state and rejects duplicate completion.
The evaluator's `--async` check rejects a missing `$DONE`.

## Baselines and skips

The full JSON report preserves every variant, including exact skip reasons,
exit status, signal, stdout, stderr, and normalized phase/type diagnostics.
Path/feature/flag filters in the programmatic `runSuite` API produce skip
rows rather than removing cases. The CLI exposes the path filter. Explicit
skips use `--skips policy.json`, with this format:

```json
[{"id":"positive.js#strict","reason":"Specific tracked host limitation"}]
```

Duplicate, unknown, stale, or unexplained skips fail before execution.
`CanBlockIsTrue`/`CanBlockIsFalse` variants are recorded as skips because this
evaluator does not implement the Test262 can-block host setting. Features
are never silently treated as unsupported. A case's `keel-expected-gap`
comment does not change its observed result.

The baseline binds engine identity, upstream revision, corpus/fixture digest,
official harness digest, async adapter digest, and every variant's result.
New/removed variants, additional skips, regressions, improvements, changed
skip reasons, or changed inputs fail the gate. Crashes, spawn errors,
timeouts, resource exhaustion, host errors, and malformed diagnostics cannot
be baselined. Runs with no passing variants also fail.

To propose a replacement, capture into a **new** file, inspect its diff and
full report, then replace the checked-in baseline as a separate review action:

```sh
node tests/dwu/034/gate.mjs \
  --record-baseline /tmp/proposed-baseline.json \
  --json-out /tmp/proposed-results.json
```

Capture never overwrites a baseline and is explicitly reported as requiring
review; only `--baseline` performs a passing compatibility gate.

## Integration boundary

`scripts/test.sh` and `scripts/test262_runner.mjs` are outside DWU 034's write
set. The CI-entry owner can invoke `bash tests/dwu/034/run_tests.sh` from the
shared acceptance script. To run the entire pinned curated corpus instead,
omit `--manifest` when invoking the new CLI, and supply a reviewed full-corpus
baseline. The default manifest remains
`tools/test262_corpus/corpus_manifest.json`; validation is never bypassed.

At implementation time that default manifest expects corpus digest
`sha256:7ef8fe25264af0d5e150506071281ce8f084a03ad4d1c2f5af590e43914e97b6`,
but the existing checkout computes
`sha256:761add5f7036f462664876bf75f2cb64dd4029892858a5639da59465be064c3c`.
The new runner fails closed on this existing DWU-017 pin mismatch. Updating
the shared corpus pin and wiring the shared acceptance entry belong to their
respective owners.
