/*---
description: Raw source receives no harness or directive
flags: [raw]
---*/
if (typeof assert !== "undefined" || typeof Test262Error !== "undefined") {
  throw new Error("raw source received a harness");
}
if ((function () { return this === undefined; })()) {
  throw new Error("raw source received a strict directive");
}
