# AGENTS.md

Guidance for coding agents (and people) working with code in this repository. `CLAUDE.md` imports this file.

Taking a change to a pull request — docs to update, the changeset and its bump, checks, review — follows
[`.claude/skills/contribute`](.claude/skills/contribute/SKILL.md) (a Claude Code skill, readable as a plain checklist);
releases follow its [release.md](.claude/skills/contribute/release.md); updating dependencies and handling their
vulnerabilities follows [`.claude/skills/dependencies`](.claude/skills/dependencies/SKILL.md).

## The repository

taskop runs tasks on hosts over SSH, with the config and the tasks in TypeScript. A pnpm workspace of four ESM
packages:

| Package | What it is |
|---------|------------|
| [`packages/taskop-shell`](packages/taskop-shell/README.md) | Commands and their output parsers; runs nothing itself |
| [`packages/taskop-core`](packages/taskop-core/README.md) | Config, contexts and primitives, transports, the runner, events |
| [`packages/taskop-operations`](packages/taskop-operations/README.md) | Built-in idempotent operations (`file`, `apt`, `systemd`, …) |
| [`packages/taskop`](packages/taskop/README.md) | The `taskop` CLI: commands, reporters, messages |

Dependencies go one way: shell < core < operations, and the CLI sits on top of the core; [`docs/`](docs/README.md)
describes how it works internally.
Each package has its own `AGENTS.md` with its rules: read it before changing the package.

[`examples/`](examples) are working configs and workspace projects too: [`basic`](examples/basic/README.md) has
`typecheck` and `lint` only, the others also have tests on the fake transport. Keep them working when an API they use
changes. [`docs/how-to.md`](docs/how-to.md) quotes the code of `files-and-ensure` and `local-and-secrets` verbatim, so a
change there updates the how-to too. Their READMEs show captured output: re-capture it when the output changes.

Tooling lives in the root: [`tsconfig.base.json`](tsconfig.base.json) (every package's `tsconfig.json` extends it),
[`eslint.base.ts`](eslint.base.ts) (each package's `eslint.config.ts` starts from `createBaseConfig` and adds its own
boundaries), and the tool versions in the `catalog` of [`pnpm-workspace.yaml`](pnpm-workspace.yaml). A
package's `package.json` lists the tools its own scripts and files use (`eslint`, `tsc`, `vitest`,
`eslint-plugin-boundaries`); the ESLint plugins that `eslint.base.ts` uses are dev dependencies of the root, and so is
`jiti`, which ESLint loads the TypeScript configs with. So install from the root (`pnpm install`): a package can't be
linted on its own. A package's `tsconfig.json` includes its `eslint.config.ts` and `vitest.config.ts`, so
`pnpm typecheck` checks the configs and `eslint.base.ts` too, and `pnpm lint` lints them with the code. In the root,
`tsconfig.json` includes `eslint.base.ts`, the root's `eslint.config.ts`, `vitest.reporters.ts`, [`scripts/`](scripts)
(repository scripts Node runs as `.ts`) and [`docs/assets/demo`](docs/assets/demo) (the README's recording), and the
root's `eslint.config.ts` lints them and itself.

`eslint.base.ts` takes typescript-eslint's `recommendedTypeChecked` (floating and misused promises, `unsafe` uses of
`any`, `unbound-method`, …), `switch-exhaustiveness-check`, the naming rules below and the code style. Tests
(`*.test.ts`) are checked by `@vitest/eslint-plugin` as well ([docs/testing.md](docs/testing.md#inside-the-packages));
tests, `*.test-utils.ts` and `*.fake.ts` may import dev dependencies (except the core's fakes, which ship in
`taskop-core/testing`). There are no warnings: every rule is an error, and an `eslint-disable` that disables nothing is
one too. A disable is targeted, with a comment that says why.

## Commands

```bash
pnpm install
pnpm build        # tsc of every package into its dist/, in dependency order
pnpm typecheck    # builds once, then all packages in parallel: each type-checks against the dist/*.d.ts of its dependencies
pnpm lint         # builds once, for the same reason, then all packages in parallel, then the root's files
pnpm lint:fast    # the same with ESLint's cache (node_modules/.cache/eslint): local only, type-aware results can go stale
pnpm test:run     # builds once; vitest with --typecheck in all packages in parallel
pnpm check        # check:links, then builds once, then typecheck, lint and test:run one after another, each in all
                  # packages in parallel
pnpm check:links  # relative links and #anchors of the tracked Markdown files resolve (no network)
pnpm lint:workflows   # actionlint on .github/workflows, if installed locally; CI runs a pinned release in check
pnpm smoke:packages   # packs the packages, checks the tarballs (publint, attw), installs them with npm outside the
                      # workspace and runs the CLI on a copy of examples/basic; --all adds pnpm and yarn, --help lists more
pnpm changeset        # records a user-visible change: the packages, the bump, a line for the changelogs

# one package, from its folder (its dependencies built)
pnpm test:run
pnpm vitest run src/reference -u   # regenerate REFERENCE.md (taskop-shell, taskop-operations)
```

## Code style

### Style guide

- No one-letter variables (except `_` for unused parameters); ESLint checks it (`id-length`). Unused parameters start
  with `_`.
- Prefer `.map`/`.filter`/`.forEach` to `while`/`for` where possible.
- Build objects plainly — no conditional spreads (`...cond && { key }`, `...(value ? { a } : { b })`): list every field
  and let optional ones be `undefined`, compute tricky values into named variables first, move a large object's mapping
  into its own function. Short uniform lists like `cond ? [x] : []` are fine. ESLint rejects a conditional spread in an
  object (`no-restricted-syntax`). Where a key must stay absent (zx merges its options over its defaults with
  `Object.assign`, so `env: undefined` would erase one), a plain `if` builds the object.
- **Arrow functions** wherever the function needs no `this` of its own; `function` only when it does (e.g.
  `formatItemWithLeader`, which commander calls as a method of its help).
- **Durations carry their unit in the name** — there is no `TimeMs`/`TimeSc` here. Milliseconds are plain numbers named
  `…Ms` (`durationMs`, `connectTimeoutMs`, `DefaultConnectTimeoutMs = 10_000`), seconds `…Seconds` where a tool gives
  or takes seconds (`totalSeconds`); literals with `_` separators (`60_000`), conversions in place (`/ 1000` for ssh's
  whole seconds). Durations a user writes are `Duration` (`'30s'`, `'5m'` or milliseconds) read by `parseDuration`,
  which tests use too: `const LongWaitMs = parseDuration('1h')`.
- **No identifiers starting with `test` in test files** (nor ending with `Test`) — under `vitest --typecheck` a call
  like `testRun.createContext('run')` is collected as a phantom test that asserts nothing: `fakeRun`, `remoteSecret`.
  ESLint checks declarations (`id-match`).
- **Explicit, simple conditions** — a plain `if` over logic packed into `??`, `&&` or a nested ternary; write the check
  in place instead of hiding it in a helper that returns `undefined`. ESLint checks two parts of it: no `??=`, `||=`
  or `&&=` (`logical-assignment-operators`), and a condition is a boolean, a string, or a nullable boolean, string or
  object, never a number (nullable or not), `any` or an object that is always truthy (`strict-boolean-expressions`):
  `port !== undefined`,
  `timeoutMs > 0`, `hosts.length === 0`.
- **Multi-line arrow bodies without `{}`** — break the line right after `=>` and indent the body; in a multi-line call
  chain put every `.method(` on its own line. Bodies already wrapped in `(…)`, `({…})` or `[…]` stay as they are.
- **Multi-line calls** — when a call has two or more arguments and one of them spans several lines (an object, an
  array, a callback), every argument goes on its own line. A single argument stays as it is. Test declarations
  (`it('…', () => {`, `describe`) are the exception.
- **Destructuring with defaults** — three or more names (not counting `...rest`) with at least one default go one per
  line, for variables and parameters alike.
- ESLint doesn't check the three rules above (arrow bodies, multi-line calls, destructuring): review them by hand.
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
- Generic parameters are full words: `DefaultValue`, `OptionalFrom`, not `DV`, `OF` (ESLint rejects one or two capitals).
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
| Tests that spawn a real `node` process (for behavior vitest's loader would mask) | `<file>.node.test.ts` | `load-config.node.test.ts` |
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
- ESLint checks the cases of declared names (`@typescript-eslint/naming-convention`): types `PascalCase` and
  interfaces without the `I` prefix; variables and parameters `camelCase` or `PascalCase` (not `UPPER_CASE`), functions,
  class members and methods of types `camelCase`. It doesn't check the `T` prefix, which of `camelCase`/`PascalCase` a
  variable takes, or the names of renamed imports.

### Exports and imports

- **Named exports only.** A folder exposes its public API through `index.ts`; the package's own ESLint config says
  who may import what.
- **Relative imports name the `.ts` file** — `./hosts.ts`, never `./hosts.js` (not in tests, not in dynamic
  `import()`): `allowImportingTsExtensions` and `rewriteRelativeImportExtensions` make `tsc` write `.js` into `dist`.
  ESLint checks it (`import-x/extensions`).
- A package imports another one by its name and entry points (`taskop-core/client`), never by a relative path into
  its `src/`. It type-checks against the dependency's built `dist/*.d.ts`. Dependencies and peer dependencies between
  the packages are `workspace:^` (published as `^<version>`), dev dependencies `workspace:*`.
- **What a package publishes** — `files` of its `package.json`: `dist`, `README.md`, `CHANGELOG.md`, `LICENSE` and, in
  the libraries, `src/` without what `tsconfig.build.json` leaves out (tests, test-utils, unexported fakes, snapshots):
  the declaration and source maps point there. A new kind of test-only file goes into both lists. What can be imported
  is `exports` of its `package.json` (every package also exports `./package.json`); `pnpm smoke:packages` checks the
  tarballs and installs them as a user would.
- **Import order** (ESLint `perfectionist`, blank line between groups): built-ins, external packages, then relative
  imports from the farthest parent to the nearest, siblings, `index`; `import type` sits next to the value import from
  the same group.

## User-facing text as codes

All user-facing text lives in the CLI, in English. The shell layer, the core and the operations write none: an error is
a `TaskopError` (`taskop-shell/errors`) whose `message` is a code and whose `details` hold the data; a `log`/`ask`
message, a plan warning or an error list is a `TaskopText` (a string, or `{ code, params }`). The contract is in
[events-and-reporting.md](docs/events-and-reporting.md#the-text-contract).

- Each package has one map of its codes: `ShellErrorDetails` (`taskop-shell/src/errors/shell-errors.types.ts`),
  `CoreErrorDetails`/`CoreTextParams` (`taskop-core/src/shared/core-codes.types.ts`), `OperationsErrorDetails`/
  `OperationsTextParams` (`taskop-operations/src/shared/operations-codes.types.ts`), the CLI's own `CliCodes`
  (`taskop/src/messages/cli-codes.types.ts`). Codes start with the package: `shell.*`, `core.*`, `operations.*`, `cli.*`.
- **A new code** goes into the map of its package, a message into the catalog of that package in `taskop/src/messages`
  and a sample into its `render-text.test.ts`: a code without a message or a sample doesn't compile. The catalog rules
  are in [the CLI README](packages/taskop/README.md#messages). What else a package asks of its codes and `details`
  (shapes of codes, error classes, what may go into the data) is in its README.

## Tests

How to test taskop code and which tool to use: [docs/testing.md](docs/testing.md).

- A test sits next to what it tests (file names above). Every package runs `vitest --typecheck`.
- Errors are asserted by code and data, `toMatchObject({ code, details })`, never by rendered text.
- A host answers with `matches(command)` rules and real output from the fixtures of
  [`taskop-shell`](packages/taskop-shell/fixtures/README.md), not with substrings of a script and output typed into
  the test.
- Import rules are checked twice: by ESLint and by `layer-boundaries.test.ts` in each package on purpose-built
  violations. A new boundary gets a sample there.

## Docs

- **Keep the docs true.** A change that affects what a doc says — a name, an option, a default, a behavior, a layer
  rule — updates the doc in [`docs/`](docs/README.md) in the same commit or pull request
  ([its conventions](docs/README.md#conventions)), and the package README when it touches what the README describes.
  The root [`README.md`](README.md) and [`examples/basic`](examples/basic/README.md) follow the real API too.
- `REFERENCE.md` of `taskop-shell` and `taskop-operations` is generated from JSDoc: never edit it by hand (see the
  package's `AGENTS.md`).
- Examples in docs and READMEs follow the real signatures and use generic names (`web1`, `deploy`, `203.0.113.10`,
  `app.example.com`).

## Changesets

- **A user-visible change adds a changeset** in the same commit or pull request: `pnpm changeset`, pick the packages
  it touches, the bump (pre-1.0: `minor` for a breaking change, `patch` otherwise) and one line for the changelog, in
  the words of a user. Internal changes — tests, refactors, docs of the repository, tooling — need none. The root
  `README.md` is the exception: it is packed into `taskop` as its README, so changing it is user-visible.
- The four packages are a `fixed` group (`.changeset/config.json`): they always get the same version, so their
  `^<version>` ranges on each other hold. Never edit `version` or `CHANGELOG.md` by hand: the "Version Packages" pull
  request of the release workflow does it ([CONTRIBUTING.md](CONTRIBUTING.md#releases)).
