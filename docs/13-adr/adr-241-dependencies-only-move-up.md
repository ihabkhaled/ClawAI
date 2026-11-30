# ADR-241: Dependencies only move up, and one scoped override lets jsdom 31 sit at the root

- Status: Accepted (2026-11-30). Built and proved locally; not deployed.
- Reason: owner order ("always bump, never downgrade") while nine dependency PRs were open, and three faults
  found while applying them.
- QA: [dependency-upgrades](../qa-evidence/2026-11-30-dependency-upgrades.md).
- Rule: [rules/70](../../rules/70-dependency-upgrades-only-move-up.md). Runbook:
  [upgrade-or-merge-a-dependency-pr](../../skills/upgrade-or-merge-a-dependency-pr.md).

## Context

1. A grouped Dependabot PR raised many packages and also rewrote `@playwright/test` from `^1.65.1` to
   `^1.64.1`.
2. `main` installed Playwright 1.64.1 although `apps/claw-frontend/package.json` asked for `^1.65.1`. The
   lockfile's own record of the workspace was stale too, and `npm ci --dry-run` (the root check) passed.
   Only `npm ls` reported `invalid`.
3. The jsdom 31 PR failed all four frontend test shards with `Cannot find package 'jsdom'`. jsdom 31
   declares the optional peer `@napi-rs/canvas ^1.0.13`. `pdf-parse` 2.4.5 (file-service) pins
   `@napi-rs/canvas` to exactly `0.1.80` at the root, so npm would not place jsdom at the root and nested it
   under the frontend. Vitest is hoisted to the root and cannot import from there. The same conflict is why
   `main` already held a second copy of jsdom 31 under `isomorphic-dompurify`.

## Decision

1. `tools/deps/no-downgrade.mjs` blocks a lowered manifest spec, a lowered or unlabelled action pin, a
   direct dependency that resolves lower, and a lockfile below its manifest's spec, at pre-commit, pre-push
   and in the required CI job `changes`. Transitive drops are reported for a person to judge.
2. A rollback needs a reviewed, expiring entry in `tools/deps/downgrade-waivers.json`.
3. Root `overrides` gains one scoped entry: `"jsdom": { "@napi-rs/canvas": ">=0.1.80 <2" }`. It widens only
   the range jsdom's **optional** peer edge accepts. No installed version changes: `@napi-rs/canvas` stays
   `0.1.80`, which `pdf-parse` pins. npm can then keep one hoisted jsdom 31.0.1 for the frontend tests and
   for `isomorphic-dompurify`.

## Why the override is safe, and its limit

- jsdom loads the library with `require('@napi-rs/canvas')` inside `try`, so from the nested position it
  already resolved the same root `0.1.80`. The override changes where jsdom is installed, not what it loads.
- jsdom uses it only for `<canvas>`. workspace-service's HTML sanitiser (through `isomorphic-dompurify`)
  draws nothing. The frontend suite is the proof for the test environment.
- Limit: jsdom's authors support `1.x`. A test that depends on real canvas rendering in jsdom is not covered
  by that support.

## Rejected

- **Force `@napi-rs/canvas` up to `^1.0.13` everywhere.** It overrides `pdf-parse`'s exact pin and changes
  the native library production uses to draw scanned PDF pages for OCR, for the sake of a test dependency.
- **Keep jsdom 30.** A downgrade of an accepted PR; the owner's order forbids it.
- **Add jsdom to the root `devDependencies`.** npm still sees the same peer conflict.
- **A custom Vitest environment that imports the nested copy.** Test-only plumbing that hides a broken tree.

## Remove when

`pdf-parse` depends on `@napi-rs/canvas` `1.x`. Then delete the override, run `npm install`, and keep
`tools/__tests__/hoisted-test-environment.test.mjs` green.

## Consequences

- Dependency PRs are applied in one batch, not merged one by one.
- `npm ls --all` is part of every upgrade, because `npm ci --dry-run` accepts an invalid tree.
