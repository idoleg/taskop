---
'taskop-shell': patch
'taskop-core': patch
'taskop-operations': patch
---

A value that starts with `-` is no longer read as an option: the commands for apt, curl, docker, systemctl, 1Password,
users, the hostname and the time zone put `--` before it, and so does `rsync` before the directories. A test that
matches the text of these commands needs the new text (`systemctl restart -- ssh`; in `docker login` and the `curl`
download the registry and the URL are now last), or `matches(command)`.
