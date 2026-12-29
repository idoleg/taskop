---
'taskop-shell': patch
'taskop-operations': patch
---

`archive(ctx).download` with `hashContent` no longer reads a file or directory name that starts with `-` as an option of
`find`: a name like `-delete` deleted files in the parent directory. The hash changes only when an `exclude` pattern
begins at the archived directory itself (`app/cache` or `*/cache` for `/srv/app`): it now leaves out the same files as
the archive does; before, it counted them.
