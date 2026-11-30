/*---
description: Strictness applies before the official harness
flags: [onlyStrict]
---*/
assert.sameValue((function () { return this === undefined; })(), true);
