---
'taskop-shell': patch
'taskop-operations': patch
---

`archive(ctx).download` with `hashContent` no longer reads a file or directory name that starts with `-` as an option of
`find`: a name like `-delete` deleted files in the parent directory. The hashes stay the same.
