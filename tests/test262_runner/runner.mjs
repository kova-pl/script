import { spawn } from "node:child_process";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { loadCorpus } from "../../tools/test262_corpus/lib/manifest.mjs";
import { filterCases } from "../../tools/test262_corpus/lib/filter.mjs";
import { sha256 } from "../../tools/test262_corpus/lib/digest.mjs";

export const ASYNC_HOST = fileURLToPath(new URL("./async-host.js", import.meta.url));

export function variants(testCase) {
  const flags = new Set(testCase.flags);
  if (flags.has("raw")) return ["raw"];
  if (flags.has("module")) return ["module"];
  if (flags.has("onlyStrict")) return ["strict"];
  if (flags.has("noStrict")) return ["sloppy"];
  return ["sloppy", "strict"];
}

export function evaluatorArgs(corpus, testCase, variant) {
  const args = [testCase.absolutePath];
  if (!testCase.flags.includes("raw")) {
    const names = [...corpus.manifest.harness.standard, ...testCase.includes];
    // Includes retain source order; standard and async helpers execute once.
    if (testCase.flags.includes("async")) names.push("doneprintHandle.js");
    for (const name of new Set(names)) {
      const file = corpus.harness.files.find((entry) => entry.path === name);
      if (!file) throw new Error(`missing verified harness: ${name}`);
      args.push("--harness", file.absolutePath);
    }
    if (testCase.flags.includes("async")) args.push("--harness", ASYNC_HOST);
  }
  if (variant === "strict") args.push("--strict");
  if (testCase.flags.includes("module")) args.push("--module");
  if (testCase.flags.includes("async")) args.push("--async");
  return args;
}

export function runProcess(command, args, { timeoutMs = 30000, maxOutput = 1024 * 1024 } = {}) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "", stderr = "", error = null;
    let size = 0;
    const stop = (message) => { error = message; child.kill("SIGKILL"); };
    const timer = setTimeout(() => stop(`timeout after ${timeoutMs}ms`), timeoutMs);
    for (const [stream, name] of [[child.stdout, "stdout"], [child.stderr, "stderr"]]) {
      stream.setEncoding("utf8");
      stream.on("data", (chunk) => {
        size += Buffer.byteLength(chunk);
        if (size > maxOutput) { stop("output limit exceeded"); return; }
        if (name === "stdout") stdout += chunk;
        else stderr += chunk;
      });
    }
    child.on("error", (cause) => { error = cause.message; });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal, stdout, stderr, error });
    });
  });
}

export function classify(testCase, execution) {
  const { code, signal, stdout, stderr, error } = execution;
  const phases = [...stderr.matchAll(/^PHASE:(parse|resolution|runtime)\r?$/gm)];
  const errors = [...stderr.matchAll(/^ERR:([^:\r\n]+):([^:\r\n]+):(.*)\r?$/gm)];
  const diagnostic = phases.length === 1 && errors.length === 1
    ? { phase: phases[0][1], name: errors[0][1], kind: errors[0][2] } : null;
  const result = (outcome, reason) => ({ outcome, reason, diagnostic });
  if (error || signal || ![0, 1, 2].includes(code)) {
    return result("error", error || `evaluator terminated: ${signal || code}`);
  }
  if (code !== 0 && !diagnostic) return result("error", "missing or ambiguous evaluator diagnostic");
  if (code === 0 && (phases.length || errors.length)) return result("error", "diagnostic on successful exit");
  if (diagnostic && code !== (diagnostic.phase === "parse" ? 2 : 1)) {
    return result("error", "exit code does not match diagnostic phase");
  }
  // Resource/host failures must never become a pinned language failure.
  if (diagnostic?.kind === "HostError" || diagnostic?.kind === "FuelExhausted" ||
      diagnostic?.kind === "MemoryQuotaExceeded") return result("error", "evaluator infrastructure failure");
  const completions = stdout.split(/\r?\n/).filter((line) => line === "Test262:AsyncTestComplete");
  if (/^Test262:AsyncTestFailure:/m.test(stdout) || completions.length > 1) {
    return result("fail", "async completion failed or was repeated");
  }
  if (testCase.negative) {
    const { phase, type } = testCase.negative;
    const expectedCode = phase === "parse" ? 2 : 1;
    return code === expectedCode && diagnostic?.phase === phase && diagnostic?.name === type
      ? result("pass", "") : result("fail", `expected ${phase} ${type} (exit ${expectedCode})`);
  }
  return code === 0 ? result("pass", "") : result("fail", `unexpected ${diagnostic.name}`);
}

export async function runSuite({
  manifestPath, corpusDir, command, commandArgs = [], engine = "keel",
  filters = {}, skips = [], timeoutMs = 30000,
}) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) throw new Error("invalid timeoutMs");
  const corpus = loadCorpus({ manifestPath, corpusDir });
  const selected = new Set(filterCases(corpus.cases, filters).map((testCase) => testCase.path));
  const plans = corpus.cases.flatMap((testCase) => variants(testCase).map((variant) => ({
    testCase, variant, id: `${testCase.path}#${variant}`,
  })));
  const ids = new Set(plans.map((plan) => plan.id));
  const skipMap = new Map();
  if (!Array.isArray(skips)) throw new Error("skips must be an array");
  for (const skip of skips) {
    if (!skip || !ids.has(skip.id) || skipMap.has(skip.id) ||
        typeof skip.reason !== "string" || !skip.reason.trim()) {
      throw new Error(`invalid, duplicate, or stale skip: ${JSON.stringify(skip)}`);
    }
    skipMap.set(skip.id, skip.reason);
  }
  const results = [];
  for (const { testCase, variant, id } of plans) {
    let reason = skipMap.get(id);
    if (!selected.has(testCase.path)) reason = reason || "excluded by selection filters";
    if (!reason && testCase.flags.some((flag) => flag.startsWith("CanBlockIs"))) {
      reason = "evaluator does not implement the Test262 can-block host setting";
    }
    if (reason) {
      results.push({ id, outcome: "skip", reason, diagnostic: null });
      continue;
    }
    const args = evaluatorArgs(corpus, testCase, variant);
    const execution = await runProcess(command, [...commandArgs, ...args], { timeoutMs });
    results.push({ id, ...classify(testCase, execution), ...execution });
  }
  const counts = Object.fromEntries(["pass", "fail", "skip", "error"].map((outcome) =>
    [outcome, results.filter((result) => result.outcome === outcome).length]));
  return {
    schema: "keel.test262-results.v1", engine,
    pins: {
      upstream: corpus.manifest.upstream.commit,
      corpus: corpus.digest,
      harness: corpus.harness.digest,
      asyncHost: sha256(fs.readFileSync(ASYNC_HOST)),
    },
    counts, results,
  };
}
