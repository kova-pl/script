import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { main } from "../../test262_runner/cli.mjs";
import { prepareSmoke } from "./smoke.mjs";

const smoke = prepareSmoke();
try {
  const args = process.argv.slice(2);
  if (!args.includes("--baseline") && !args.includes("--record-baseline")) {
    args.push("--baseline", fileURLToPath(new URL("./baseline.json", import.meta.url)));
  }
  process.exitCode = await main(["--manifest", smoke.manifestPath, ...args]);
} catch (error) {
  console.error(`error: ${error.message}`);
  process.exitCode = 1;
} finally {
  fs.rmSync(smoke.directory, { recursive: true, force: true });
}
