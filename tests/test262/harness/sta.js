// Copyright (C) 2012 Ecma International. All rights reserved.
// SPDX-License-Identifier: BSD-3-Clause
// This code is governed by the BSD-3-Clause license found in tools/test262_corpus/LICENSE.test262.

// Test262 standalone harness support.

function Test262Error(message) {
  this.message = message || "";
}

Test262Error.prototype.name = "Test262Error";
Test262Error.prototype.toString = function() {
  return "Test262Error: " + this.message;
};

Test262Error.thrower = function(message) {
  throw new Test262Error(message);
};

function $ERROR(message) {
  throw new Test262Error(message);
}

function $DONOTEVALUATE() {
  throw new Test262Error("This statement should not be evaluated.");
}
