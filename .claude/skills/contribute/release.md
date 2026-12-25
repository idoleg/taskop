# Releasing (maintainer)

How a merged changeset becomes a version on npm, and how to check the result. The workflow itself is described in
[CONTRIBUTING.md](../../../CONTRIBUTING.md#releases); this is the order of steps and what to look at.

## The steps

1. **A pull request with a changeset is merged.** The Release workflow's `select-mode` sees pending changesets, the
   `version` job opens or updates the **Version Packages** pull request (branch `changeset-release/main`): new
   versions, `CHANGELOG.md` of each package, the changesets removed. The same job starts CI on that branch, where
   `check` and `package` are skipped (verify runs everything before a publish): they show up as passed within a minute.
2. **Review the Version Packages pull request.** The four packages share one version (`fixed` group); a package
   without changes of its own gets a "No changes in this release" or a dependency-only entry — that's expected. More
   changesets merged before it update the same pull request.
3. **Merge it.** Release goes to publish mode: `verify` runs `pnpm check` and `pnpm smoke:packages --all`, then
   `publish` waits for approval in the `npm` environment: Actions → the Release run → Review deployments → `npm` →
   Approve and deploy.
4. **Publish.** The job packs the packages with pnpm and publishes them through npm trusted publishing (no token,
   with provenance), then pushes a git tag and a GitHub release per package (`taskop@<version>`, …).
5. **npm may hold the versions as staged.** If the account uses staged publishing, the versions wait on
   npmjs.com → Staged Packages until a maintainer approves them with 2FA (after npm's malware scan). Approve all four
   together: `taskop` and `taskop-operations` need the same version of `taskop-core` and `taskop-shell`.

Approve or reject a pending publish before merging new changesets: while changesets are pending, a run versions
instead of publishing.

## Checking the result

```bash
for pkg in taskop-shell taskop-core taskop-operations taskop; do
	curl -s -H 'Cache-Control: no-cache' "https://registry.npmjs.org/$pkg" \
		| jq -c --arg pkg "$pkg" '{pkg: $pkg, latest: ."dist-tags".latest, provenance: (.versions[."dist-tags".latest].dist.attestations.provenance.predicateType // null)}'
done
gh release list -R idoleg/taskop --limit 4
```

- `latest` is the new version for all four and `provenance` is set.
- The npmjs.com page can show the old version for a while after the registry has the new one: trust the registry.
- The `taskop` page shows the root README of the tagged version, its links pointing at that tag.

## When something is off

- **No checks on the Version Packages pull request:** the dispatch from the `version` job failed; run
  `gh workflow run ci.yml --ref changeset-release/main`, or close and reopen the pull request.
- **`publish` fails with an authentication error:** the trusted publisher of a package on npmjs.com doesn't match
  (repository `idoleg/taskop`, workflow `release.yml`, environment `npm`). The packages are published one by one,
  so those whose trusted publisher matches may already be out; fix it and re-run the job, which publishes the rest.
- **A version on npm is wrong:** npm never reuses a version number. Publish a fixed version with a new changeset;
  `npm deprecate` the bad one if users could pick it up.
