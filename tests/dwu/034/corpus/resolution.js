/*---
description: Missing exports fail in resolution rather than runtime
flags: [module]
negative: {phase: resolution, type: SyntaxError}
---*/
import { absent } from "./_dependency.js";
$DONOTEVALUATE();
