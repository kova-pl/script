/*---
description: A noStrict case runs once without a strict directive
flags: [noStrict]
---*/
assert.sameValue((function () { return this === undefined; })(), false);
