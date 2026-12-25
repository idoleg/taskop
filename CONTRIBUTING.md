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
root's dev dependencies, so a package on its own doesn't lint. `pnpm check` builds every package once, then runs
`typecheck`, `lint` and `test:run` in all of them; the separate scripts and the commands for one package are in
[AGENTS.md](AGENTS.md#commands). To try the CLI on your machine, run [`examples/basic`](examples/basic/README.md):
its tasks only read.

## Layout

```
packages/
  taskop-shell/        commands and the parsing of their output; runs nothing
  taskop-core/         config, contexts and primitives, transports, the runner, events
  taskop-operations/   built-in idempotent operations and secret sources
  taskop/              the taskop CLI
docs/                  how taskop works inside, all four packages
examples/basic/        a small working config, type-checked and linted with the packages
eslint.base.js, tsconfig.base.json, pnpm-workspace.yaml   tooling shared by the packages; tool versions in the catalog
```

Dependencies go one way: shell < core < operations, and the CLI over the core
([overview.md](docs/overview.md#packages)).

## Where the rules live

- **Code style, imports, texts, tests, docs** — common to all packages: [AGENTS.md](AGENTS.md). It is written for
  coding agents, and it is the style guide for everyone; ESLint checks what it can.
- **How a package is built and how to extend it** — each package's README: the layout, the contract of its main
  `define*`, its own rules and boundaries, and a step-by-step guide:
  - a shell command: [adding a command](packages/taskop-shell/README.md#adding-a-command);
  - an operation: [adding an operation](packages/taskop-operations/README.md#adding-an-operation);
  - a CLI command or a reporter: [the CLI README](packages/taskop/README.md#extending-the-code);
  - code in the core: [inside the package](packages/taskop-core/README.md#inside-the-package) and
    [the core layers](docs/overview.md#core-layers).
- **Testing** — what to test and with which tool: [docs/testing.md](docs/testing.md).

Every package also has an `AGENTS.md` with its pointers and rules (the generated `REFERENCE.md` files, for one).

## Tests and fixtures

- A test sits next to the file it tests; `pnpm test:run` runs vitest with `--typecheck`.
- A change of the shell check (`taskop-shell/src/shell`) also passes `pnpm test:shells`: it runs the hostile and
  legit templates of the tests in bash 4.4, 5.0, 5.2, 5.3, dash and busybox ash in Docker, one container each, and
  says so and skips when Docker isn't running (`TASKOP_SHELL_GATE_REQUIRED=1` makes that a failure, for CI). It is
  not part of `pnpm check`; the tests cover the installed bash and dash.
- Assert outcomes — statuses, events, error codes and their `details` (`toMatchObject({ code, details })`) — not
  rendered English text or private helpers.
- A host answers with real program output from [`taskop-shell/fixtures`](packages/taskop-shell/fixtures/README.md),
  not output typed into the test. A new shell command comes with a fixture captured on a real host (or generated from
  the program's documentation when no host can give that output), anonymized by the rules in that README (`web1`, `203.0.113.10`, no real names, addresses or keys).
- What an operation sends to the host is pinned by step snapshots; review the snapshot diff like code.
- `REFERENCE.md` of `taskop-shell` and `taskop-operations` is generated: change the JSDoc, then
  `pnpm vitest run src/reference -u` in the package.

## Pull requests

- Keep a pull request small and about one thing; open an issue first for a large change or a new package-level concept.
- `pnpm check` is green.
- Commit messages say what changed and why, in a short first line and a body when it needs one.
- A change of behavior updates the docs in the same pull request: `docs/`, the package README, the generated
  references, the root README and `examples/basic` when they describe what changed.
- New user-facing text is a code with a message in the CLI's catalogs, not a string
  ([texts as codes](AGENTS.md#texts-as-codes)).
- No secrets, real hostnames or addresses in code, tests, fixtures or docs.

By contributing you agree that your contribution is licensed under the [MIT License](LICENSE).
