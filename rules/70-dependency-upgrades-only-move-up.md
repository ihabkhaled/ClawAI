# 70 — Dependency upgrades only move up

**Status:** active, **NON-NEGOTIABLE** (owner order, 2026-11-30) · **Owner:** platform ·
**Runbook:** [skills/upgrade-or-merge-a-dependency-pr.md](../skills/upgrade-or-merge-a-dependency-pr.md) ·
**Command:** `npm run deps:check` ·
**Decision:** [ADR-241](../docs/13-adr/adr-241-dependencies-only-move-up.md) ·
**Extends:** [rules/69](69-security-pass-on-every-change.md) item 5, [rules/23](23-git-commits-hooks-and-release-gates.md)

## Purpose

A dependency PR is a proposal, not a patch to trust. On 2026-11-30 a grouped Dependabot PR raised many
packages and, in the same diff, rewrote `@playwright/test` from `^1.65.1` to `^1.64.1`. The same day `main`
was found installing Playwright 1.64.1 although its manifest asked for `^1.65.1`: the lockfile was stale and
`npm ci --dry-run` accepted it. A third PR (jsdom 31) produced a lockfile on which every frontend test failed
before it started. Merging PRs one by one would have shipped all three.

## Applies to

Every change to a dependency or tool version: `package.json` (all sections and `overrides`),
`package-lock.json`, GitHub Actions in `.github/workflows/` and `.github/actions/`, Dockerfile base images
and installed tools, install scripts, and shared-package peer ranges. It covers a Dependabot or Renovate PR,
a Dependabot alert, an `npm audit` finding and a hand-made upgrade.

## Mandatory rules

1. **Never downgrade.** For every package take the **highest** version among all open PRs and the base
   branch. Where the base is newer than a PR, keep the base. This holds for direct and transitive versions,
   action pins and tool pins.
2. **One batch, one commit.** List every open dependency PR, every open Dependabot alert and `npm audit`
   first, and apply them together in one `chore(deps)` commit that carries no feature code
   ([rules/69](69-security-pass-on-every-change.md) item 5). Re-list before landing: more may have opened.
3. **Do not merge dependency PRs one by one.** Each carries its own lockfile built from an older base, so
   the second merge can lower what the first raised. Apply the versions to the current tree and let npm
   rebuild one lockfile.
4. **Only settled versions.** `npm install` takes the newest release inside a range, which can be hours
   old. A release **younger than three days** is not taken (Dependabot's own job runs with
   `--min-release-age=3`); name it in the report with its age. The one exception is a security fix, with
   the advisory named. Where `npm install` overshoots, set the lock back to the target.
5. **A missing PR is not "nothing to upgrade".** Check the `Dependabot Updates` runs: one unresolvable
   package fails a whole grouped job and no PR appears. Upgrade what that job would have proposed and fix
   its cause. A root `overrides` entry for a package the root also depends on directly is written
   `"$<name>"`, or the next upgrade fails with `EOVERRIDE`.
6. **A framework family has one version.** All `@nestjs/*` core packages, the Vitest packages,
   React with its types, and Prisma with its adapters
   declare the same version in every workspace, shared packages and `overrides` included. The
   `typescript-eslint` and `@typescript-eslint/*` family has one version, at the repo root only (the rule
   library the Oxlint plugins load, ADR-310); workspaces do not list it. Raise a package no
   PR names when a peer requirement needs it, upward only.
7. **Check the lockfile, not only the manifests.** Run `npm run deps:check -- --lockfile` and
   `npm ls --all`. Every listed transitive drop is fixed, or explained with evidence that npm requires it
   (which parent changed, and what it declares now) **and approved by the owner or lead**. `npm ls --all`
   reports no `invalid` entry.
8. **A major version is reviewed.** Read the release notes of every major bump and of any release that
   changes behaviour or a default. Fix the code or the test properly. No skipped test, no loosened
   assertion, no `--legacy-peer-deps`, no `--force`.
9. **An override needs a written reason** in [ADR-241](../docs/13-adr/adr-241-dependencies-only-move-up.md)
   or a later ADR: what it forces, why npm cannot resolve it, what was rejected, and when it can be removed.
   Read `.npmrc` and the existing `overrides` first.
10. **Actions stay pinned to a full commit SHA with a `# vX.Y.Z` comment.** Resolve the SHA of the tag
    yourself with `gh api` (an annotated tag needs a second call to reach the commit) and update every
    workflow and composite action that uses it.
11. **No stale pin stays behind:** Dockerfiles, install scripts, `tools/`, compose files, shared-package
    `peerDependencies` and docs that quote the old version.
12. **A lockfile change affects everything.** Prove it with every workspace's typecheck, lint, tests and
    build, the security check, the tooling tests, and a booted, scanned production image (skill).
13. **The PRs close by themselves.** After the batch is pushed, Dependabot closes each PR whose version the
    base already satisfies. Do not merge them, and comment or close only when the owner asks.

**Hold (owner, 2026-12-21):** the TypeScript 7 major upgrade is not merged from a dependency pull request until the owner says so. It is a
hold, not a downgrade; the native compiler alias stays.

## Prohibited patterns

- Merging or cherry-picking a dependency PR's lockfile.
- Accepting a lower version because a PR, `npm install` or a conflict resolution produced it.
- Reporting an upgrade as done with a PR's CI result, or with only the changed workspaces tested.
- Adding a downgrade waiver to get a gate green. A waiver is for a **broken or compromised release** only.
- An action pinned to a tag or branch, or a SHA copied from a PR without resolving the tag.

## Correct pattern

```bash
gh pr list --state open --label dependencies
gh api "repos/{owner}/{repo}/dependabot/alerts?state=open" && npm audit
# edit every manifest to the highest version, then:
npm install
npm ls --all                              # no "invalid" entry
npm run deps:check -- --base=HEAD --lockfile
```

## Enforcement

`tools/deps/no-downgrade.mjs` compares a change with its merge base and exits 1 when any of these is true:
a `package.json` spec went down (every section and `overrides`), an action pin went down or lost its version
comment, a workspace's direct dependency resolves to an older version, or the lockfile resolves a direct
dependency below its manifest's spec. `--lockfile` lists every transitive drop for review (rule 7); it does
not block, because a new parent release can legitimately need an older copy.

| Where                                     | Runs                                                                                         |
| ----------------------------------------- | -------------------------------------------------------------------------------------------- |
| pre-commit (`tools/gates/pre-commit.mjs`) | the staged tree against `HEAD`; never skipped by a gate receipt                              |
| pre-push (`tools/gates/pre-push.mjs`)     | every pushed range; never skipped by a gate receipt                                          |
| CI `ci.yml`, job `changes` (required)     | the pushed or pull-request range, with the transitive report                                 |
| by hand                                   | `npm run deps:check` (working tree against the default base)                                 |
| tests                                     | `tools/__tests__/no-downgrade.test.mjs`, `tools/__tests__/hoisted-test-environment.test.mjs` |
| gate registry                             | `dependency-no-downgrade` in `tools/gates/registry.mjs`                                      |
| review                                    | rules 2 to 4, 6, 8, 9, 11 and the transitive report have no automatic check                  |

The only way past a finding is an entry in `tools/deps/downgrade-waivers.json` with `name`, `to`, `reason`,
`approvedBy` and `expires` (`YYYY-MM-DD`). An entry missing a field, or expired, waives nothing
([rules/25](25-exceptions-and-waivers.md)).

## Related skills

- [upgrade-or-merge-a-dependency-pr](../skills/upgrade-or-merge-a-dependency-pr.md) ·
  [secure-every-change](../skills/secure-every-change.md) ·
  [run-gates-once-and-land](../skills/run-gates-once-and-land.md)

## Related context

- [rules/23](23-git-commits-hooks-and-release-gates.md) · [rules/69](69-security-pass-on-every-change.md) ·
  [CI pipeline](../docs/08-runtime-devops/ci-cd-pipeline.md) ·
  [Smart App Control runbook](../docs/11-runbooks/runbook-smart-app-control-blocks-native-binaries.md)

## Definition of done

- [ ] Every open dependency PR and alert is in the batch, or named with the reason it is not.
- [ ] `npm run deps:check -- --base=<base> --lockfile` exits 0 and every listed drop is fixed or approved.
- [ ] `npm ls --all` has no invalid entry; framework families agree across all workspaces.
- [ ] Major and behaviour-changing release notes are read, and what they changed is written down.
- [ ] No stale pin remains; every action SHA was resolved from its tag.
- [ ] Every workspace is typechecked, linted, tested and built; native-binary tests ran in Linux where the
      host blocks them; an image was booted and scanned.
