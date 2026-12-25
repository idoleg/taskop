# Files and `ensure`

A small app laid out the way it would be on a server, but under `sandbox/` on your own machine
(`localHost`), with no sudo. It shows:

- `file(ctx).directory` — the directories of the app ([`layout`](src/tasks.ts));
- `file(ctx).content` with a template that is just a function ([`config`](src/tasks.ts), [`app-config.ts`](src/app-config.ts));
- `file(ctx).line` and `file(ctx).block` in a file someone else owns, the system's `etc/hosts` ([`hosts`](src/tasks.ts));
- `file(ctx).tree` — a local directory uploaded as a release ([`release`](src/tasks.ts), [`site/`](site));
- an idempotent step of your own: an operation over your own commands, built on
  `ensure(ctx, { name, check, apply, diff })` ([`symlink.ts`](src/symlink.ts), [`symlink-commands.ts`](src/symlink-commands.ts));
- reacting to `result.changed` with `defer`: the app restarts once at the end, only when something changed
  ([`restart-app.ts`](src/restart-app.ts));
- vars: `root` from the config, `port` and `version` with defaults in the tasks' schemas ([`taskop.config.ts`](taskop.config.ts)).

Every path is under the `root` var, `sandbox` (relative to the config). On a server the same tasks would take `/`.

## Running it

The file operations call GNU `stat`, `sha256sum` and `cp` on the host, so the local machine has to be Linux. From a
clone of the repository, after `pnpm install` and `pnpm build` in its root:

```bash
cd examples/files-and-ensure
pnpm sandbox                          # first: a fresh "server", sandbox/ with only the system's etc/hosts (from seed/)
pnpm taskop run app --check --diff    # what would change, with diffs; changes nothing
pnpm taskop run app                   # apply
pnpm taskop run app                   # again: everything is ok
```

On macOS, run taskop in a Linux container with the repository mounted at `/repo`. `pnpm sandbox` still runs first, on
the Mac; then a shell function stands in for `pnpm taskop`:

```bash
cd examples/files-and-ensure
taskop() {
  docker run --rm -it --user node -v "$PWD/../..":/repo -w /repo/examples/files-and-ensure \
    node:22-bookworm-slim node node_modules/taskop/dist/cli/index.js "$@"
}

pnpm sandbox
taskop run app --check --diff
taskop run app
taskop run app
```

That is how the output below was captured, which is why the paths start with `/repo`.

### 1. Preview: `--check --diff`

`--check` runs every `check` and the read-only commands, and stops before anything changes. `--diff` adds what each
step would change: the new config, the line and the block in `etc/hosts`, the files of the release and the symlink.

```
$ pnpm taskop run app --check --diff
Config taskop.config.ts loaded in 170 ms (node)
Plan (--check --diff):
  [local] app:layout, app:config, app:hosts, app:release

  vars:
    root     sandbox  config
    port     8080     default app:config
    version  1.0.0    default app:release

[local] connected, new connection  9ms

[local] ▶ app:layout
[local]   ~ directory /repo/examples/files-and-ensure/sandbox/srv/app/releases  would-change  6ms
[local]   ~ directory /repo/examples/files-and-ensure/sandbox/srv/app/tmp  would-change  3ms
[local] ~ app:layout  would-change  10ms

[local] ▶ app:config
[local]   ~ new file /repo/examples/files-and-ensure/sandbox/etc/app.conf  would-change  0ms
[local]     --- /repo/examples/files-and-ensure/sandbox/etc/app.conf
[local]     +++ /repo/examples/files-and-ensure/sandbox/etc/app.conf
[local]     @@ -1,0 +1,4 @@
[local]     +# managed by taskop
[local]     +[server]
[local]     +domain = app.example.com
[local]     +port = 8080
[local] ~ app:config  would-change  5ms

[local] ▶ app:hosts
[local]   ~ line /repo/examples/files-and-ensure/sandbox/etc/hosts: 127.0.0.1	app.example.com  would-change  10ms
[local]     --- /repo/examples/files-and-ensure/sandbox/etc/hosts
[local]     +++ /repo/examples/files-and-ensure/sandbox/etc/hosts
[local]     @@ -4,4 +4,5 @@
[local]      # The following lines are desirable for IPv6 capable hosts
[local]      ::1	localhost ip6-localhost ip6-loopback
[local]      ff02::1	ip6-allnodes
[local]      ff02::2	ip6-allrouters
[local]     +127.0.0.1	app.example.com
[local]   ~ block /repo/examples/files-and-ensure/sandbox/etc/hosts: internal  would-change  8ms
[local]     --- /repo/examples/files-and-ensure/sandbox/etc/hosts
[local]     +++ /repo/examples/files-and-ensure/sandbox/etc/hosts
[local]     @@ -4,4 +4,8 @@
[local]      # The following lines are desirable for IPv6 capable hosts
[local]      ::1	localhost ip6-localhost ip6-loopback
[local]      ff02::1	ip6-allnodes
[local]      ff02::2	ip6-allrouters
[local]     +# BEGIN taskop: internal
[local]     +10.0.0.5	db.internal
[local]     +10.0.0.6	cache.internal
[local]     +# END taskop: internal
[local] ~ app:hosts  would-change  20ms

[local] ▶ app:release
[local]   ~ copy files: rm -rf -- /repo/examples/files-and-ensure/sandbox/srv/app/releases/1.0.0.taskop-staging && mkdir -p -- /repo/examples/files-and-ensure/sandbox/srv/app/releases/1.0.0.taskop-staging  would-change  0ms
[local]   ~ new file /repo/examples/files-and-ensure/sandbox/srv/app/releases/1.0.0/index.html  would-change  0ms
[local]     --- index.html
[local]     +++ index.html
[local]     @@ -1,0 +1,3 @@
[local]     +<!doctype html>
[local]     +<title>app.example.com</title>
[local]     +<h1>Hello from app.example.com</h1>
[local]   ~ new file /repo/examples/files-and-ensure/sandbox/srv/app/releases/1.0.0/robots.txt  would-change  0ms
[local]     --- robots.txt
[local]     +++ robots.txt
[local]     @@ -1,0 +1,2 @@
[local]     +User-agent: *
[local]     +Disallow:
[local]   ~ new file /repo/examples/files-and-ensure/sandbox/srv/app/releases/1.0.0/version.txt  would-change  0ms
[local]     --- version.txt
[local]     +++ version.txt
[local]     @@ -1,0 +1,1 @@
[local]     +1.0.0
[local]   ~ apply /repo/examples/files-and-ensure/sandbox/srv/app/releases/1.0.0  would-change  0ms
[local]   ~ mkdir -p: mkdir -p -- /repo/examples/files-and-ensure/sandbox/srv/app/releases/1.0.0  would-change  3ms
[local]   ~ new file /repo/examples/files-and-ensure/sandbox/srv/app/releases/1.0.0/.taskop-manifest.json  would-change  0ms
[local]     --- /repo/examples/files-and-ensure/sandbox/srv/app/releases/1.0.0/.taskop-manifest.json
[local]     +++ /repo/examples/files-and-ensure/sandbox/srv/app/releases/1.0.0/.taskop-manifest.json
[local]     @@ -1,0 +1,9 @@
[local]     +{
[local]     +	"files": {
[local]     +		"index.html": "24336c9e29be5ac7e72016c26a80b8a58353ddbc06ae0d567ccd8804d86f84ea",
[local]     +		"robots.txt": "e5c4b84484ee4216e9373be99380320c25dd94805f99f0a805846f087636553f",
[local]     +		"version.txt": "59854984853104df5c353e2f681a15fc7924742f9a2e468c29af248dce45ce03"
[local]     +	},
[local]     +	"directories": [],
[local]     +	"appliedAt": "2026-12-25T15:18:35.922Z"
[local]     +}
[local]   ~ symlink /repo/examples/files-and-ensure/sandbox/srv/app/current → releases/1.0.0  would-change  8ms
[local]     --- /repo/examples/files-and-ensure/sandbox/srv/app/current
[local]     +++ /repo/examples/files-and-ensure/sandbox/srv/app/current
[local]     @@ -1,0 +1,1 @@
[local]     +releases/1.0.0
[local] ~ app:release  would-change  40ms
[local] ■ would-change  78ms

Summary:
  [local] ~ tasks: ok=0  changed=0  would-change=4  skipped=0  failed=0  78ms
Total time: 91ms
Log: .taskop/logs/2026-12-25T15-18-35.849Z-app.ndjson
```

- The `symlink` step is the operation of this example: its `check` read the link with a read-only command, and its
  `diff` printed the old target (none) against the new one.
- `file(ctx).tree` makes one step per file, so each has its own diff, then the steps that move them into place and
  write the manifest: the list of files it put there, so a later run deletes only those, never a file it didn't
  upload.
- Check mode currently also prints the internal staging steps of `tree` (`copy files: rm -rf …taskop-staging …`,
  `mkdir -p: …`). They are internal and don't run in check mode; making them quiet is tracked in
  [issue #5](https://github.com/idoleg/taskop/issues/5).
- Nothing ran `defer`: the results are `would-change`, not `changed`, so no restart is requested for a change that
  didn't happen.

### 2. Apply

```
$ pnpm taskop run app
Config taskop.config.ts loaded in 161 ms (node)
Plan:
  [local] app:layout, app:config, app:hosts, app:release

  vars:
    root     sandbox  config
    port     8080     default app:config
    version  1.0.0    default app:release

[local] connected, new connection  7ms

[local] ▶ app:layout
[local]     mkdir -p  5ms
[local]   ✓ directory /repo/examples/files-and-ensure/sandbox/srv/app/releases  changed  11ms
[local]     mkdir -p  6ms
[local]   ✓ directory /repo/examples/files-and-ensure/sandbox/srv/app/tmp  changed  10ms
[local] ✓ app:layout  changed  23ms

[local] ▶ app:config
[local]   ✓ new file /repo/examples/files-and-ensure/sandbox/etc/app.conf  changed  12ms
[local] ✓ app:config  changed  19ms

[local] ▶ app:hosts
[local]     ✓ file /repo/examples/files-and-ensure/sandbox/etc/hosts  changed  11ms
[local]   ✓ line /repo/examples/files-and-ensure/sandbox/etc/hosts: 127.0.0.1	app.example.com  changed  32ms
[local]     ✓ file /repo/examples/files-and-ensure/sandbox/etc/hosts  changed  10ms
[local]   ✓ block /repo/examples/files-and-ensure/sandbox/etc/hosts: internal  changed  29ms
[local] ✓ app:hosts  changed  63ms

[local] ▶ app:release
[local]   ✓ new file /repo/examples/files-and-ensure/sandbox/srv/app/releases/1.0.0/index.html  changed  5ms
[local]   ✓ new file /repo/examples/files-and-ensure/sandbox/srv/app/releases/1.0.0/robots.txt  changed  6ms
[local]   ✓ new file /repo/examples/files-and-ensure/sandbox/srv/app/releases/1.0.0/version.txt  changed  6ms
[local]     move files  14ms
[local]   ✓ apply /repo/examples/files-and-ensure/sandbox/srv/app/releases/1.0.0  changed  15ms
[local]   ✓ mkdir -p  ok  5ms
[local]   ✓ new file /repo/examples/files-and-ensure/sandbox/srv/app/releases/1.0.0/.taskop-manifest.json  changed  7ms
[local]     ln -sfn  2ms
[local]   ✓ symlink /repo/examples/files-and-ensure/sandbox/srv/app/current → releases/1.0.0  changed  10ms
[local] ✓ app:release  changed  82ms
[local] ▶ deferred restart-app
[local]   $ touch -- /repo/examples/files-and-ensure/sandbox/srv/app/tmp/restart.txt  3ms
[local] ✓ deferred restart-app  changed  5ms
[local] ■ changed  197ms

Summary:
  [local] ✓ tasks: ok=0  changed=5  skipped=0  failed=0  197ms  deferred: restart-app
Total time: 208ms
Log: .taskop/logs/2026-12-25T15-18-44.902Z-app.ndjson
```

- The changing commands are shown under their steps (`mkdir -p`, `ln -sfn`); the read-only ones only with `--verbose`.
- `line` and `block` write the whole file through `file(ctx).content`, keeping its mode and owner: that is the nested
  `file …/etc/hosts` step under each.
- `config` and `release` both asked for `restart-app`, and it ran once, after the last task.

### 3. Again: everything is `ok`

```
$ pnpm taskop run app
Config taskop.config.ts loaded in 176 ms (node)
Plan:
  [local] app:layout, app:config, app:hosts, app:release

  vars:
    root     sandbox  config
    port     8080     default app:config
    version  1.0.0    default app:release

[local] connected, new connection  8ms

[local] ▶ app:layout
[local]   ✓ directory /repo/examples/files-and-ensure/sandbox/srv/app/releases  ok  7ms
[local]   ✓ directory /repo/examples/files-and-ensure/sandbox/srv/app/tmp  ok  5ms
[local] ✓ app:layout  ok  15ms

[local] ▶ app:config
[local]   ✓ file /repo/examples/files-and-ensure/sandbox/etc/app.conf  ok  0ms
[local] ✓ app:config  ok  6ms

[local] ▶ app:hosts
[local]   ✓ line /repo/examples/files-and-ensure/sandbox/etc/hosts: 127.0.0.1	app.example.com  ok  10ms
[local]   ✓ block /repo/examples/files-and-ensure/sandbox/etc/hosts: internal  ok  9ms
[local] ✓ app:hosts  ok  20ms

[local] ▶ app:release
[local]   ✓ symlink /repo/examples/files-and-ensure/sandbox/srv/app/current → releases/1.0.0  ok  4ms
[local] ✓ app:release  ok  21ms
[local] ■ ok  65ms

Summary:
  [local] ✓ tasks: ok=4  changed=0  skipped=0  failed=0  65ms
Total time: 76ms
Log: .taskop/logs/2026-12-25T15-18-46.342Z-app.ndjson
```

Every `check` found the state right, so no `apply` ran and nothing asked for a restart. `file(ctx).tree` reports
nothing when no file differs.

### Try next

- `pnpm taskop run app:release --with-deps --var version=1.1.0 --check --diff` — a new release: its files, and
  `current` moving from the old target to the new one. `--with-deps` adds `app:layout`, which `release` depends on:

  ```
  [local]   ~ symlink /repo/examples/files-and-ensure/sandbox/srv/app/current → releases/1.1.0  would-change  4ms
  [local]     --- /repo/examples/files-and-ensure/sandbox/srv/app/current
  [local]     +++ /repo/examples/files-and-ensure/sandbox/srv/app/current
  [local]     @@ -1,1 +1,1 @@
  [local]     -releases/1.0.0
  [local]     +releases/1.1.0
  ```

- `pnpm taskop run app --var port=9090 --diff` — the config changes, and the app restarts.
- Edit `sandbox/etc/app.conf` or `sandbox/etc/hosts` by hand, then `pnpm taskop run app --check --diff`: only what
  drifted shows up. `pnpm sandbox` starts over.
- Replace `sandbox/srv/app/current` with a real directory: the `symlink` step fails with a clear error instead of
  putting the link inside it.

## Tests

```bash
pnpm test:run
```

The tests run the tasks and the operation against a fake host, with no files touched:

- [`symlink.test.ts`](src/symlink.test.ts) — the commands (`parse` of their output, `build` with a path that starts
  with `-`) and the operation in each host state: no link, the right link, a directory in the way, check mode with a
  diff;
- [`tasks.test.ts`](src/tasks.test.ts) — `config` writes a missing file and asks for the restart, leaves a right one
  alone, takes its var, and writes nothing in check mode; `release` uploads a new version and moves `current`.

How to test your own code is described in [docs/testing.md](../../docs/testing.md), and how `ensure`, check mode and
diffs work in [docs/context-and-primitives.md](../../docs/context-and-primitives.md#idempotency-and-ensure). See
[the operations reference](../../packages/taskop-operations/REFERENCE.md#file) for every file operation, and
[local machine and secrets](../local-and-secrets/README.md) for the next example.
