# FrozenIsland KSBC and ScriptWorker pool contract

This preflight locks the public boundary for verified `.ksbc` snapshots and
supervised script workers. The implementation is deferred; the modules expose
compile-clean, fail-closed stubs only.

## Ownership

`CompiledBundle` is a `@unique` owner of an independent
`FrozenIsland[ScriptModule]`. `from_module(module)` borrows the copyable source
module and uses the existing `freeze_module` deep-copy boundary; the caller
retains ownership of the original and must destroy it. Pre-existing source
aliases cannot release the bundle's storage. Consuming `destroy(move self)`
releases only the owned frozen share. `FrozenBundle` is a `@unique` owner of one
immutable `FrozenIsland[ScriptModule]`; `retain()` returns a new share and
leaves the bundle valid. `destroy()` releases the bundle's share exactly once.
`ScriptWorkerPool` is also `@unique`: it consumes a `FrozenBundle` on
construction, including on validation failure, and owns all worker shares,
realms, fibers, timers, and channels until consuming `shutdown(move self)`
completes.

## Package entry point

Consumers import `x.script.island.pool.{CompiledBundle, FrozenBundle,
ScriptWorkerPool}` (and any other required public symbols). Both boundaries
are declared once in `x/script/island/pool.kova`, with the matching package
`x.script.island.pool`, reachable through the existing `x` module search path.
`src/island/snapshot.kova` is a compatibility entry that only imports that
canonical module. Consumers do not need `src` in `mod.kova` paths; neither the
unresolvable `x.script.island` entry nor `island.snapshot` is a public import.

## KSBC format

Version 1.0 uses the `KSBC` magic, a 96-byte header, and five ordered sections:
atoms, constants, functions, code, and module. The 64-byte content digest at
offset 32 covers exactly the half-open ranges `bytes[0..32)` and
`bytes[96..EOF)`, including the section table beginning at offset 100. The
digest field, `bytes[32..96)`, is the only excluded range. All decoding is
transactional. A failure publishes no bundle and releases all scratch state.

## Verification

`CompiledBundle.to_bytes()` must produce byte-for-byte deterministic output.
`from_bytes_verified()` must reject bad magic or version, non-zero flags,
truncated or trailing data, inconsistent sizes, malformed section tables,
bad digest, non-canonical values, and every out-of-range atom, constant,
function, register, upvalue, import/export, or inline-cache reference before
it verifies control-flow targets, control-stack balance, closure graphs, and
entry-point roots. Only a fully verified module may be frozen and published
as a `FrozenBundle`.

## Pool supervision

`ScriptWorkerPool.new(bundle, workers, mailbox_capacity, recycle_every,
factory)` rejects a non-positive worker count, negative mailbox capacity,
negative recycle interval, and oversized total admission (workers plus mailbox)
up to 1,000,000. `submit()` blocks for one reply; `submit_async()` returns a
one-slot `ChannelOf[PoolReply]`. Admission is bounded by workers plus mailbox:
when full it returns `PoolError.Full`, and after `close_admission()` it returns
`PoolError.Closed`. Accepted work drains during `shutdown()`. Guest errors map
to `PoolError.Guest`, deadline expiry to `PoolError.Timeout`, isolated traps
to `PoolError.Trap`, and supervisor faults to `PoolError.Worker`.

Every worker owns exactly one realm. A guest exception may reuse a healthy
realm; a timeout or trap destroys the realm and its interrupt token, recycles
the worker with a fresh realm, and preserves fault isolation. Healthy realms
are replaced every `recycle_every` calls when positive. Per-realm limits,
arena budget, interrupt token, fuel, input, and admission counters remain
realm-local. Wire-frame decoding and verification happen before publication;
`FrozenBundle.retain()` is an O(1) mount path with no copying.

## Compatibility and verification

The current runtime exposes `ScriptModule`, `SandboxLimits`, `ScriptValue`,
`ScriptError`, `ChannelOf`, `FrozenIsland`, and `Realm.set_fuel`
(`x/script/heap.kova:447`). It does not yet expose `InterruptHandle` or
`TsRuntime.with_interrupt`, so the stub keeps the runtime configuration at
limits plus arena size and cannot execute workers. Snapshot bytes, digest
helpers, worker fibers, timeout interruption, and metrics remain deferred.

Checklist for the implementation wave:

- Add `InterruptHandle` with a sticky request bit and teardown.
- Add an interrupt-aware `TsRuntime` constructor; reset per-request fuel through
  the existing `Realm.set_fuel`.
- Add the 64-byte digest primitive and canonical KSBC codec/verifier.
- Implement verified mounting, pool admission, recycling, and draining shutdown.
- Add the issue-003 acceptance suite and run it, plus `./scripts/test.sh`,
  under normal memory and `--sanitize=mem`.

Preflight compatibility: declarations depend only on existing runtime symbols.
The independent-copy constructor uses the existing `freeze_module`; snapshot
encoding/verification and worker construction/submission remain fail-closed
stubs until the implementation wave lands the seams above.

Repair validation (2026-11-30):

- `keelc check` passed for both owned `.kova` entries and a consumer importing
  the compatibility entry and canonical module together.
- An isolated project containing only `x` and the existing manifest compiled
  a consumer of `x.script.island.pool`. Its `--sanitize=mem` run passed with
  zero live-byte and live-handle deltas after creating two bundles from source
  aliases, releasing the source first, and testing the reverse teardown order.
  Encoding and verified decoding still returned their stub errors.
- A negative compilation rejected an implicit `ScriptWorkerPool` copy with
  E0713, preserving the unique ownership boundary.
- `./scripts/test.sh` passed in normal and memory-sanitized modes; the runner's
  six unit tests passed, and strict Test262 reported 97/102 passed, five
  expected gaps, and zero failures.
