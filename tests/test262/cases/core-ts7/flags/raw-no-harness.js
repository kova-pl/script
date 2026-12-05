// Copyright 2026 Huayu Ji and Kovar Contributors
// SPDX-License-Identifier: Apache-2.0 OR MIT

/*---
description: Raw tests run without standard or requested harness files
esid: sec-test262-raw
features: [test262-flags]
flags: [raw]
includes: [assert.js]
---*/
if (typeof Test262Error !== "undefined") {
  throw new Error("raw test unexpectedly loaded a harness file");
}
