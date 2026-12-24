---
name: upgrade-or-merge-a-dependency-pr
summary: Apply every open Dependabot pull request and alert in one batch that only moves versions up - collect, take the highest version, rebuild one lockfile, check it for downgrades and stale entries, pin actions by SHA, review major releases, prove every workspace and a booted scanned image, and let the pull requests close after the push.
task_keywords:
  [
    dependency upgrade,
    upgrade dependencies,
    dependabot,
    dependabot pr,
    renovate,
    bump,
    version bump,
    merge dependency pr,
    lockfile,
    package-lock,
    downgrade,
    major version,
    github actions pin,
    npm install,
    overrides,
    peer dependency,
    hoisting,
  ]
applies_to: [apps/claw-*, apps/claw-frontend, packages/shared-*, tools/deps, .github/workflows]
required_rules:
  [
    70-dependency-upgrades-only-move-up,
    69-security-pass-on-every-change,
    23-git-commits-hooks-and-release-gates,
    60-qa-evidence-is-mandatory-and-machine-checked,
  ]
affected_workspaces: [apps/claw-*, apps/claw-frontend, packages/shared-*]
required_tests:
  [tools/__tests__/no-downgrade.test.mjs, tools/__tests__/hoisted-test-environment.test.mjs]
required_docs: [rules/70-dependency-upgrades-only-move-up.md]
validation_lane: npm run deps:check -- --base=HEAD --lockfile, every workspace gate, then the hooks - rules/23 gate matrix
---

# Skill: upgrade or merge a dependency PR

The runbook for [rule 70](../rules/70-dependency-upgrades-only-move-up.md). **Always bump, never downgrade.**

## When to use

- A Dependabot or Renovate PR is open, a Dependabot alert or `npm audit` finding appeared, or someone asks
  to upgrade a library, tool, action or base image.

## When NOT to use

- A new dependency for a feature: use [add-library-adapter](add-library-adapter.md); rule 70 still holds.
- A broken or compromised release that must be rolled back: that is an incident. Write the waiver
  (rule 70, Enforcement) after the owner approves it.

## Procedure

### 1. Collect everything

```bash
gh pr list --state open --limit 100 --json number,title,headRefName
gh pr diff <n>                       # read it; look for a line that goes DOWN
gh api "repos/{owner}/{repo}/dependabot/alerts?state=open&per_page=100"
npm audit
cp package-lock.json <scratch>/package-lock.before.json
```

A grouped PR can lower a version it also lists as raised. Read the manifest hunks, not the PR table.

**Look for the PR that never opened.** One unresolvable package fails a whole grouped job.

```bash
gh run list --workflow "Dependabot Updates" --limit 20
gh run view <failed id> --log | grep -E "dependency_file_not_resolvable|npm error|Updating .* from"
```

The `Updating <pkg> from <a> to <b>` lines are what the job would have proposed: take them. Find the
cause in the `npm error` lines. The one seen on 2026-11-30 was
`EOVERRIDE: Override for mongoose@9.13.1 conflicts with direct dependency`: the root had `mongoose` both
as a dependency and as a literal override. Write such an override as `"$<name>"`
(`no-downgrade.test.mjs` fails otherwise).

**Release age.** Do not take a release younger than three days (rule 70 item 4):

```bash
npm view <pkg> time --json           # the publish time of each version
```

`npm install --min-release-age=3` applies the same gate while resolving.

### 2. Choose the versions

For each package: the highest of the base and every PR. Align the families in rule 70 item 6. Put the same
spec in every workspace, the root manifest, shared packages, peer ranges and `overrides` (an override with
a lower floor silently caps nothing and confuses the next reader; raise it too).

`@types/<name>` may become a **deprecated stub** because `<name>` now ships types (`@types/amqplib` 2.x).
Taking the stub is upward and harmless; removing the entry is a separate, stated change.

### 3. Actions

```bash
gh api repos/<owner>/<repo>/git/ref/tags/<tag> --jq '.object.type + " " + .object.sha'
# "tag ..." is an annotated tag, so follow it:
gh api repos/<owner>/<repo>/git/tags/<that-sha> --jq '.object.sha'
grep -rn "<owner>/<repo>" .github/
```

### 4. Rebuild one lockfile

```bash
npm install                          # from the root; never --legacy-peer-deps or --force
npm ls --all                         # must report no "invalid" entry
npm run deps:check -- --base=HEAD --lockfile
```

Then check these, in order. Each one happened on 2026-11-30.

1. **A stale entry survives `npm install`.** `npm ls` says `invalid`. Delete only those
   `packages["<workspace>/node_modules/<name>"]` entries (and the package's own children) from the
   lockfile and run `npm install` again. `npm ci --dry-run` does **not** catch this.
2. **npm overshoots the PR.** Compare with each PR's own lockfile
   (`gh api -H "Accept: application/vnd.github.raw+json" "repos/{owner}/{repo}/contents/package-lock.json?ref=<head sha>"`).
   For a direct dependency above its target, copy that `node_modules/<name>` entry from the PR's lockfile,
   run `npm install`, and confirm npm kept it.
3. **A nested test environment.** Vitest is hoisted to the root and imports `jsdom` from there. If a new
   release adds a peer range that a root copy of another package breaks, npm nests it under one workspace
   and every test there fails with `Cannot find package 'jsdom'`. Find the conflicting peer
   (`npm view <pkg>@<version> peerDependencies`), then fix the conflict (upgrade the holder, or a scoped
   override with a written reason). `hoisted-test-environment.test.mjs` fails on this.
4. **Platform bindings.** `.npmrc` sets `include=optional`. Count the `linux`, `darwin`, `win32` and
   `wasm32` package names before and after; none may disappear.
5. **Flag noise.** npm can drop `dev` and `optional` from bundled (`inBundle`) children of an optional
   parent. Compare flags on entries whose version did not change, and restore them from the old lockfile.
6. **New packages.** List every name that was not in the old lockfile; check who requires it, who
   publishes it and when.

For each transitive drop in the report: find the parent in the old and new lockfile and quote what it
declares now. A drop is acceptable only when the higher copy's only consumer is gone, and the owner or lead
agrees.

### 5. Review behaviour

Read the notes of every major (`gh api repos/<o>/<r>/releases/tags/<tag> --jq .body`) and scan the group
PR body for new defaults. Check a changed default against what the repository runs: for a client library,
connect to the same server version production uses, in a throwaway container.

### 6. Prove it

A lockfile change affects every workspace. With the CI environment variables set:

```bash
npm run build -w @claw/shared-constants  # first, shared-types imports it; then types, utilities, rabbitmq, auth, entitlements
npm run prisma:generate --workspaces --if-present
# for EVERY workspace, one at a time:
npm run typecheck -w <ws> -- --incremental false
npm run lint -w <ws>
npm run test -w <ws> -- --coverage $(node tools/coverage/thresholds.mjs flags <package name>)
npm run build -w <ws>
npm run security:check
npm run knowledge:test:fast
```

- There is no lint cache any more (Oxlint is fast enough), so a lint result is never stale. After a
  rule-library bump (the root `eslint-plugin-*` packages), the check is `npm run lint:fixtures` plus
  `npm run lint:ratchet`.
- CI enforces the floors in `tools/coverage/thresholds.json`, not the numbers in each Vitest config.
  Without the flags a green suite can exit 1 on coverage.
- CI also runs `npm install --no-save vite` before the frontend tests. Check that the hoisted layout
  survives it.

**Windows Smart App Control** can block a newly published native binary (`ERR_DLOPEN_FAILED`, "An
Application Control policy has blocked this file"). Run the affected workspaces' tests in a throwaway Linux
container from a copy that includes the uncommitted changes:
[runbook](../docs/11-runbooks/runbook-smart-app-control-blocks-native-binaries.md). The runbook copies
tracked files only, so add untracked files to the copy list without staging them
(`git ls-files --others --exclude-standard`). Never report a blocked suite as passed.

Build the production image of the frontend and at least one NestJS service, boot each in a throwaway
container, and scan the saved image as CI does, with no Docker socket mounted:

```bash
docker save <image> -o <scratch>/<name>.tar
docker run --rm -v <scratch>:/scan aquasec/trivy:0.70.0 image --input /scan/<name>.tar \
  --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1
```

Do not rebuild or recreate the dev stack for this.

### 7. Land and close

One `chore(deps)` commit through the hooks, with its `Docs:` trailer and QA evidence. After the push,
Dependabot closes each PR the base now satisfies (usually within minutes; `@dependabot rebase` only when
the owner asks for it). Check `gh pr list` and name any PR that stayed open, with the reason.

## Failure modes and pitfalls

- Trusting a PR's green or red CI: its lockfile was built from an older base.
- Reading a new failure after a major as the library's fault. jsdom 31's selector engine rejected a test
  selector that jsdom 30 silently matched against nothing; the assertion (`?.querySelector(...)` with
  `not.toBeNull()`) passed on `undefined` and had never checked anything. Run the old expression on the
  old version before changing the test, and leave the assertion stricter.
- Stopping at `npm ci --dry-run`: it passed a lockfile that was below its own manifest.
- Testing only the workspaces whose manifests changed.
- A green suite from a stale `dist` or `.tsbuildinfo`.

## Definition of done

The checklist in [rule 70](../rules/70-dependency-upgrades-only-move-up.md#definition-of-done), with every
command's exit code in the report and anything not verified named.

## Windows: `npm install` fails with `null edgesOut`

Regenerate the lockfile in a `node:$(cat .nvmrc)-bookworm-slim` Linux container with `npm install --package-lock-only` (2026-12-01).
