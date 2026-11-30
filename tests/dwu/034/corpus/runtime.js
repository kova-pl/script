/*---
description: A runtime negative must preserve the thrown error type
flags: [noStrict]
negative: {phase: runtime, type: TypeError}
---*/
null();
