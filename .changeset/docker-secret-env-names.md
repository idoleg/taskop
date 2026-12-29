---
'taskop-shell': patch
'taskop': patch
---

`dockerRun` and `dockerComposeExec` of `taskop-shell` reject a name in `secretEnvNames` that isn't a valid variable name
(`shell.docker.invalid-env-names`): it became part of the script that reads the secrets.
