import { canonicalJson } from "../../tools/test262_corpus/lib/digest.mjs";

// Exclude timing, paths, and process output; retain every variant and skip reason.
export function baselineFor(report) {
  if (report.counts.error || !report.counts.pass) {
    throw new Error("cannot pin infrastructure failures or a run with no passes");
  }
  return {
    schema: "keel.test262-baseline.v1",
    engine: report.engine,
    pins: report.pins,
    results: report.results.map(({ id, outcome, reason, diagnostic }) => ({
      id, outcome, reason, diagnostic,
    })),
  };
}

export function checkBaseline(report, baseline) {
  const differences = [];
  if (baseline.schema !== "keel.test262-baseline.v1") differences.push("baseline schema mismatch");
  if (baseline.engine !== report.engine) differences.push("baseline engine mismatch");
  if (canonicalJson(baseline.pins) !== canonicalJson(report.pins)) differences.push("input pins changed");
  const expected = new Map();
  for (const row of baseline.results || []) {
    if (!row || typeof row.id !== "string" || expected.has(row.id) ||
        !["pass", "fail", "skip"].includes(row.outcome) ||
        typeof row.reason !== "string" || (row.outcome === "skip" && !row.reason.trim())) {
      differences.push("invalid or duplicate baseline row");
      continue;
    }
    expected.set(row.id, row);
  }
  for (const { id, outcome, reason, diagnostic } of report.results) {
    const actual = { id, outcome, reason, diagnostic };
    if (!expected.has(id)) differences.push(`unbaselined variant: ${id}`);
    else if (canonicalJson(expected.get(id)) !== canonicalJson(actual)) differences.push(`changed result: ${id}`);
    expected.delete(id);
  }
  for (const id of expected.keys()) differences.push(`missing variant: ${id}`);
  if (report.counts.error) differences.push("evaluator infrastructure errors");
  if (!report.counts.pass) differences.push("no passing variants executed");
  return { ok: differences.length === 0, differences };
}
