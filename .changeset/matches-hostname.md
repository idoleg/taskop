---
'taskop-shell': patch
---

`matches(hostname)` and `matches(fileReplace)` of `taskop-shell/testing` find their commands: `hostname` was missed
always, `fileReplace` with a `backup`, whose script now has a line break before `mv`.
