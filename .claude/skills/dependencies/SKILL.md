---
name: dependencies
description: Updating the dependencies of the taskop repository and handling their vulnerabilities — what can be updated and what is held back, which updates users of the packages notice, plans to show the user before changing anything, checks. Use it when asked to update dependencies or tools, when a vulnerability, a Dependabot alert or pull request, a failed Dependabot job or a `pnpm audit` finding comes up.
---

# Dependencies of taskop

The change itself goes through the [contribute](../contribute/SKILL.md) skill (branch, docs, changeset, checks,
review, pull request); this one says what to update, what not to, and how to tell the two apart.

## 1. Take stock

```bash
pnpm outdated --recursive                    # what has a newer version
pnpm audit                                   # known vulnerabilities in the installed tree
gh api 'repos/idoleg/taskop/dependabot/alerts?state=open' --paginate --jq '.[] | {package: .dependency.package.name, severity: .security_advisory.severity, summary: .security_advisory.summary, fixed_in: .security_vulnerability.first_patched_version.identifier}'
gh pr list --author 'app/dependabot'
```

Where a version lives decides where it changes:

- **The catalog** in [`pnpm-workspace.yaml`](../../../pnpm-workspace.yaml): the development tools shared by the root
  and every package (TypeScript, ESLint and its plugins, vitest, changesets, …), referenced as `catalog:`.
- **A package's `package.json`**: the runtime `dependencies` of a published package.
- **Transitive**: only through `overrides` in `pnpm-workspace.yaml`, with a comment saying why and when it can go.

## 2. Classify every update

| Kind | Examples | Users notice | Changeset |
|---|---|---|---|
| Runtime dependency of a published package | `commander`, `@clack/prompts`, `picocolors` (taskop); `zx`, `tsx`, `typebox`, `diff` (taskop-core); `p-limit`, `tinyglobby`, `diff` (taskop-operations); `typebox` (taskop-shell) | yes: it is installed with the package | yes, when the range changes |
| Development tool | the catalog | no | no |
| Our packages on each other | `workspace:^` ranges, peers | — | never by hand: changesets keeps them |
| Actions | `uses:` pinned by SHA | no | no |

A runtime update that only moves within the existing range (`pnpm update` without changing `package.json`) changes
the lockfile, not what users install: no changeset. Raising the range does, as a `patch`; a new major of a runtime
dependency that changes what users see (output, Node requirement, exports) is a breaking change: ask the user about
the bump ([contribute](../contribute/SKILL.md#4-changeset)).

## 3. What is held back

- **Node.** Everything runs on the minimum the packages support, `>=22.18` (`engines`, `.node-version`, CI): a
  runtime dependency that needs a newer Node would break users on 22.18, and a tool that needs one would break CI,
  which tests on the minimum on purpose. Check `engines` of the new version (`pnpm view <pkg>@<version> engines`).
- **TypeScript** stays below 6.1 while typescript-eslint requires it (the comment in the catalog); look at
  typescript-eslint's supported range before raising it.
- **`@types/node`** follows the Node minimum (22.x), not the latest Node.
- The TypeScript and `@types/node` holds are also `ignore` rules in [`.github/dependabot.yml`](../../../.github/dependabot.yml): when one is
  lifted or a new one appears, change both, with the reason in a comment.
- **Fresh releases.** `minimumReleaseAge` in `pnpm-workspace.yaml` makes pnpm refuse versions younger than 7 days
  (Dependabot's `cooldown` is the same for version updates): a hijacked release is usually pulled within days. Don't work around it;
  the one exception is an urgent security fix, added to `minimumReleaseAgeExclude` with a comment and removed once
  the version is 7 days old.

## 4. Vulnerabilities

1. Find where the vulnerable package comes from (`pnpm why <pkg> --recursive`) and whether it is a runtime
   dependency of a published package or only a tool.
2. Read the advisory and check whether the vulnerable code is reachable from taskop: which function, which input.
   Say what you found; "not reachable" is a finding too, but the update still happens.
3. **Runtime and reachable:** a fix release — update, a `patch` changeset naming the advisory in user words, and tell
   the user it should be released soon. **Development only:** an ordinary update, no changeset.
4. No fixed version yet: an override to a safe version if one exists, otherwise report it to the user with the
   options; never silence `pnpm audit`.

## 5. Plan first, then change

Before changing anything, show the user a plan and let them choose:

- patch and minor updates of tools, as one list (they usually go together);
- each major separately, with what its changelog says breaks and what it would mean here;
- runtime updates separately, with whether users notice them and the changeset each needs;
- what is held back and why (section 3).

Then update what the user picked: the catalog or `package.json` by hand, `pnpm install`, and read the lockfile diff
for surprises (a second copy of a package, a new transitive dependency with an install script — `onlyBuiltDependencies`
in `pnpm-workspace.yaml` lists the only ones allowed to run scripts).

## 6. Checks

- `pnpm check`.
- `pnpm smoke:packages --all` after any runtime dependency change: it installs the packed packages with npm, pnpm
  (strict peers) and yarn (also Plug'n'Play) and catches what the workspace hides — a second copy of `taskop-shell`,
  broken `exports`, a dependency that only resolved through hoisting.
- A new major of an ESLint plugin or of typescript-eslint can add or rename rules: read the lint diff, don't
  silence new findings with disable comments; a rule that doesn't fit the code is turned off in
  `eslint.base.ts` with a reason, after asking the user.

## 7. Dependabot

- **Grouped minor/patch pull request** (`dependencies`, weekly): if CI is green and the lockfile diff holds no
  surprise, it can be merged as is; the maintainer merges.
- **A major** comes as its own pull request: treat it like section 5's majors — read the changelog, fix what breaks
  on its branch or in a new one, add a changeset if users notice.
- **`update_not_possible` in a Dependabot job:** the newest version conflicts with a hold (section 3) or a peer
  range. If it is a hold, add or adjust the `ignore` rule in `dependabot.yml` with the reason; otherwise find the
  blocking range with `pnpm why`.
- **A security update** ignores Dependabot's `cooldown` but not pnpm's `minimumReleaseAge`: for a fix younger than
  7 days its job fails to resolve. Add the package to `minimumReleaseAgeExclude` with a comment (section 3) and
  re-run the job, or update by hand.
- **Actions** come grouped too: the SHA and the `# vX.Y.Z` comment change together. The actionlint binary in
  `ci.yml` is pinned by version and sha256, which Dependabot doesn't see: update both by hand from its release.
