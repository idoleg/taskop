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
root's dev dependencies, so a package can't be linted on its own. `pnpm check` checks the relative links of the
Markdown files, builds every package once, then runs `typecheck`, `lint` and `test:run` in all of them; the separate
scripts and the commands for one package are in [AGENTS.md](AGENTS.md#commands), and what CI runs [below](#ci). While
you work, `pnpm lint:fast` lints with ESLint's cache; `pnpm check` and CI don't use it, since type-aware results can go
stale. To try the CLI on your machine, run [`examples/basic`](examples/basic/README.md): its tasks are read-only.

pnpm installs no version that has been on npm for less than 7 days (`minimumReleaseAge` in `pnpm-workspace.yaml`):
`pnpm add` picks the newest version that is at least 7 days old, and fails when you ask for a younger one explicitly. How to update dependencies and handle a vulnerability:
[the dependencies skill](.claude/skills/dependencies/SKILL.md).

## Layout

```
packages/
  taskop-shell/        commands and the parsing of their output; runs nothing
  taskop-core/         config, contexts and primitives, transports, the runner, events
  taskop-operations/   built-in idempotent operations and secret sources
  taskop/              the taskop CLI
docs/                  how taskop works internally, across all four packages; assets/ — the README's recording
examples/              working configs: basic, and five more with tests; checked with the packages
scripts/               repository scripts: smoke-packages.ts, package-readme.ts, check-links.ts
.changeset/            the changesets config and the pending changesets
.github/               CI, the release workflow, issue and pull request templates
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

## CI

[`ci.yml`](.github/workflows/ci.yml) runs on every pull request and push to `main`, on the Node version of
[`.node-version`](.node-version) (the minimum the packages support) and the pnpm of `packageManager`:

- **check** — [actionlint](https://github.com/rhysd/actionlint) on the workflows (a pinned release checked by its
  sha256, with shellcheck on their `run:` scripts), then `pnpm install --frozen-lockfile` and `pnpm check`: its first
  step, `pnpm check:links` ([`scripts/check-links.ts`](scripts/check-links.ts)), checks that every relative link and
  image in the tracked Markdown files (except changelogs and changesets) points to a file or folder of the repository
  and every `#anchor` to a heading of the target file, by GitHub's rules; external links aren't checked. After a
  change to a workflow, `pnpm lint:workflows` runs a locally installed `actionlint` (optional:
  `brew install actionlint shellcheck`, or see its install docs);
- **package** — `pnpm smoke:packages`: packs the four packages, checks the tarballs (no `workspace:` or `catalog:` left
  in their `package.json`, no tests in them, `publint`, `@arethetypeswrong/cli`, the repository's README in `taskop`),
  installs them with npm into an empty
  project outside the workspace and runs `taskop list` and `taskop run system --check` on a copy of
  [`examples/basic`](examples/basic/README.md).

Run the same locally before a change to `package.json`, `exports` or `files`: `pnpm smoke:packages` (npm),
`pnpm smoke:packages --all` (npm, pnpm with strict peers, yarn with `node_modules` and with Plug'n'Play), `--keep` to
look into the projects afterwards.

The `taskop` package is packed with the repository's README, not its own: on npm the CLI is the face of the project.
Its `prepack` swaps the README in, with the relative links pointing at the version's tag on GitHub, and `postpack`
puts the CLI README back ([`scripts/package-readme.ts`](scripts/package-readme.ts)). If a pack breaks midway, the next
pack or `git restore packages/taskop/README.md` brings it back.

The recording at the top of the README, [`docs/assets/taskop-demo.gif`](docs/assets/taskop-demo.gif), replays the
output of "A quick look" ([`docs/assets/demo/replay.ts`](docs/assets/demo/replay.ts)) and needs no servers. When that
output changes, update the replay and run `pnpm demo:gif` (needs `vhs`, `ffmpeg` and `gifsicle`:
`brew install vhs gifsicle`).

## Pull requests

- Keep a pull request small and about one thing; open an issue first for a large change or a new package-level concept.
- `pnpm check` is green.
- A change users will notice comes with a changeset (below).
- Commit messages say what changed and why, in a short first line and a body when it needs one.
- A behavior change must update the docs in the same pull request: `docs/`, the package README, the generated
  references, the root README and `examples/basic` when they describe what changed.
- New user-facing text is added as a code, with its message in the CLI's catalogs, not as a string
  ([user-facing text as codes](AGENTS.md#user-facing-text-as-codes)).
- No secrets, real hostnames or addresses in code, tests, fixtures or docs.

## Changesets

Versions and changelogs are kept by [changesets](https://changesets.dev). A change users will notice — a fix, a new
option, a changed behavior, a breaking change — adds a changeset in its pull request:

```bash
pnpm changeset
```

It asks which packages the change touches, the bump and a summary, and writes `.changeset/<name>.md`; commit it with
the change. Before 1.0 a breaking change is a `minor` bump and everything else a `patch`. The summary goes into the
changelogs as it is: one or two sentences for a user, not a commit message. Tests, refactors, tooling and docs of the
repository need no changeset, except the root `README.md`: it is what the `taskop` page on npm shows. The four packages are a `fixed` group, so they always share one version.

## Releases

[`release.yml`](.github/workflows/release.yml) acts only when a pull request is merged into `main`. It runs on every
push to `main`, so that the `npm` environment and npm's trusted publisher see `refs/heads/main`, and its first step
asks the GitHub API whether the pushed commit is the merge of a pull request into `main` (the PR's `merge_commit_sha`
is that commit: true for merge commits, squash merges and rebase merges, where it is the last rebased commit). A
direct push does nothing: changesets pushed directly wait for the next merged pull request.

1. With pending changesets, it opens or updates the **Version Packages** pull request: the new versions,
   `CHANGELOG.md` of each package, the changesets removed. Nothing is published yet. The bot opens it with
   `GITHUB_TOKEN`, and a pull request opened that way starts no workflows, so the same job then starts CI on
   `changeset-release/main` with `workflow_dispatch` (the one event `GITHUB_TOKEN` may trigger workflows with); there
   `check` and `package` are skipped (the pull request holds only versions and changelogs, and verify runs everything
   before a publish), and a skipped job counts as a passed required check, so the pull request can be merged at once.
2. With no changesets and versions that aren't on npm yet — after that pull request is merged — the **verify** job
   runs `pnpm check` and `pnpm smoke:packages --all`, and the **publish** job waits in the `npm` environment for the
   maintainer's approval. Publish only builds, packs the packages with pnpm (which replaces `workspace:` and
   `catalog:` ranges) and publishes them through npm trusted publishing: the workflow uses no npm token, and npm adds
   a provenance statement to each version. Then it pushes a git tag and a GitHub release per package. Tests and the
   smoke run stay in verify, which has no OIDC token, so code they run can't publish.

Approve or reject a pending publish before merging new changesets: while changesets are pending, a run versions
instead of publishing.

### Setting it up

1. Create the `npm` environment (required reviewer: the maintainer, deployments from `main` only) **before**
   `release.yml` reaches `main`: a job that names a missing environment creates it without protection.
2. `release.yml` reaches `main` in a pull request, and merging it goes to publish mode right away: the packages are
   at `0.2.0` with no changesets, and `0.2.0` isn't on npm. Approve the publish once each package has a trusted
   publisher on npmjs.com (repository `idoleg/taskop`, workflow `release.yml`, environment `npm`).
3. After the first CI publish, set **Require two-factor authentication and disallow tokens** in the publishing access
   settings of each package on npmjs.com.

Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md). By contributing you agree that your
contribution is licensed under the [MIT License](LICENSE).
