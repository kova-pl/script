/*---
description: The official async failure hook preserves error names
flags: [async]
negative: {phase: runtime, type: TypeError}
---*/
$DONE(new TypeError("expected async error"));
