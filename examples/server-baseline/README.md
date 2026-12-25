# A baseline for a new server

The first setup of a fresh server, `web1`, in one module, `baseline`. The target is Debian 12+ or Ubuntu 22.04+:
`KbdInteractiveAuthentication` in the sshd drop-in needs OpenSSH 8.7 or newer.

| Task | What it shows |
|------|---------------|
| [`baseline:packages`](src/tasks.ts) | `apt(ctx).upgrade({ full: true })`, with the lists updated first, and `apt(ctx).packages` for sudo and ufw (a minimal Debian has neither). |
| [`baseline:identity`](src/tasks.ts) | `hostname(ctx).set` with the host's name in the config, the `127.0.1.1` line of `/etc/hosts` with `file(ctx).line`, and `timezone(ctx).set` from a var. |
| [`baseline:deploy-user`](src/tasks.ts) | `user(ctx).ensure` with groups, shell and ssh keys; a sudoers file checked with `visudo` through `validate`; `connection(ctx).useRegular()`. |
| [`baseline:firewall`](src/tasks.ts) | `ufw(ctx).rules` for the ssh port of the host, then `ufw(ctx).enable`; a look at `ctx.mode.check` for a package another task installs. |
| [`baseline:sshd`](src/tasks.ts) | An sshd drop-in with `file(ctx).content`, checked on its own and then with the whole config, and a `defer`red restart ([`restart-ssh.ts`](src/restart-ssh.ts)) that runs `sshd -t` first. |
| [`baseline:reboot`](src/tasks.ts) | `reboot(ctx).ifRequired()`: a reboot only when the upgrade needs one (`/run/reboot-required`, a newer kernel). |

`firewall` and `sshd` are `dangerous`: taskop asks before they run, and so does a reboot. `--yes` answers every
question in advance; `baseline!` as the selector confirms only the two dangerous tasks.

## Not locking yourself out

A baseline changes the very things your connection depends on. The order of the module, and a few details, keep the
way in open:

1. **The deploy user comes before sshd.** `deploy-user` adds your keys and a sudoers file, and only then does
   `sshd` turn off root logins and passwords.
2. **The first run logs in as root, and switches to deploy as soon as it can.** `web1` has a `bootstrapConnection`
   with `root`, used by a `--bootstrap` run. At the end of `deploy-user`, `connection(ctx).useRegular()` moves the
   rest of the run to `deploy` with `sudo`, and fails the task if that connection doesn't answer. So `sshd` never
   shuts root out before `deploy` has proven it can log in, and since every later command goes through its `sudo`, a
   broken sudoers file would fail the next task first. Later runs connect as `deploy` from the start; a `--bootstrap`
   run after that falls back to `deploy` when root is refused.
3. **ufw gets the ssh rule before it is enabled.** The rule is for the port of the host's connection
   (`ctx.host.connection.port`), so a server whose sshd listens on 2222 gets `2222/tcp`, not `22/tcp`.
   `ufw(ctx).rules` adds the rules while ufw is still inactive (ufw keeps them), and only then does `ufw(ctx).enable`
   turn it on.
4. **sshd is checked before anything uses the new config.** The drop-in is checked on its own (`sshd -t -f` on the
   temporary file, through `validate`) before it replaces anything, then the whole config (`sshd -t`) right after:
   if that fails, the host fails before `reboot` could boot into a broken sshd. The deferred restart runs `sshd -t`
   once more, so the running sshd, with your connection, stays as it was whenever the config is broken. A restart
   doesn't drop sessions that are already open, the master connection of taskop included.
5. **The drop-in wins.** `Include /etc/ssh/sshd_config.d/*.conf` comes first in Debian's and Ubuntu's
   `sshd_config`, and sshd takes the first value of most keywords (all four here). `00-baseline.conf` is read before
   the `50-cloud-init.conf` of cloud images, which may allow passwords, and the main file stays as the package ships
   it.

Keep a second session open (or the console of your provider) during the first run anyway.

Deferred actions run after all the tasks of a host, so when the upgrade needs a reboot, `reboot` comes before
`restart-ssh`. The server boots with the new drop-in, which has already passed both checks; `restart-ssh` then
restarts sshd once more, which does no harm.

**The hostname.** `hostname(ctx).set` doesn't touch `/etc/hosts`, and with the old name left on its `127.0.1.1` line
sudo warns "unable to resolve host" on every command; `identity` points that line at the new name. On cloud images,
cloud-init may set the hostname from the provider's metadata at every boot: set `preserve_hostname: true` in its
config, or give the server its name at the provider. With `manage_etc_hosts`, cloud-init rewrites `/etc/hosts` too.

## Running it

Put your new server into `web1` in [`taskop.config.ts`](taskop.config.ts), and your own public key into
`authorizedKeys` in place of the fake one before the first run: after `baseline:sshd` it is the only way in. Then,
from a clone of the repository, after `pnpm install` and `pnpm build` in its root:

```bash
cd examples/server-baseline
pnpm taskop run baseline --bootstrap --check --diff   # as root: what would change
pnpm taskop run baseline --bootstrap                  # as root, then as deploy; asks before firewall, sshd, a reboot
pnpm taskop run baseline --yes                        # as deploy: all ok
```

The output below was captured with [`runCli`](../../packages/taskop/src/cli/run-cli.ts) on a fake runtime, against the
fake servers of [`server.fake.ts`](src/server.fake.ts): a real run needs a server you can reboot and lock yourself out of. That is why every duration is `0ms`.

### A fresh server: `--bootstrap --check --diff`

```
$ pnpm taskop run baseline --bootstrap --check --diff
Config taskop.config.ts loaded in 0 ms (node)
Plan (--check --diff --bootstrap):
  [web1] baseline:packages, baseline:identity, baseline:deploy-user, baseline:firewall!, baseline:sshd!, baseline:reboot
  ! baseline:firewall — enables the firewall: a wrong rule cuts off ssh
  ! baseline:sshd — changes how ssh logs in: root and passwords stop working

  vars:
    timezone        Etc/UTC                                                       default baseline:identity
    authorizedKeys  ["ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIFAKEFAKEFAKEFAKEFAKE…  config

[web1] connected, new connection  0ms

[web1] ▶ baseline:packages
[web1]     ~ apt update  would-change  0ms
[web1]   ~ apt dist-upgrade  would-change  0ms
[web1]   ~ apt packages: sudo, ufw  would-change  0ms
[web1] ~ baseline:packages  would-change  0ms

[web1] ▶ baseline:identity
[web1]   ~ hostname web1  would-change  0ms
[web1]   ~ line /etc/hosts: 127.0.1.1	web1  would-change  0ms
[web1]     --- /etc/hosts
[web1]     +++ /etc/hosts
[web1]     @@ -1,2 +1,2 @@
[web1]      127.0.0.1	localhost
[web1]     -127.0.1.1	debian
[web1]     +127.0.1.1	web1
[web1]   ✓ timezone Etc/UTC  ok  0ms
[web1] ~ baseline:identity  would-change  0ms

[web1] ▶ baseline:deploy-user
[web1]   ~ user deploy  would-change  0ms
[web1]   ✓ user deploy: groups sudo  ok  0ms
[web1]   ✓ user deploy: shell /bin/bash  ok  0ms
[web1]   ~ directory /home/deploy/.ssh  would-change  0ms
[web1]   ~ new file /home/deploy/.ssh/authorized_keys  would-change  0ms
[web1]     --- /home/deploy/.ssh/authorized_keys
[web1]     +++ /home/deploy/.ssh/authorized_keys
[web1]     @@ -1,0 +1,1 @@
[web1]     +ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIFAKEFAKEFAKEFAKEFAKEFAKEFAKE you@example.com
[web1]   ~ new file /etc/sudoers.d/deploy  would-change  0ms
[web1]     --- /etc/sudoers.d/deploy
[web1]     +++ /etc/sudoers.d/deploy
[web1]     @@ -1,0 +1,1 @@
[web1]     +deploy ALL=(ALL) NOPASSWD:ALL
[web1]   ~ use regular connection  would-change  0ms
[web1] ~ baseline:deploy-user  would-change  0ms

[web1] ▶ baseline:firewall
[web1]   ⚠ ufw is not installed yet: the firewall is checked after `baseline:packages` has run
[web1] ✓ baseline:firewall  ok  0ms

[web1] ▶ baseline:sshd
[web1]   ~ new file /etc/ssh/sshd_config.d/00-baseline.conf  would-change  0ms
[web1]     --- /etc/ssh/sshd_config.d/00-baseline.conf
[web1]     +++ /etc/ssh/sshd_config.d/00-baseline.conf
[web1]     @@ -1,0 +1,5 @@
[web1]     +# managed by taskop
[web1]     +PermitRootLogin no
[web1]     +PasswordAuthentication no
[web1]     +KbdInteractiveAuthentication no
[web1]     +X11Forwarding no
[web1] ~ baseline:sshd  would-change  0ms

[web1] ▶ baseline:reboot
[web1]   ✓ reboot if required  ok  0ms
[web1] ✓ baseline:reboot  ok  0ms
[web1] ■ would-change  0ms

Summary:
  [web1] ~ tasks: ok=2  changed=0  would-change=4  skipped=0  failed=0  0ms
Total time: 0ms
Log: .taskop/logs/2026-12-25T18-06-43.871Z-baseline.ndjson
```

Two things `--check` can't know on a fresh server:

- **The firewall.** ufw isn't installed yet, and its commands would fail with "not found". `firewall` looks at
  `ctx.mode.check` and whether the package is there, and warns and skips instead of failing the whole preview.
- **The reboot.** The upgrade hasn't run, so nothing asks for a reboot yet. In the real run the new kernel does, and
  `reboot` asks before it reboots, waits for the server to come back and goes on.

### The second run: all `ok`

```
$ pnpm taskop run baseline --yes
Config taskop.config.ts loaded in 0 ms (node)
Plan:
  [web1] baseline:packages, baseline:identity, baseline:deploy-user, baseline:firewall!, baseline:sshd!, baseline:reboot
  ! baseline:firewall — enables the firewall: a wrong rule cuts off ssh
  ! baseline:sshd — changes how ssh logs in: root and passwords stop working

  vars:
    timezone        Etc/UTC                                                       default baseline:identity
    authorizedKeys  ["ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIFAKEFAKEFAKEFAKEFAKE…  config

[web1] connected, new connection  0ms

[web1] ▶ baseline:packages
[web1]     ✓ apt update  ok  0ms
[web1]   ✓ apt dist-upgrade  ok  0ms
[web1]   ✓ apt packages: sudo, ufw  ok  0ms
[web1] ✓ baseline:packages  ok  0ms

[web1] ▶ baseline:identity
[web1]   ✓ hostname web1  ok  0ms
[web1]   ✓ line /etc/hosts: 127.0.1.1	web1  ok  0ms
[web1]   ✓ timezone Etc/UTC  ok  0ms
[web1] ✓ baseline:identity  ok  0ms

[web1] ▶ baseline:deploy-user
[web1]   ✓ user deploy  ok  0ms
[web1]   ✓ user deploy: groups sudo  ok  0ms
[web1]   ✓ user deploy: shell /bin/bash  ok  0ms
[web1]   ✓ directory /home/deploy/.ssh  ok  0ms
[web1]   ✓ file /home/deploy/.ssh/authorized_keys  ok  0ms
[web1]   ✓ file /etc/sudoers.d/deploy  ok  0ms
[web1]   ✓ use regular connection  ok  0ms
[web1] ✓ baseline:deploy-user  ok  0ms

[web1] ▶ baseline:firewall
[web1]   ✓ ufw default deny incoming  ok  0ms
[web1]   ✓ ufw default allow outgoing  ok  0ms
[web1]   ✓ ufw enable  ok  0ms
[web1] ✓ baseline:firewall  ok  0ms

[web1] ▶ baseline:sshd
[web1]   ✓ file /etc/ssh/sshd_config.d/00-baseline.conf  ok  0ms
[web1] ✓ baseline:sshd  ok  0ms

[web1] ▶ baseline:reboot
[web1]   ✓ reboot if required  ok  0ms
[web1] ✓ baseline:reboot  ok  0ms
[web1] ■ ok  0ms

Summary:
  [web1] ✓ tasks: ok=6  changed=0  skipped=0  failed=0  0ms
Total time: 0ms
Log: .taskop/logs/2026-12-25T16-26-34.674Z-baseline.ndjson
```

Nothing changed, so nothing was deferred: sshd isn't restarted and nothing reboots. `--yes` is still needed, because
the dangerous tasks ask before they run, not after they find something to change.

## Tests

[`tasks.test.ts`](src/tasks.test.ts) runs the tasks with `runTestTask` against the fake servers:

- the ssh rule is added before ufw is enabled, for port 22 and for a host whose sshd listens on 2222;
- `--check` on a fresh server warns, skips the firewall and runs no ufw command;
- the drop-in is checked with `sshd -t -f`, then `sshd -t`, and the restart is deferred; a broken whole config fails
  the host at once; an unchanged drop-in defers nothing;
- `restart-ssh` (a deferred action, run in a context of `createTestContext({ kind: 'deferred' })`) restarts only
  after `sshd -t` passes;
- the sudoers file goes through `visudo -cf`, `/etc/hosts` gets the new name, a needed reboot is `would-change` in
  check mode;
- every task is all `ok` on a configured server.

```bash
pnpm test:run
```
