#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { baselineFor, checkBaseline } from "./baseline.mjs";
import { runProcess, runSuite } from "./runner.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));

export async function main(argv) {
  const options = {}, filters = {}, commandArgs = [];
  let baselinePath, recordPath, jsonOut, skipPath, tempDir;
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (flag === "--help") {
      console.log(`Usage: node tests/test262_runner/cli.mjs [options]
  --manifest PATH          Verified DWU-017 manifest (default: pinned corpus)
  --corpus-dir PATH        Corpus override; must match the manifest digest
  --baseline PATH          Compare every variant against reviewed results
  --record-baseline PATH   Explicitly create a NEW baseline for review
  --json-out PATH          Full results, process diagnostics, and all skips
  --skips PATH             JSON array of exact {id, reason} skip entries
  --filter TEXT            Path selection; excluded variants remain in results
  --evaluator PATH         Prebuilt scoped evaluator (otherwise builds via KOVA_BIN)
  --evaluator-arg TEXT      Repeatable evaluator command prefix argument
  --engine-id TEXT         Baseline engine identity (default: keel)
  --timeout-ms N           Per-variant timeout (default: 30000)`);
      return 0;
    }
    if (!["--manifest", "--corpus-dir", "--baseline", "--record-baseline", "--json-out",
      "--skips", "--filter", "--evaluator", "--evaluator-arg", "--engine-id", "--timeout-ms"].includes(flag)) {
      throw new Error(`unknown option: ${flag}`);
    }
    const value = argv[++index];
    if (value === undefined || value === "") throw new Error(`${flag} requires a value`);
    switch (flag) {
      case "--manifest": options.manifestPath = path.resolve(value); break;
      case "--corpus-dir": options.corpusDir = path.resolve(value); break;
      case "--baseline": baselinePath = path.resolve(value); break;
      case "--record-baseline": recordPath = path.resolve(value); break;
      case "--json-out": jsonOut = path.resolve(value); break;
      case "--skips": skipPath = path.resolve(value); break;
      case "--filter": filters.pathIncludes = value; break;
      case "--evaluator": options.command = path.resolve(value); break;
      case "--evaluator-arg": commandArgs.push(value); break;
      case "--engine-id": options.engine = value; break;
      case "--timeout-ms": options.timeoutMs = Number(value); break;
    }
  }
  if (Boolean(baselinePath) === Boolean(recordPath)) {
    throw new Error("choose exactly one of --baseline or --record-baseline");
  }
  if (options.timeoutMs !== undefined && (!Number.isSafeInteger(options.timeoutMs) || options.timeoutMs < 1)) {
    throw new Error("--timeout-ms must be a positive integer");
  }
  const baseline = baselinePath ? JSON.parse(fs.readFileSync(baselinePath, "utf8")) : null;
  const skips = skipPath ? JSON.parse(fs.readFileSync(skipPath, "utf8")) : [];
  if (recordPath && fs.existsSync(recordPath)) throw new Error("refusing to overwrite an existing baseline");
  if (jsonOut && (jsonOut === baselinePath || jsonOut === recordPath)) throw new Error("result and baseline paths must differ");
  try {
    if (!options.command) {
      tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "kova-test262-runner-"));
      options.command = path.join(tempDir, "evaluator");
      const build = await runProcess(process.env.KOVA_BIN || process.env.KEEL_BIN || process.env.KEELC || "kova", [
        "build", "-O2", path.join(root, "tests/test262_runner/evaluator.kova"), "-o", options.command,
      ], { timeoutMs: 180000, maxOutput: 16 * 1024 * 1024 });
      if (build.code !== 0 || build.error || build.signal) {
        throw new Error(`evaluator build failed: ${build.error || build.stderr || build.signal || build.code}`);
      }
    }
    const report = await runSuite({ ...options, commandArgs, filters, skips });
    report.gate = baseline ? checkBaseline(report, baseline) : { ok: false, differences: ["baseline capture requires review"] };
    if (jsonOut) fs.writeFileSync(jsonOut, `${JSON.stringify(report, null, 2)}\n`);
    if (recordPath) fs.writeFileSync(recordPath, `${JSON.stringify(baselineFor(report), null, 2)}\n`, { flag: "wx" });
    console.log(JSON.stringify({ ...report.counts, gate: report.gate }));
    for (const row of report.results) {
      if (row.outcome !== "pass") console.log(`${row.outcome.toUpperCase()} ${row.id}: ${row.reason}`);
    }
    return recordPath ? 0 : report.gate.ok ? 0 : 1;
  } finally {
    if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }).catch((error) => {
    console.error(`error: ${error.message}`);
    process.exitCode = 1;
  });
}
