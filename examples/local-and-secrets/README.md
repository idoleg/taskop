# Local machine and secrets

Three tasks about the machine running taskop and about values that must not end up in a log:

| Task | Host | What it shows |
|------|------|---------------|
| [`local:keys`](src/keys.ts) | `localHost` | An Ed25519 key pair (`node:crypto`) and a random password, shown with `log(ctx).values`: visible in the terminal, masked in the run log. |
| [`local:environment`](src/environment.ts) | `localHost` | A question with `ask(ctx).select` that a `--var` answers in advance, so the task also runs without a terminal. |
| [`web:basic-auth`](src/basic-auth.ts) | `web1` | A password hashed on this machine with `` local(ctx)`openssl …` `` and written to the server with `file(ctx).content`, the hash registered with `maskSecret`. |

From a clone of the repository, after `pnpm install` and `pnpm build` in its root:

```bash
cd examples/local-and-secrets
pnpm taskop run local:keys                                # in a terminal: the secrets are shown only there
pnpm taskop run local:environment                         # asks which environment
pnpm taskop run local:environment --var environment=staging   # doesn't ask
pnpm taskop run web:basic-auth --check                    # after you put your server into web1
```

## Why `localHost`

`localHost` is the machine running taskop, as a host: its tasks run local processes, with no SSH and nothing to set
up. It is the place for work that belongs on your side rather than on a server:

- generating keys, passwords and tokens, so they never exist on the server before you have them;
- rendering files from templates, or building an archive, before it is uploaded;
- calling a cloud provider's or a registry's CLI, which is signed in on your machine and not on the servers.

`localHost` isn't in `defineConfig({ hosts })` or in any group: a task runs there only when it says so, here through
the module's `hosts: localHost` ([`taskop.config.ts`](taskop.config.ts)).

## `local(ctx)` and a task on `localHost`

They run commands in the same place but serve different purposes:

- **A task on `localHost`** is the whole job, done on your machine: `ctx.host` is `local`, and `remote(ctx)`,
  operations and `invoke` all go to local processes. `local:keys` and `local:environment` are such tasks.
- **`` local(ctx)`…` ``** is one command on your machine in the middle of a task on another host. `web:basic-auth`
  runs on `web1`: its file goes to `web1`, and only the hashing runs on your machine, next to it, as a step of the same
  task. Like `remote`, a `local` command without `readOnly` doesn't run in check mode.

## Keeping secrets out of the log

Every event of a run goes to the console and to the run log in `.taskop/logs/`. A value registered as a secret is
replaced with `***` in every event before anything sees it ([docs/secrets.md](../../docs/secrets.md#masking)).

**Values to copy: `log(ctx).values` with `secret: true`.** `local:keys` shows the key pair and the password through
the terminal, and registers the secret ones on the way:

```
$ pnpm taskop run local:keys
Config taskop.config.ts loaded in 55 ms (node)
Plan:
  [local] local:keys

[local] connected, new connection  9ms

[local] ▶ local:keys
◆  Copy these now: taskop keeps them nowhere

 PUBLIC_KEY
-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAxDYT3Hs6CklgXRlnhDE8m9xR6BGTlPro40rKIcs1k8c=
-----END PUBLIC KEY-----

 PRIVATE_KEY  secret: shown only here, not written to the log
-----BEGIN PRIVATE KEY-----
MC4CAQAwBQYDK2VwBCIEI…
-----END PRIVATE KEY-----

 ADMIN_PASSWORD  secret: shown only here, not written to the log
JXasqhz5…

[local] ✓ local:keys  ok  2ms
[local] ■ ok  2ms

Summary:
  [local] ✓ tasks: ok=1  changed=0  skipped=0  failed=0  2ms
Total time: 14ms
Log: .taskop/logs/2026-12-25T15-00-17.574Z-local_keys.ndjson
```

(The private key and the password are shortened here; the terminal shows them in full.) The same values in the run
log:

```json
{"hostName":"local","taskId":"local:keys","type":"log.values","level":"info","message":"Copy these now: taskop keeps them nowhere","values":[{"label":"PUBLIC_KEY","value":"-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAxDYT3Hs6CklgXRlnhDE8m9xR6BGTlPro40rKIcs1k8c=\n-----END PUBLIC KEY-----","secret":false},{"label":"PRIVATE_KEY","value":"***","secret":true},{"label":"ADMIN_PASSWORD","value":"***","secret":true}],"inTerminal":true,…}
```

Without a terminal (a pipe, CI) there is nobody to show a secret to, and printing it into a file would keep it: the
task fails instead.

```
$ pnpm taskop run local:keys | cat
…
  [local] ✗ tasks: ok=0  changed=0  skipped=0  failed=1  3ms
      InteractionRequiredError: A secret has to be shown to the user, but the run is not interactive: Copy these now: taskop keeps them nowhere
      Where: local local:keys
      A secret is shown only in an interactive terminal.
```

**A secret made by a command: `secretStdout` and `maskSecret`.** In `web:basic-auth` the password is asked with
`ask(ctx).password`, which masks the answer. It reaches `openssl` through stdin (`input`): a command line is visible to
every user of the machine, and taskop refuses a secret there. `secretStdout: true` keeps the hash out of the events
while it is read, and `maskSecret` registers it before it goes anywhere else, so the file written with
`file(ctx).content` shows up as `admin:***` even in a `--diff`:

```ts
const { stdout } = await local(ctx, {
	readOnly: true,
	input: `${password}\n`,
	secretStdout: true,
})`openssl passwd -apr1 -stdin`;
const hash = maskSecret(ctx, stdout.trim());
```

Since a new salt makes a new hash on every run, the task wraps it all in `ensure` with a `check` that the file exists:
the password is asked once, and check mode asks nothing. Remove the file on the server to set a new password. The
`check` only tests that the file exists, so drift in its owner, mode or user name isn't corrected. The hash is APR1
because the LibreSSL `openssl` that ships with macOS has no `-6`; nginx accepts both.

What else leaks secrets and how to avoid it is described in [docs/secrets.md](../../docs/secrets.md#how-secrets-leak).

## Questions and `--var`

`local:environment` declares an optional var. When it is given, the task uses it; otherwise it asks:

```
$ pnpm taskop run local:environment --var environment=staging
Config taskop.config.ts loaded in 57 ms (node)
Plan:
  [local] local:environment

  vars:
    environment  staging  --var

[local] connected, new connection  13ms

[local] ▶ local:environment
[local]   Environment staging
[local]   setting   value
[local]   domain    staging.app.example.com
[local]   replicas  1
[local] ✓ local:environment  ok  0ms
[local] ■ ok  1ms

Summary:
  [local] ✓ tasks: ok=1  changed=0  skipped=0  failed=0  1ms
Total time: 18ms
Log: .taskop/logs/2026-12-25T15-00-28.082Z-local_environment.ndjson
```

Without a terminal and without the var, the question fails the task with its `nonInteractiveHint`, which says what
to do instead:

```
[local] ✗ local:environment  failed  0ms
[local]   InteractionRequiredError: An answer of the user is needed, but the run is not interactive: Which environment?
[local]   Where: local local:environment
[local]   Give it with --var environment=staging (or production)
```

Questions are described in [docs/interaction.md](../../docs/interaction.md#asking-from-a-task), and vars in
[docs/config.md](../../docs/config.md#vars).

## On a server

`web:basic-auth` runs on `web1` (`deploy@203.0.113.10`, with `become: true` to write into `/etc/nginx`). Put your own
address and user into its `connection` first; the user needs passwordless sudo, and the server an nginx with a
`www-data` group. The hashing runs on your machine and needs `openssl` there.

## Tests

```bash
pnpm test:run
```

The tests use `runTestTask` with `scriptedInteraction` for the answers, and fake transports for the server and for
this machine (`localTransport`):

- [`keys.test.ts`](src/keys.test.ts) — the terminal gets the private key and the password, the events have them as
  `***`; new values on every run; no terminal fails;
- [`environment.test.ts`](src/environment.test.ts) — asks in a terminal, takes `--var` without asking (also without a
  terminal), fails with the hint when there is neither;
- [`basic-auth.test.ts`](src/basic-auth.test.ts) — the password goes to `openssl` through stdin and never into a
  command line or the events, only the hash is written, masked in the events; an existing file is left alone and
  nothing is asked; check mode asks and writes nothing.

See [docs/testing.md](../../docs/testing.md#testing-a-task) for how to test your own tasks.
