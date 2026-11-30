import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadManifest } from "../../../tools/test262_corpus/lib/manifest.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));

// Reuse the repository's official bytes; keep independent smoke corpus pins.
export function prepareSmoke() {
  const pins = JSON.parse(fs.readFileSync(path.join(here, "smoke-manifest.json"), "utf8"));
  const manifest = structuredClone(loadManifest());
  if (manifest.upstream.commit !== pins.upstream || manifest.harness.expectedDigest !== pins.harness) {
    throw new Error("official smoke input pins changed");
  }
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "dwu-034-smoke-"));
  try {
    const source = path.resolve(here, "../../../tools/test262_corpus");
    fs.mkdirSync(path.join(directory, "pins"));
    for (const name of ["LICENSE.test262", "features.txt", "harness"]) {
      fs.cpSync(path.join(source, name), path.join(directory, "pins", name), { recursive: true });
    }
    fs.cpSync(path.join(here, "corpus"), path.join(directory, "corpus"), { recursive: true });
    manifest.license.path = "pins/LICENSE.test262";
    manifest.featureCatalog.path = "pins/features.txt";
    manifest.harness.root = "pins/harness";
    manifest.corpus.root = "corpus";
    manifest.corpus.fixtures = pins.fixtures;
    manifest.corpus.expectedDigest = pins.corpus;
    const manifestPath = path.join(directory, "manifest.json");
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    return { directory, manifestPath };
  } catch (error) {
    fs.rmSync(directory, { recursive: true, force: true });
    throw error;
  }
}
