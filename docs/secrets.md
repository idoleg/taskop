# Secrets

A secret source is created once in the config, gives **keys** and **templates** to tasks, and is itself a preflight
check: put it into `defineConfig({ preflight })` (or a module's `preflight`) and every declared secret is loaded and
checked before the first task, so a missing one fails the run before anything changes. The core owns the model —
`SecretValue`, masking, remote expressions; the sources live in `taskop-operations`.

## Where secrets come from

Secret sources are optional, and so is 1Password: they are a convenience (declared keys, preload, a single sign-in),
not the only way in. Your code takes secrets from wherever you keep them — an environment variable, a file, your own
vault's CLI, a question — and only has to pass the value through `maskSecret(ctx, value)`, which hides it in every
event, log and error and makes it a `SecretValue` ([below](#masking)):

```ts
import { defineTask, local, maskSecret } from 'taskop-core';
import { docker } from 'taskop-operations';

export const deployTask = defineTask({
	name: 'deploy',
	run: async (ctx) => {
		const { stdout } = await local(ctx, { readOnly: true, secretStdout: true })`pass show registry/token`;
		const password = maskSecret(ctx, stdout.trim());

		await docker(ctx).login({ registry: 'registry.example.com', username: 'deploy', password });
	},
});
```

`secretStdout` keeps the output out of events; `ask(ctx).password` returns a masked value by itself. What the sources
add on top is described below; a source of your own is ordinary code too ([Sources](#sources)).

## Keys and templates

```ts
import { defineConfig } from 'taskop-core';
import { createEnvSecrets, createOnePassword } from 'taskop-operations';

export const envSecrets = createEnvSecrets({ name: 'env' });
export const registryToken = envSecrets.key('REGISTRY_TOKEN');

export const secrets = createOnePassword({ name: 'op', mode: 'local' });
export const databaseUrl = secrets.key('op://Deploy/app/DATABASE_URL');
export const envTemplate = secrets.template(new URL('./env/app.env.tpl', import.meta.url));

export default defineConfig({ hosts, modules, preflight: [envSecrets, secrets] });
```

```ts
// in a task
await docker(ctx).login({ registry: 'registry.example.com', username: 'deploy', password: await registryToken.read(ctx) });
await file(ctx).content({ path: '/srv/app/env/app.env', content: await secrets(ctx).render(envTemplate), mode: '0600' });
```

- A **local key** (`LocalSecretKey`: `label`, `read(ctx)`) is read in the `taskop` process and returns a `SecretValue`.
- A **template** is a file with `{{ op://vault/item/field }}` references, read when it is declared; its references are
  preloaded with the keys.
- Keys and templates are declared at the config's top level, before the run: a key declared after the source has
  loaded is an error (`declared-late`). A template the source never declared — e.g. one declared by another source — is
  rejected when used (`undeclared-template`).
- A secret can also be a var: declare it with `SecretValueSchema` and give it a function that reads the key
  ([config.md](config.md#vars)).

## Preload

Sources read everything they declared in one go, in their preflight check's `run`, and keep the values for the run
(`runMemo`):

- `createEnvSecrets` reads every declared variable on the first read; if some are missing, all fail together with the
  list (`operations.env-secrets.missing`).
- local 1Password checks the session (`op whoami`, then `op signin`, which asks for biometrics once with the desktop
  app) and resolves every key and template reference with a single `op inject`; if that fails, it falls back to `op read`
  per reference (4 at a time) to report exactly which ones are missing. A key with `lazy: true` stays out of the preload
  and is read on first use, so a run that never uses it doesn't wait for it.

Without the source in `preflight` the same happens on the first use, inside the task that needs it.

## Masking

- `SecretValue` is a branded `string`: usable wherever a string is (`input`, `env`, `file(ctx).content`), but **not** as
  a command argument, where it would be visible in the process list — a compile error and, from JavaScript, a runtime
  `SecretArgumentError`. `unsafeSecretArg(value)` is the explicit bypass.
- The only way to get one is `maskSecret(ctx, value)`, which registers the value in the run's masker
  ([`primitives/secrets/mask-secret.ts`](../packages/taskop-core/src/primitives/secrets/mask-secret.ts)); sources and
  `ask(ctx).password` call it. Values shorter than 4 characters are not masked (a `warn` says so): they would mask too
  much unrelated output.
- From then on the value is replaced with `***` in every event — commands, output, logs, coded-text params, error
  details and causes — by the event bus before any listener sees it, and in the `RunResult`
  ([`services/secret-masker.ts`](../packages/taskop-core/src/services/secret-masker.ts)). So neither a reporter, a message
  catalog nor a log file can leak it. The `Interaction` is not behind the bus: it gets the texts of a question (and the
  secret values of `log(ctx).values`) as they are; only the `interaction.requested` event is masked.
- `secretStdout: true` on a command keeps its stdout (a value being read) out of events altogether: it isn't registered
  yet when it is printed.
- How a local secret in `env` reaches the host without a command line is described in
  [execution-and-transports.md](execution-and-transports.md#commands).

## How secrets leak

Masking replaces the exact strings registered with `maskSecret`, in what goes through the event bus. Everything else is
up to your code:

| Don't | Why it leaks | Do instead |
|---|---|---|
| Use a secret before `maskSecret` (a plain `process.env.X`, a file read, a command's stdout) | Unregistered, it is shown as is in commands, output, diffs, errors and the log file. | Mask it right where it is read; read it with `secretStdout: true` when it comes from a command. |
| Print a value that will become a secret, in a command without `secretStdout` | Its output was emitted before the value was registered. | `secretStdout: true` on the reading command. |
| Pass a secret as a command argument, `unsafeSecretArg` included | Argument lists are visible to every user of the host (`ps`, `/proc`). `SecretValue` and any string containing a registered secret are rejected; `unsafeSecretArg` turns that off. | `input` (stdin), `env`, or a file with a strict `mode`. |
| Transform a secret (base64, a substring, a URL with it inside, JSON) and use the result unmasked | The masker knows only the exact registered string; a derived one is a new secret. | `maskSecret` the derived value too. |
| Use a secret shorter than 4 characters | Not masked at all (a `warn` says so). | Use longer secrets. |
| Log it yourself (`console.log`, your own logger, a thrown error built outside taskop) | Only the event bus masks; your own output never goes through it. | `log(ctx)`; for values the user must copy, `log(ctx).values` with `secret: true`. |
| Put a secret into `log(ctx).values` without `secret: true` | It is shown and kept in the event and the log file as a plain value. | `secret: true`. |
| Put a secret into a question: its `message`, `nonInteractiveHint`, or the `label`/`hint` of a select option | The `Interaction` gets the texts unmasked (only the `interaction.requested` event is masked) and shows them as they are. | Never put a secret in a prompt; name it instead ("the registry token"). |
| Ask for a secret with `ask(ctx).text` | The answer is not masked: it can show up in commands, output and the log file. | `ask(ctx).password`, which masks the answer. |
| Write a literal secret into config vars or host vars | Plain var values are listed in the plan, which goes into `run.started` and the log file. | A var function that reads it and returns `maskSecret(…)`, declared with `SecretValueSchema` ([config.md](config.md#vars)). |
| Keep secrets in `taskop.config.ts` or files next to it | They end up in git and in every copy of the project. | A source, an environment variable, a vault. |
| Write a secret to a file on the host with the default mode | Other users of the host can read it. | `mode: '0600'` (and the right `owner`) on `file(ctx).content`. |

The run's log files are masked, but they are still a record of what ran where: keep the whole `.taskop/` folder next to
the config out of git (it holds the default log directory `.taskop/logs` and the ssh sockets in `.taskop/cm`), and
do the same for a custom `defaults.logDirectory`. A secret passed as a var
value by the caller lands wherever the caller keeps it — for the CLI's `--var`, in the shell history
([cli.md](cli.md#options-and-the-core)).

## Remote sources

A remote source resolves secrets **on the host**: the values never reach the machine running `taskop`. Its keys are
`RemoteSecretExpression`s ([`execution/secrets/remote-secret.ts`](../packages/taskop-core/src/execution/secrets/remote-secret.ts)):
a `label` for logs and check mode, the source's shell `environment` (e.g. its token read from a file), an `expression`
that prints the value, and an optional `prepare(ctx)` check called once per host when the source isn't in `preflight`.
They are accepted only in a command's `env`, where the core assigns them on the host before running the script:
`NAME="$(expression)"` and `export NAME` as two commands, because `export NAME="$(…)"` exits 0 and would hide a failed
read even under `set -e` ([`execution/command-env.ts`](../packages/taskop-core/src/execution/command-env.ts)).

```ts
export const hostSecrets = createOnePassword({
	name: 'host-op',
	mode: 'remote',
	connect: () => ({ url: 'http://op-connect.example.com:8080', tokenFile: '/etc/taskop/op-connect-token' }),
});
export const apiToken = hostSecrets.key('op://Deploy/app/API_TOKEN');
export const appEnv = hostSecrets.template(new URL('./env/app.env.tpl', import.meta.url));

// in a task
await remote(ctx, { env: { API_TOKEN: apiToken } })`./register.sh`;
await hostSecrets(ctx).inject(appEnv, { output: '/srv/app/env/app.env', owner: 'deploy' });
```

- `connect: (host) => ({ url, tokenFile })` — a 1Password Connect server; `serviceAccount: { tokenFile }` — a service
  account. The token file is on the host.
- Its preflight runs on its `hosts` (all plan hosts by default): `preflight: 'keys'` checks that every declared
  reference resolves (the default for Connect), `'auth'` only checks the login (the default for a service account,
  whose reads are rate-limited).
- `inject(template, { output, mode?, owner? })` renders a template with `op inject` straight into a file on the host,
  `changed` only when it differs; `run({ envFile, command })` runs a command under `op run`.

## Sources

| Source | Where values are read | Reference |
|---|---|---|
| `createEnvSecrets({ name, env? })` | environment variables in the `taskop` process | [env-secrets](../packages/taskop-operations/REFERENCE.md#env-secrets) |
| `createOnePassword({ name, mode: 'local', account? })` | `op` on the machine running `taskop` | [one-password](../packages/taskop-operations/REFERENCE.md#one-password) |
| `createOnePassword({ name, mode: 'remote', connect \| serviceAccount, hosts?, preflight? })` | `op` on the host | [one-password](../packages/taskop-operations/REFERENCE.md#remoteonepasswordkey) |

The sources are ordinary code over the public API — `defineOperation`, `maskSecret`, `runMemo`/`hostMemo`,
`RemoteSecretExpression` — so a new one (another vault, a prompt) is written the same way
([`taskop-operations/src/one-password/`](../packages/taskop-operations/src/one-password)).
