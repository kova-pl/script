// V8 reference transport for runner integration tests, never the Keel baseline.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const [file, ...args] = process.argv.slice(2);
const harnesses = [];
for (let index = 0; index < args.length; index += 1) {
  if (args[index] === "--harness") harnesses.push(args[++index]);
}
let source = args.includes("--strict") ? '"use strict";\n' : "";
source += fs.readFileSync(file, "utf8");
const context = vm.createContext({
  __keelDoneCalled: false, __keelAsyncError: null,
  print: (message) => console.log(message),
  $DONE: (error) => {
    context.__keelDoneCalled = true;
    if (error) context.__keelAsyncError = error;
  },
});

function fail(phase, error, code = phase === "parse" ? 2 : 1) {
  const name = error.name || error.constructor?.name || "Error";
  console.error(`PHASE:${phase}\nERR:${name}:${name}:${String(error.message).replaceAll("\n", "\\n")}`);
  process.exit(code);
}

let program;
try {
  program = args.includes("--module")
    ? new vm.SourceTextModule(source, { context, identifier: file })
    : new vm.Script(source, { filename: file });
} catch (error) { fail("parse", error); }
if (args.includes("--module")) {
  const cache = new Map([[file, program]]);
  try {
    await program.link((specifier, parent) => {
      const resolved = path.resolve(path.dirname(parent.identifier), specifier);
      if (!cache.has(resolved)) cache.set(resolved, new vm.SourceTextModule(fs.readFileSync(resolved, "utf8"), {
        context, identifier: resolved,
      }));
      return cache.get(resolved);
    });
  } catch (error) { fail("resolution", error); }
}
// Harness errors are transport failures, never expected test negatives.
for (const name of harnesses) {
  try {
    new vm.Script(fs.readFileSync(name, "utf8"), { filename: name }).runInContext(context);
  } catch (error) { fail("runtime", { name: "HostError", message: error.message }, 4); }
}
try {
  if (args.includes("--module")) await program.evaluate();
  else program.runInContext(context);
  await new Promise((resolve) => setImmediate(resolve));
  if (context.__keelAsyncError) throw context.__keelAsyncError;
  if (args.includes("--async") && !context.__keelDoneCalled) throw new Error("$DONE was not called");
} catch (error) { fail("runtime", error); }
