/*---
description: Official assertions run in both script variants
---*/
assert.sameValue(1 + 2, 3);
assert.sameValue(NaN, NaN);
assert.notSameValue(0, -0);
