# Contributing to taskop

Thanks for helping. This page covers setting up the repository, where its rules live and what a pull request needs.

## Setup

You need Node `>=22.18.0` and pnpm 10, installed any way you like (`npm install --global pnpm@10`, or see
[pnpm.io/installation](https://pnpm.io/installation)). The exact version is pinned in the root `package.json`
(`packageManager`), and pnpm 10 switches to it by itself (`manage-package-manager-versions`, on by default):

```bash
npm install --global pnpm@10
git clone https://github.com/idoleg/taskop.git
cd taskop
pnpm install
pnpm check
```

Install from the root: the packages extend the root's TypeScript and ESLint configs, and the ESLint plugins are the
root's dev dependencies, so a package can't be linted on its own. `pnpm check` builds every package once, then
runs `typecheck`, `lint` and `test:run` in all of them; the separate scripts and the commands for one package are in
[AGENTS.md](AGENTS.md#commands). While you work, `pnpm lint:fast` lints with ESLint's cache; `pnpm check` and CI don't
use it, since type-aware results can go stale. To try the CLI on your machine, run [`examples/basic`](examples/basic/README.md):
its tasks are read-only.

## Layout

```
packages/
  taskop-shell/        commands and the parsing of their output; runs nothing
  taskop-core/         config, contexts and primitives, transports, the runner, events
  taskop-operations/   built-in idempotent operations and secret sources
  taskop/              the taskop CLI
docs/                  how taskop works internally, across all four packages
examples/              working configs: basic, and five more with tests; checked with the packages
eslint.base.ts, tsconfig.base.json, pnpm-workspace.yaml   tooling shared by the packages; tool versions in the catalog
```

Dependencies go one way: shell < core < operations, and the CLI sits on top of the core
([overview.md](docs/overview.md#packages)).

## Where the rules live

- **Code style, imports, user-facing text, tests, docs** — common to all packages: [AGENTS.md](AGENTS.md). It is
  written for coding agents, and it is the style guide for everyone; ESLint checks what it can (every rule an error,
  [the rules it adds](AGENTS.md#the-repository)), the rest is up to review.
- **How a package is built and how to extend it** — each package's README: the layout, the contract of its main
  `define*`, its own rules and boundaries, and a step-by-step guide:
  - a shell command: [adding a command](packages/taskop-shell/README.md#adding-a-command);
  - an operation: [adding an operation](packages/taskop-operations/README.md#adding-an-operation);
  - a CLI command or a reporter: [the CLI README](packages/taskop/README.md#extending-the-code);
  - code in the core: [inside the package](packages/taskop-core/README.md#inside-the-package) and
    [the core layers](docs/overview.md#core-layers).
- **Testing** — what to test and with which tool: [docs/testing.md](docs/testing.md).

Every package also has an `AGENTS.md` with its pointers and rules (for example, how the generated `REFERENCE.md`
files are handled).

## Tests and fixtures

- A test sits next to the file it tests; `pnpm test:run` runs vitest with `--typecheck`.
- Assert outcomes — statuses, events, error codes and their `details` (`toMatchObject({ code, details })`) — not
  rendered English text or private helpers.
- Fake hosts in tests answer with real program output from
  [`taskop-shell/fixtures`](packages/taskop-shell/fixtures/README.md), not output typed into the test. A new shell
  command comes with a fixture captured on a real host (or generated from the program's documentation when no host
  can give that output), anonymized by the rules in that README (`web1`, `203.0.113.10`, no real names, addresses or
  keys).
- What an operation sends to the host is pinned by step snapshots; review the snapshot diff like code.
- `REFERENCE.md` of `taskop-shell` and `taskop-operations` is generated: change the JSDoc, then
  `pnpm vitest run src/reference -u` in the package.

## Pull requests

- Keep a pull request small and about one thing; open an issue first for a large change or a new package-level concept.
- `pnpm check` is green.
- Commit messages say what changed and why, in a short first line and a body when it needs one.
- A behavior change must update the docs in the same pull request: `docs/`, the package README, the generated
  references, the root README and `examples/basic` when they describe what changed.
- New user-facing text is added as a code, with its message in the CLI's catalogs, not as a string
  ([user-facing text as codes](AGENTS.md#user-facing-text-as-codes)).
- No secrets, real hostnames or addresses in code, tests, fixtures or docs.

By contributing you agree that your contribution is licensed under the [MIT License](LICENSE).
