# Fixtures

Real command output, grouped by program. Tests read it through `taskop-shell/testing`.

## Format

A file starts with a header between `---` lines, followed by the command output byte for byte:

```text
---
command: df -B1 --output=size,used,avail -- /
date: 2026-10-31
os: Ubuntu 26.04 (resolute), amd64
description: The root on a virtual machine disk.
---
  1B-blocks        Used       Avail
50839412736 11001888768 39778963456
```

| Field | Meaning |
|---|---|
| `command` | The command that produced the output, anonymized. A multi-line one is written as `command: \|` with its lines indented by two spaces. |
| `date` | The day it was captured. |
| `os` | The system and architecture: `Debian 13 (trixie), arm64`. |
| `description` | Optional: what makes the case interesting, the Docker and Compose versions, what was changed by hand. |
| `exit` | Optional: the exit code of the command, `0` by default. |
| `stream` | Optional: where the output was printed — `stdout` (the default), `stderr`, or `both` for stdout and stderr together, joined as the operation joins them. |

A single-line value may be quoted YAML-style (`'…'` with `''` for a quote inside, or `"…"`): `readFixture` removes the
quotes. A `|` block stays as written.

`fixture(name)` returns only the output, `readFixture(name)` the header too, and `parseFixture(text)` parses the text of
a file. A fixture without a header can't be read; `src/fixtures.test.ts` checks that every file has one.

When a command and its answer are reused — in snapshot scenarios, in the tests of several tasks or operations — the
answer is a fixture, not a string in the test. A string is only for a one-off answer in a single test about an edge
case.

The output must not be reformatted: parsing is checked on whitespace and blank lines too. The only exception is
`stream: both`, where stdout and stderr are joined as the operation joins them.

## Names

Fixtures are grouped by program. To keep the number of folders down, a subcommand gets its own folder only when it has
many cases:

| Case | File name | Example |
|---|---|---|
| a subcommand with three cases or more | `<program>/<subcommand>/<case>.txt` | `systemctl/show/masked.txt` |
| a subcommand with one or two cases | `<program>/<subcommand>.<case>.txt` | `systemctl/failed.none.txt` |
| a program without subcommands | `<program>/<case>.txt` | `df/sd-card.txt`, `ss/resolved-stub.txt` |

Rules:

1. **A third case moves the subcommand into a folder.** `systemctl/failed.none.txt` becomes `systemctl/failed/none.txt`,
   and the references in tests change with the file.
2. **A case is named after what the output shows**, not after the machine: `df/sd-card.txt`, not `df/<host>.txt`. A
   fixture depends on the system and the program version, which the header records. Host names appear neither in paths
   nor in files.
3. **Another format of the same command goes next to it**, with a prefix: `docker/info.json-desktop.txt`. When the
   command moves to the new format, the fixtures of the old one are deleted and the prefix is dropped.
4. **`docker compose` is a program of its own:** `docker-compose/containers.many-services.txt`; `docker` holds only the
   commands of Docker itself.
5. **taskop's own scripts are grouped by what they read:** `file/state.existing.txt`, `user/state/existing.txt`,
   `invoking-user/deploy.txt` (the command `invokingUser`).
6. **The output of a command with several programs** belongs to the one responsible for the result:
   `openssl/certificate.valid.txt`.
7. **A catalog command finds its fixtures by its export name in kebab-case:** `missingPrograms` → `missing-programs/…`,
   `systemctlShow` → `systemctl/show.…` or `systemctl/show/…`, `pathExists` → `path/exists.…`. So a command is named
   `<program><Subcommand>`. Without a fixture the test fails.

## Where they come from

The scripts are taken from the code of the commands and run the way `taskop` runs them. The source is recorded in `os`
and `description`:

- **A container** — `debian:12-slim` on arm64 with real systemd as PID 1, kernel 7.0.14-linuxkit, Docker 29.9.2,
  Compose 5.6.1. Here any state can be set up: a failed unit, a masked service, recreated containers.
- **Real hosts** — Debian 13 on an arm64 single-board computer and Ubuntu 26.04 on virtual machines: real hardware and
  real load. The output is taken with `taskop exec` from the run logs in `.taskop/logs`.
- **The client machine** — commands `taskop` runs locally (`docker info`), and `docker compose` through `docker:29-cli`
  with the Docker Desktop socket.
- **Assembled from another fixture** — when an earlier script printed a program's lines byte for byte after a prefix:
  `ip/addresses/*`, `ip/default-routes/*`, `invoking-user/deploy`, `systemd-detect-virt/{none,kvm}` and
  `proc/device-tree-model.*` come from the removed fixtures of the facts script (`addr=`, `route=`, `user=`, …);
  `user/state/many-groups` and the `*.many-services` compose states come from the output of earlier scripts, where the
  same values were printed as lines or tab-separated. This is recorded in `description`.
- **How they are captured in the container** — by a script that calls `build` of the command from the package sources
  (Node strips the types itself) and runs the text through `docker exec <container> bash -c 'set -euo pipefail; …'`, as
  the core does; the header is written from the same command text. The container is `debian:12-slim` with
  `systemd systemd-sysv dbus ufw iptables sudo curl …`, `--privileged --cgroupns=host`, `CMD /sbin/init`; for compose,
  `docker:29-cli` with the Docker Desktop socket and a demo project (redis and alpine).
- **Generated** — only when the output can't be obtained from either the container or a host: from the program's
  documentation, marked in `description` (`proc/boot-id.after-reboot` — the second boot of the kernel; `op/*` —
  1Password CLI 2; `hostnamectl/set-hostname.same-name`, `timedatectl/set-ntp.enabled` — success without output;
  `docker/image-ids.new-image` — `image-ids.many-services` after `docker pull` of one image).

## Anonymizing

No real data may get into files taken from hosts. Before adding such output, replace:

- the names of hosts, users, services, containers and images: `node-1`, `deploy`, `app-billing-api-1`,
  `registry.example.com/acme/shop-api`;
- public IPs with documentation addresses: `203.0.113.10`, global IPv6 with `2001:db8::…`;
- the addresses of hosts in a local network with sample ones from one network `192.168.1.0/24`: `192.168.1.10`, the
  gateway `192.168.1.1`, `brd 192.168.1.255`; `fe80::…` derived from a MAC with `fe80::1`, `fe80::2`, … per interface,
  MACs with `02:00:00:00:00:01`. Ranges (`192.168.0.0/24` in `ufw` rules) and Docker's default addresses
  (`172.17.0.1/16`) stay;
- non-standard ports with others of the same length, so alignment and format are kept. `22`, `53`, `80` and `443` stay;
- `sha256` digests, container IDs, `br-…` and `veth…` with hashes. Replace one value the same way everywhere:
  whether an image's digest matches between the registry and the host is part of what the parsers and operations
  compare;
- `Labels` and `Command` in `docker ps --format json` are shortened: they hold foreign metadata and paths.

Secrets never get into fixtures. That is why `docker inspect` is captured only with the fields needed: the full
`{{json .}}` holds `Env`.
