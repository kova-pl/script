import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { ASYNC_HOST, classify, evaluatorArgs, runProcess, runSuite, variants } from "../../test262_runner/runner.mjs";
import { baselineFor, checkBaseline } from "../../test262_runner/baseline.mjs";
import { main } from "../../test262_runner/cli.mjs";
import { buildCorpus, loadCorpus, loadManifest } from "../../../tools/test262_corpus/lib/manifest.mjs";
import { prepareSmoke } from "./smoke.mjs";
import { sha256 } from "../../../tools/test262_corpus/lib/digest.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const smoke = prepareSmoke();
after(() => fs.rmSync(smoke.directory, { recursive: true, force: true }));
const manifestPath = smoke.manifestPath;
const corpus = loadCorpus({ manifestPath });
const reference = {
  manifestPath, command: process.execPath, engine: "node-reference",
  commandArgs: ["--experimental-vm-modules", path.join(here, "fixtures/reference-evaluator.mjs")],
};
const execution = { code: 0, signal: null, stdout: "", stderr: "", error: null };

function temporary(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "dwu-034-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}

function fixtureManifest(t, sources, fixtures = []) {
  const dir = temporary(t);
  fs.cpSync(path.join(smoke.directory, "pins"), path.join(dir, "pins"), { recursive: true });
  fs.mkdirSync(path.join(dir, "corpus"));
  for (const [name, source] of Object.entries(sources)) fs.writeFileSync(path.join(dir, "corpus", name), source);
  const manifest = structuredClone(loadManifest(manifestPath));
  manifest.corpus.fixtures = fixtures.map((name) => ({ path: name, sha256: sha256(sources[name]) }));
  const localManifest = path.join(dir, "manifest.json");
  manifest.corpus.expectedDigest = buildCorpus({ manifest, manifestPath: localManifest }).digest;
  fs.writeFileSync(localManifest, JSON.stringify(manifest));
  return localManifest;
}

test("the checked-in baseline pins the actual Keel smoke results and official bytes", () => {
  const baseline = JSON.parse(fs.readFileSync(path.join(here, "baseline.json")));
  assert.equal(baseline.engine, "keel");
  assert.equal(baseline.pins.corpus, corpus.digest);
  assert.equal(baseline.pins.harness, "sha256:2b6502431f49d3386a79d57fd6203da0936fdb0d46d90dd1cc352149bc5e2f89");
  assert.equal(baseline.results.length, 14);
  assert.deepEqual(baseline.results.filter((row) => row.outcome === "fail").map((row) => row.id),
    ["no-strict.js#sloppy", "raw.js#raw"]);
  const sourceRoot = path.join(here, "../../../tools/test262_corpus");
  for (const name of ["LICENSE.test262", "features.txt", "harness/assert.js", "harness/sta.js", "harness/doneprintHandle.js"]) {
    assert.deepEqual(fs.readFileSync(path.join(smoke.directory, "pins", name)), fs.readFileSync(path.join(sourceRoot, name)));
  }
});

test("applicable variants cover default, strict, sloppy, module, and raw", () => {
  for (const [flags, expected] of [
    [[], ["sloppy", "strict"]], [["async"], ["sloppy", "strict"]],
    [["onlyStrict"], ["strict"]], [["noStrict"], ["sloppy"]],
    [["module", "async"], ["module"]], [["raw"], ["raw"]],
    [["raw", "module"], ["raw"]],
  ]) assert.deepEqual(variants({ flags }), expected);
});

test("verified harnesses execute once, includes retain order, and raw receives none", () => {
  const asyncCase = corpus.cases.find((row) => row.path === "async.js");
  const args = evaluatorArgs(corpus, asyncCase, "strict");
  const helpers = args.flatMap((arg, index) => arg === "--harness" ? [path.basename(args[index + 1])] : []);
  assert.deepEqual(helpers, ["assert.js", "sta.js", "doneprintHandle.js", "async-host.js"]);
  assert.ok(args.includes("--strict") && args.includes("--async"));
  const orderedCorpus = { ...corpus, harness: { files: [
    ...corpus.harness.files,
    { path: "first.js", absolutePath: "/first.js" }, { path: "last.js", absolutePath: "/last.js" },
  ] } };
  const ordered = evaluatorArgs(orderedCorpus, { ...asyncCase, includes: ["first.js", "doneprintHandle.js", "last.js"] }, "sloppy");
  assert.deepEqual(ordered.flatMap((arg, index) => arg === "--harness" ? [path.basename(ordered[index + 1])] : []),
    ["assert.js", "sta.js", "first.js", "doneprintHandle.js", "last.js", "async-host.js"]);
  assert.deepEqual(evaluatorArgs(corpus, { ...asyncCase, flags: ["raw"] }, "raw"), [asyncCase.absolutePath]);
  assert.throws(() => evaluatorArgs({ ...corpus, harness: { files: [] } }, asyncCase, "sloppy"), /missing verified harness/);
  const moduleCase = corpus.cases.find((row) => row.path === "module.js");
  assert.ok(evaluatorArgs(corpus, moduleCase, "module").includes("--module"));
  assert.deepEqual(evaluatorArgs(corpus, { ...moduleCase, flags: ["raw", "module"] }, "raw"),
    [moduleCase.absolutePath, "--module"]);
});

test("negative success requires exact exit code, phase, and name", () => {
  for (const phase of ["parse", "resolution", "runtime"]) {
    const testCase = { negative: { phase, type: "SyntaxError" } };
    const good = { ...execution, code: phase === "parse" ? 2 : 1, stderr: `PHASE:${phase}\nERR:SyntaxError:SyntaxError:expected\n` };
    assert.equal(classify(testCase, good).outcome, "pass");
    assert.equal(classify(testCase, { ...good, code: 0, stderr: "" }).outcome, "fail");
    assert.equal(classify(testCase, { ...good, stderr: good.stderr.replace("ERR:SyntaxError", "ERR:TypeError") }).outcome, "fail");
    const wrongPhase = phase === "runtime" ? "parse" : "runtime";
    assert.notEqual(classify(testCase, { ...good, stderr: good.stderr.replace(`PHASE:${phase}`, `PHASE:${wrongPhase}`) }).outcome, "pass");
  }
});

test("crashes, quotas, malformed protocols, and false async completions cannot pass", () => {
  for (const bad of [
    { error: "spawn failed" }, { signal: "SIGKILL", code: null }, { code: 3 }, { code: 4 },
    { code: 1, stderr: "unphased error" },
    { code: 1, stderr: "PHASE:runtime\nERR:Error:HostError:host failure\n" },
    { code: 0, stderr: "PHASE:runtime\nERR:Error:ThrownValue:bad\n" },
    { code: 1, stderr: "PHASE:parse\nPHASE:runtime\nERR:SyntaxError:SyntaxError:ambiguous\n" },
    { code: 2, stderr: "PHASE:runtime\nERR:SyntaxError:SyntaxError:inconsistent\n" },
  ]) assert.equal(classify({}, { ...execution, ...bad }).outcome, "error");
  for (const stdout of ["Test262:AsyncTestFailure:TypeError: bad\n", "Test262:AsyncTestComplete\nTest262:AsyncTestComplete\n"]) {
    assert.equal(classify({}, { ...execution, stdout }).outcome, "fail");
  }
});

test("official async completion, error types, and duplicate completion reach host state", () => {
  const scripts = ["sta.js", "doneprintHandle.js"].map((name) => fs.readFileSync(path.join(corpus.harness.root, name), "utf8"));
  const source = [...scripts, fs.readFileSync(ASYNC_HOST, "utf8")].join("\n");
  for (const [body, expected] of [
    ["$DONE()", null], ["$DONE(new TypeError('bad'))", "TypeError"],
    ["$DONE(new ReferenceError('bad'))", "ReferenceError"],
    ["$DONE(); $DONE()", "Test262Error"], ["$DONE('bad')", "Test262Error"],
  ]) {
    const context = vm.createContext({ __keelDoneCalled: false, __keelAsyncError: null });
    vm.runInContext(`${source}\n${body}`, context);
    assert.equal(context.__keelDoneCalled, true);
    const error = context.__keelAsyncError;
    assert.equal(error ? error.name || error.constructor.name : null, expected);
  }
});

test("the real V8 reference executes all 14 variants with the official harness", async () => {
  const report = await runSuite(reference);
  assert.deepEqual(report.counts, { pass: 14, fail: 0, skip: 0, error: 0 });
  assert.equal(report.results.length, 14);
  assert.equal(checkBaseline(report, baselineFor(report)).ok, true);
});

test("selection and explicit skips account for every variant and reject stale entries", async () => {
  const report = await runSuite({ ...reference, filters: { pathIncludes: "positive" },
    skips: [{ id: "positive.js#strict", reason: "test selection policy" }] });
  assert.deepEqual(report.counts, { pass: 1, fail: 0, skip: 13, error: 0 });
  assert.equal(report.results.length, 14);
  assert.ok(report.results.filter((row) => row.outcome === "skip").every((row) => row.reason));
  assert.equal(report.results.find((row) => row.id === "positive.js#strict").reason, "test selection policy");
  for (const skips of [
    [{ id: "missing.js#strict", reason: "stale" }], [{ id: "positive.js#strict", reason: " " }],
    [{ id: "positive.js#strict", reason: "one" }, { id: "positive.js#strict", reason: "two" }],
  ]) await assert.rejects(runSuite({ ...reference, skips }), /invalid, duplicate, or stale skip/);
});

test("the baseline detects changed results, skipped tests, improvements, pin drift, and missing variants", async () => {
  const report = await runSuite(reference);
  const baseline = baselineFor(report);
  for (const mutate of [
    (value) => { value.results[0].outcome = "fail"; },
    (value) => { value.results[0].outcome = "skip"; value.results[0].reason = "new skip"; },
    (value) => { value.results.pop(); },
    (value) => { value.pins.corpus = "changed"; },
    (value) => { value.engine = "other"; },
    (value) => { value.results.push(value.results[0]); },
    (value) => { value.results[0].outcome = "fail"; value.results[0].reason = "known gap"; },
  ]) {
    const changed = structuredClone(baseline);
    mutate(changed);
    assert.equal(checkBaseline(report, changed).ok, false);
  }
  assert.throws(() => baselineFor({ ...report, counts: { error: 1, pass: 1 } }), /infrastructure/);
  assert.throws(() => baselineFor({ ...report, counts: { error: 0, pass: 0 } }), /no passes/);
});

test("missing $DONE, async failure, and duplicate $DONE fail actual source execution", async (t) => {
  const bodies = {
    missing: "Promise.resolve(42);", failed: "$DONE(new TypeError('bad'));", duplicate: "$DONE(); $DONE();",
  };
  const localManifest = fixtureManifest(t, Object.fromEntries(Object.entries(bodies).map(([name, body]) =>
    [`${name}.js`, `/*---\nflags: [async]\n---*/\n${body}\n`])));
  const report = await runSuite({ ...reference, manifestPath: localManifest });
  assert.deepEqual(report.counts, { pass: 0, fail: 6, skip: 0, error: 0 });
});

test("unsupported host settings remain explicit skips and edited corpus bytes fail closed", async (t) => {
  const localManifest = fixtureManifest(t, {
    "blocking.js": "/*---\nflags: [CanBlockIsTrue]\n---*/\nthrow new Error('must not run');\n",
    "positive.js": "/*---\nflags: [noStrict]\n---*/\nassert.sameValue(1, 1);\n",
  });
  const report = await runSuite({ ...reference, manifestPath: localManifest });
  assert.deepEqual(report.counts, { pass: 1, fail: 0, skip: 2, error: 0 });
  assert.ok(report.results.filter((row) => row.outcome === "skip").every((row) => /can-block/.test(row.reason)));
  fs.appendFileSync(path.join(path.dirname(localManifest), "corpus/positive.js"), "throw new Error('edited');\n");
  await assert.rejects(runSuite({ ...reference, manifestPath: localManifest }), /corpus digest mismatch/);
});

test("process transport handles spawn errors, signals, timeouts, and output limits", async () => {
  const missing = await runProcess("/nonexistent-dwu034-evaluator", [], { timeoutMs: 1000 });
  assert.match(missing.error, /ENOENT/);
  const timeout = await runProcess(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { timeoutMs: 80 });
  assert.match(timeout.error, /timeout/);
  const signalled = await runProcess(process.execPath, ["-e", "process.kill(process.pid, 'SIGTERM')"]);
  assert.equal(signalled.signal, "SIGTERM");
  const overflow = await runProcess(process.execPath, ["-e", "process.stdout.write('x'.repeat(10000))"], { maxOutput: 100 });
  assert.equal(overflow.error, "output limit exceeded");
});

test("CLI checks reviewed results, writes the skip ledger, and never overwrites a baseline", async (t) => {
  const dir = temporary(t);
  const baselinePath = path.join(dir, "baseline.json");
  const reportPath = path.join(dir, "report.json");
  const args = ["--manifest", manifestPath, "--evaluator", process.execPath,
    "--evaluator-arg", "--experimental-vm-modules", "--evaluator-arg", reference.commandArgs[1],
    "--engine-id", "node-reference"];
  assert.equal(await main([...args, "--record-baseline", baselinePath]), 0);
  assert.equal(await main([...args, "--baseline", baselinePath, "--json-out", reportPath]), 0);
  assert.equal(await main([...args, "--baseline", baselinePath, "--filter", "positive", "--json-out", reportPath]), 1);
  const report = JSON.parse(fs.readFileSync(reportPath));
  assert.equal(report.counts.skip, 12);
  assert.equal(report.results.length, 14);
  await assert.rejects(main([...args, "--record-baseline", baselinePath]), /overwrite/);
  await assert.rejects(main([...args, "--baseline", baselinePath, "--json-out", baselinePath]), /paths must differ/);
  for (const bad of [[], ["--unknown"], ["--baseline"], ["--baseline", baselinePath, "--timeout-ms", "NaN"]]) {
    await assert.rejects(main(bad));
  }
});

test("a test's leading strict directive survives harness loading in both variants", async (t) => {
  const localManifest = fixtureManifest(t, {
    "strict-runtime.js": `/*---
---*/
"use strict";
assert.sameValue((function () { return this; })(), undefined);
`,
    "strict-parse.js": `/*---
negative: {phase: parse, type: SyntaxError}
---*/
"use strict";
with ({}) {}
`,
  });
  const report = await runSuite({ ...reference, manifestPath: localManifest });
  assert.deepEqual(report.counts, { pass: 4, fail: 0, skip: 0, error: 0 });
});

const keel = process.env.DWU034_EVALUATOR ? {
  command: process.env.DWU034_EVALUATOR, commandArgs: [], engine: "keel",
} : null;

for (const [name, transport] of [["reference", reference], ["Keel", keel]]) {
  test(`${name}: raw modules import relative fixtures without receiving harnesses`,
    { skip: !transport && "run via run_tests.sh to build the Keel evaluator" }, async (t) => {
      const localManifest = fixtureManifest(t, {
        "raw-module.js": `/*---
flags: [raw, module]
---*/
import { answer } from "./_dependency.js";
if (answer !== 42) throw new Error("relative fixture not loaded");
if (typeof assert !== "undefined") throw new Error("raw received harness");
`,
        "_dependency.js": "export const answer = 42;\n",
      }, ["_dependency.js"]);
      const report = await runSuite({ ...transport, manifestPath: localManifest });
      assert.deepEqual(report.counts, { pass: 1, fail: 0, skip: 0, error: 0 });
      assert.equal(report.results[0].id, "raw-module.js#raw");
    });
}

test("harness directive prologues and the strict test run as separate global scripts", async (t) => {
  const dir = temporary(t);
  const first = path.join(dir, "first.js"), second = path.join(dir, "second.js"), body = path.join(dir, "body.js");
  fs.writeFileSync(first, '"use strict"; var shared = 41;\n');
  fs.writeFileSync(second, 'shared += 1; var sloppyThis = (function () { return this; })();\n');
  fs.writeFileSync(body, 'if (shared !== 42 || sloppyThis === undefined || (function () { return this; })() !== undefined) throw new Error("script strictness leaked");\n');
  const result = await runProcess(reference.command, [...reference.commandArgs, body,
    "--harness", first, "--harness", second, "--strict"]);
  assert.equal(result.code, 0, result.stderr);
});

test("Keel compiles only the original test prologue and loads shared harness globals",
  { skip: !keel && "run via run_tests.sh to build the Keel evaluator" }, async (t) => {
    const dir = temporary(t);
    const helper = path.join(dir, "helper.js"), body = path.join(dir, "body.js");
    const source = '"use strict";\nif (shared !== 42) throw new Error("harness global missing");\n';
    fs.writeFileSync(helper, "var shared = 42;\n");
    fs.writeFileSync(body, source);
    for (const strict of [[], ["--strict"]]) {
      const args = [body, "--harness", helper, ...strict];
      const composed = await runProcess(keel.command, [...args, "--print-composed"]);
      assert.equal(composed.code, 0, composed.stderr);
      assert.equal(composed.stdout, `${strict.length ? '"use strict";\n' : ""}${source}\n\n`);
      const result = await runProcess(keel.command, args);
      assert.equal(result.code, 0, result.stderr);
    }
  });
