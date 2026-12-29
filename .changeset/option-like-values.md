---
'taskop-shell': patch
'taskop-operations': patch
---

A value that starts with `-` is no longer read as an option: the commands for apt, curl, docker, systemctl, 1Password,
users, the hostname and the time zone put `--` before it. A test that matches the text of these commands needs the `--`
too (`systemctl restart -- ssh`), or `matches(command)`.
