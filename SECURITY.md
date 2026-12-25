# Security policy

## Reporting a vulnerability

Please report a vulnerability privately, not in a public issue: on GitHub, open the repository's
[Security tab](https://github.com/idoleg/taskop/security) and choose **Report a vulnerability**. The report goes to
the maintainer only, and the fix is discussed in a private advisory until it is released.

Say what is affected (package and version), how to reproduce it and what an attacker gains. You should get an answer
within a week.

## Scope

taskop runs commands on your hosts over SSH, often as root through `sudo`, with the config and the tasks as code on
your machine. So the things that matter most are:

- **Command injection**: a value that escapes its quoting in a command built by `taskop-shell`, the core or an
  operation, and runs as something else on the host.
- **Secrets**: a registered secret that shows up unmasked in the console, the run log (`.taskop/logs`), an error
  message or a command line visible to other users of the host.
- **Files and permissions**: an operation that writes a file with wider permissions or another owner than asked, or
  outside the path it was given.
- **The SSH layer**: anything that weakens how taskop calls the system `ssh` (host key checks, the ControlMaster
  sockets in `.taskop/cm`).

Out of scope: what your own task code does (taskop runs it as written), a config or a dependency you install that is
malicious, and the security of the hosts and of your SSH setup themselves.

## Supported versions

taskop is pre-1.0: only the latest `0.x` release gets security fixes. The four packages are released together with
the same version.
