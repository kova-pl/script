/*---
description: Modules resolve relative fixtures and use the official harness
flags: [module]
---*/
import { answer } from "./_dependency.js";
assert.sameValue(answer, 42);
