// Connect the official doneprintHandle.js print hook to keel-script-eval's
// completion state. Keep the official $DONE implementation unchanged.
var __test262DoneCount = 0;
__consolePrintHandle__ = function (message) {
  __test262DoneCount += 1;
  __keelDoneCalled = true;
  if (__test262DoneCount !== 1) {
    __keelAsyncError = new Test262Error("$DONE called more than once");
  } else if (message !== "Test262:AsyncTestComplete") {
    var prefix = "Test262:AsyncTestFailure:";
    var detail = message.slice(prefix.length);
    var colon = detail.indexOf(":");
    var name = detail.slice(0, colon);
    var ErrorConstructor = Error;
    if (name === "TypeError") ErrorConstructor = TypeError;
    else if (name === "SyntaxError") ErrorConstructor = SyntaxError;
    else if (name === "ReferenceError") ErrorConstructor = ReferenceError;
    else if (name === "RangeError") ErrorConstructor = RangeError;
    else if (name === "EvalError" && typeof EvalError === "function") ErrorConstructor = EvalError;
    else if (name === "URIError" && typeof URIError === "function") ErrorConstructor = URIError;
    var error = new ErrorConstructor(detail.slice(colon + 2));
    error.name = name;
    __keelAsyncError = error;
  }
};
