---
name: contribute
description: How to take a change in the taskop repository from a branch to a merged pull request — keeping the docs true, deciding on a changeset and its bump, checks, review, the pull request and its CI. Use it whenever you change code, docs, examples, scripts or CI in this repository and the change is meant to land in main, and when asked to open or update a pull request here.
---

# Contributing a change to taskop

A procedure, not a rulebook: the rules live in [AGENTS.md](../../../AGENTS.md) (code style, user-facing text,
tests, docs, changesets) and [CONTRIBUTING.md](../../../CONTRIBUTING.md) (pull requests, CI, releases). Read the
parts your change touches; this skill says when to apply them and what is easy to miss. For releases see
[release.md](release.md).

## 1. Branch

- Start from an up-to-date `origin/main` on a new branch; never commit to `main` directly (a direct push to `main`
  starts no release, and `main` takes changes through pull requests).
- One topic per pull request. If more work on the same topic comes up while the pull request is open, add commits to
  it; bring `main` in with a merge, not a rebase, once the branch is pushed.
- Ask the user before you commit, push or open a pull request, unless they already asked for it.

## 2. Make the change

Follow [AGENTS.md](../../../AGENTS.md) and the `AGENTS.md` of the package you touch. New user-facing text is a code
with its message in the CLI's catalogs, never a string in a library.

## 3. Keep the docs true

A change that alters what a document says updates that document in the same pull request. Go through this map for
your change:

| You changed | Update |
|---|---|
| An exported function, type or operation of a package | its JSDoc, then regenerate `REFERENCE.md` (`pnpm vitest run src/reference -u` in `taskop-shell` / `taskop-operations`); [`docs/api.md`](../../../docs/api.md) and the topic doc under [`docs/`](../../../docs/README.md); the package README if it describes it |
| A CLI command or option | [`docs/cli.md`](../../../docs/cli.md); "The CLI at a glance" in the root [`README.md`](../../../README.md); the CLI README |
| A config option, a default, a behavior of the runner | the topic doc under `docs/` (`config.md`, `runner.md`, `context-and-primitives.md`, …) |
| An example | its README, the table in [`examples/README.md`](../../../examples/README.md), the fragments [`docs/how-to.md`](../../../docs/how-to.md) quotes from it |
| A script, the CI or the release workflow | [CONTRIBUTING.md](../../../CONTRIBUTING.md) (layout, CI, releases), the "Commands" of AGENTS.md |
| How a package is built or extended | that package's README and `AGENTS.md` |

**Console output.** When the change alters what the console prints, the copies of that output in the docs go stale:
"A quick look" and "How idempotency works" in the root README, [`docs/cli.md`](../../../docs/cli.md), the replay
behind the README's recording ([`docs/assets/demo/replay.ts`](../../../docs/assets/demo/replay.ts), re-recorded with
`pnpm demo:gif`). **Ask the user first** whether to update them, and list the places: re-recording the GIF needs
`vhs`, `ffmpeg` and `gifsicle`, and a small change may not be worth it.

Docs use generic names only (`web1`, `deploy`, `203.0.113.10`, `app.example.com`), and code in them follows the real
signatures. `pnpm check` checks every relative link and anchor in tracked Markdown files.

## 4. Changeset

Decide whether users of the published packages notice the change:

- **Yes:** source of a package, its `package.json`, the README of `taskop-core`, `taskop-operations` or
  `taskop-shell`, and the **root `README.md`** — it is packed into the `taskop` package as its README
  (`scripts/package-readme.ts`), so a README-only change is user-visible on npm. `packages/taskop/README.md` is not
  packed: it is the CLI's contributor docs.
- **No:** tests, refactors without a visible effect, `docs/` and `examples/` (not packed), scripts, CI.

If yes, add `.changeset/<short-name>.md` (or `pnpm changeset`): the packages it touches and one or two sentences for a
user, not a commit message. The four packages are a `fixed` group: any changeset bumps all four to the same version.

**The bump.** Before 1.0, a breaking change is `minor` and everything else `patch`; `major` is reserved for 1.0.
When the choice isn't obvious — a changed default, a renamed option kept as an alias, a stricter validation, a
behavior that "was a bug" but someone may rely on — **ask the user**, and propose the bump you think fits with a
one-line reason.

## 5. Checks

- `pnpm check` (build, typecheck, lint, tests, links) is green.
- `pnpm smoke:packages` when you touched a `package.json`, `exports`, `files`, the packing of the README or anything
  else that changes the tarballs.
- A workflow change: CI lints `.github/workflows` with actionlint; run `actionlint` locally if you have it. A broken
  workflow file doesn't fail a check — the workflow just doesn't start, so "no checks reported" on a pull request
  means look at the workflow file first (a YAML `#` in an unquoted value starts a comment).
- A test that passes on macOS and fails in CI is often a Linux difference (GNU tar, rsync, slower runners): reproduce
  it in Docker with the Node of `.node-version`. The extra volumes keep the macOS `node_modules` out, the image has no
  pnpm of its own:

  ```bash
  docker run --rm -it -v "$PWD":/repo -v /repo/node_modules -w /repo node:22.18.0 bash
  corepack enable && pnpm install && pnpm check   # inside the container
  ```

  A package's `node_modules` gets the same treatment (`-v /repo/packages/taskop-core/node_modules`) when the
  failing test is in it.

## 6. Review

Before opening the pull request, review the diff: run `/code-review` if it is available, or ask a separate agent to
review it for bugs, broken docs and rule violations. Fix what holds up; mention what you decided not to fix.

## 7. Pull request and CI

- Title: what changes, in plain words. Body: a bullet per change with the why, then one line on the changeset
  ("Changeset: a `taskop` patch, …" or "No changeset: …, why").
- After pushing, watch the checks (`gh pr checks <number> --watch`) and fix failures in new commits. `check` and
  `package` are required.
- The maintainer merges; don't merge it yourself.
