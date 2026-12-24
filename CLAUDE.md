# CLAUDE.md

Guidance for Claude Code (claude.ai/code) when working with code in this repository.

## The repository

taskop runs tasks on hosts over SSH, with the config and the tasks in TypeScript. A pnpm workspace of four ESM
packages:

| Package | What it is |
|---------|------------|
| [`packages/taskop-shell`](packages/taskop-shell/README.md) | Commands and the parsing of their output; runs nothing itself |
| [`packages/taskop-core`](packages/taskop-core/README.md) | Config, contexts and primitives, transports, the runner, events |
| [`packages/taskop-operations`](packages/taskop-operations/README.md) | Built-in idempotent operations (`file`, `apt`, `systemd`, …) |
| [`packages/taskop`](packages/taskop/README.md) | The `taskop` CLI: commands, reporters, messages |

Dependencies go one way: shell < core < operations, and the CLI over the core. How it works inside: [`docs/`](docs/README.md).
Each package has its own `CLAUDE.md` with its rules: read it before changing the package.

Tooling lives in the root: [`tsconfig.base.json`](tsconfig.base.json) (every package's `tsconfig.json` extends it),
[`eslint.base.js`](eslint.base.js) (each package's `eslint.config.js` starts from `createBaseConfig` and adds its own
boundaries), and the versions of the tools in the `catalog` of [`pnpm-workspace.yaml`](pnpm-workspace.yaml).

## Commands

```bash
pnpm install
pnpm build        # tsc of every package into its dist/, in dependency order
pnpm typecheck    # builds once, then all packages in parallel: each type-checks against the dist/*.d.ts of its dependencies
pnpm lint         # builds once, for the same reason, then all packages in parallel
pnpm test:run     # builds once; vitest with --typecheck in all packages in parallel
pnpm check        # builds once, then typecheck, lint and test:run one after another, each in all packages in parallel

# one package, from its folder (its dependencies built)
pnpm test:run
pnpm vitest run src/reference -u   # regenerate REFERENCE.md (taskop-shell, taskop-operations)
```

## Code style

### Style guide

- No one-letter variables (except `_` for unused parameters).
- Prefer `.map`/`.filter`/`.forEach` to `while`/`for` where possible.
- Build objects plainly — no conditional spreads (`...cond && { key }`, `...(value ? { a } : { b })`): list every field
  and let optional ones be `undefined`, compute tricky values into named variables first, move a large object's mapping
  into its own function. Short uniform lists like `cond ? [x] : []` are fine.
- Prefer arrow functions.
- **Durations carry their unit in the name** — there is no `TimeMs`/`TimeSc` here. Milliseconds are plain numbers named
  `…Ms` (`durationMs`, `connectTimeoutMs`, `DefaultConnectTimeoutMs = 10_000`), seconds `…Seconds` where a tool gives
  or takes seconds (`totalSeconds`); literals with `_` separators (`60_000`), conversions in place (`/ 1000` for ssh's
  whole seconds). Durations a user writes are `Duration` (`'30s'`, `'5m'` or milliseconds) read by `parseDuration`,
  which tests use too: `const LongWaitMs = parseDuration('1h')`.
- **No identifiers starting with `test` in test files** (nor ending with `Test`) — under `vitest --typecheck` a call
  like `testRun.createContext('run')` is collected as a phantom test that asserts nothing: `fakeRun`, `remoteSecret`.
- **Explicit, simple conditions** — a plain `if` over logic packed into `??`, `&&` or a nested ternary; write the check
  in place instead of hiding it in a helper that returns `undefined`.
- **Multi-line arrow bodies without `{}`** — break the line right after `=>` and indent the body; in a multi-line call
  chain put every `.method(` on its own line. Bodies already wrapped in `(…)`, `({…})` or `[…]` stay as they are.
- **Multi-line calls** — when a call has two or more arguments and one of them spans several lines (an object, an
  array, a callback), every argument goes on its own line. A single argument stays as it is. Test declarations
  (`it('…', () => {`, `describe`) are the exception.
- **Destructuring with defaults** — three or more names (not counting `...rest`) with at least one default go one per
  line, for variables and parameters alike.
- **Sections in large files** — separate logical blocks of a large file with a `////` line surrounded by blank lines;
  `//// <Title>` when the block needs a name.
- **Comments** — only when the WHY is non-obvious (a hidden constraint, a workaround, surprising behavior): 1–2 lines
  that answer "why", not a walkthrough of what the code does.
- **JSDoc** — important exported functions, classes and types get a `/** … */`: what it does and what matters when
  using it (edge cases, what it throws, why it works this way). 1–3 short lines; no `@param`/`@returns`, no retelling of
  the signature.

### Types

- No `any`.
- Return types on functions, except one-time callbacks.
- Generic parameters are full words: `DefaultValue`, `OptionalFrom`, not `DV`, `OF`.
- Avoid `Omit<SomeGeneric<T>, …>` where TypeScript must infer `T` from an object literal: `Omit` over a conditional
  generic type breaks inference; use a flat object type.
- **No `string` for a fixed set of values** — a named union of literals used everywhere the value goes
  (`type ConfigLoaderName = 'node' | 'tsx'`). A union, not an `enum`: only erasable syntax is allowed
  (`erasableSyntaxOnly`), since Node runs the sources as they are.
- **Shared types and constants in their own files** — a type or constant used by several files or exported from a
  package goes to `<scope>.types.ts` / `<scope>.constants.ts` next to the code. One used only in its file stays there.

### File names

| What | Pattern | Example |
|------|---------|---------|
| Code | `kebab-case.ts` | `load-config.ts` |
| Shared types / constants | `kebab-case.types.ts` / `kebab-case.constants.ts` | `output.types.ts` |
| Tests | `<file>.test.ts` next to the file | `load-config.test.ts` |
| Tests that spawn a real `node` process (what vitest's own loader hides) | `<file>.node.test.ts` | `load-config.node.test.ts` |
| Snapshot tests of steps and their files | `<file>.snapshot.test.ts`, `__snapshots__/<method>.<state>.snap.txt` | `reboot.require.snap.txt` |
| Fakes of services and host states; production code never imports them (ESLint), core exports its own from `/testing` | `<scope>.fake.ts` | `transport.fake.ts`, `apt-state.fake.ts` |
| Helpers only tests import, out of the build (`tsconfig.build.json`) | `<scope>.test-utils.ts` | `markdown.test-utils.ts` |
| Folders | `kebab-case` | `run-model/` |

### Naming

- Variables and functions: `camelCase` — `findConfigFile`.
- Classes: `PascalCase` with a role suffix where it has one — `ConfigLoadError`.
- Types and interfaces: `PascalCase`, no `I`/`T` prefix — `RunState`.
- Constants: `UpperCamelCase` for module-level constants (`ControlDirectoryName`), `camelCase` for objects of keys;
  `UPPER_CASE` is not used.

### Exports and imports

- **Named exports only.** A folder exposes its public API through `index.ts`; the package's own ESLint config says
  who may import what.
- **Relative imports name the `.ts` file** — `./hosts.ts`, never `./hosts.js` (not in tests, not in dynamic
  `import()`): `allowImportingTsExtensions` and `rewriteRelativeImportExtensions` make `tsc` write `.js` into `dist`.
- A package imports another one by its name and entries (`taskop-core/client`), never by a relative path into
  its `src/`. It type-checks against the dependency's built `dist/*.d.ts`. Dependencies and peer dependencies between
  the packages are `workspace:^` (published as `^<version>`), dev dependencies `workspace:*`.
- **What a package publishes** — `files` of its `package.json`: `dist`, `README.md`, `LICENSE` and, in the libraries,
  `src/` without what `tsconfig.build.json` leaves out (tests, test-utils, unexported fakes, snapshots): the declaration
  and source maps lead there. A new kind of test-only file goes into both lists.
- **Import order** (ESLint `perfectionist`, blank line between groups): built-ins, external packages, then relative
  imports from the farthest parent to the nearest, siblings, `index`; `import type` sits next to the value import from
  the same group.
