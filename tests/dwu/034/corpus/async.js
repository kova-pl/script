/*---
description: The official async harness completes after a promise job
flags: [async]
includes: [assert.js, doneprintHandle.js]
---*/
Promise.resolve(42).then(function (value) {
  try {
    assert.sameValue(value, 42);
    $DONE();
  } catch (error) {
    $DONE(error);
  }
}, $DONE);
