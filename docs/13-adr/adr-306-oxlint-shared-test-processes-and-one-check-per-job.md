# ADR-306: Oxlint, shared test processes and one check per GitHub job

- Status: Accepted (2026-12-16, the owner asked for the performance lab branch to be merged and released)
- Amends: [ADR-060](adr-060-affected-workspace-validation.md) (how lint, typecheck and build fan out over workspaces)
- Evidence: [`PERFORMANCE-LAB-REPORT.md`](../../PERFORMANCE-LAB-REPORT.md), with every number, its method and its raw medians
- Rules: [rule 22](../../rules/22-testing-and-coverage.md), [rule 23](../../rules/23-git-commits-hooks-and-release-gates.md)

## Context

A full GitHub check took about 14 minutes. Most of it was ESLint, a fresh process for every test file, and jobs that
waited for each other. One failed step also hid the checks that came after it in the same job.

## Decision

1. **Oxlint is the linter.** (Amended 2026-12-17 by [ADR-310](adr-310-oxlint-is-the-only-linter.md): the ESLint configs, `parity.mjs` and the allow-list are gone; `tools/lint/rule-fixtures.mjs` replaces them.) The ESLint configs stayed in the tree as the reference, and
   `tools/lint/parity.mjs` (removed on 2026-12-17 with ESLint) compares the two. Reviewed differences are listed with a
   reason in `tools/lint/parity-allowlist.json`.
2. **Test files share worker processes** in the suites that gained from it, with a setup that resets state between
   files. Nine small suites gained nothing and keep their own setup.
3. **One GitHub job proves one thing.** Required checks feed `CI success`; advisory ones never block a release.
   [`ci-job-boundaries.test.mjs`](../../tools/__tests__/ci-job-boundaries.test.mjs) enforces it.
4. **CodeQL runs in four parts**, and a guard proves that together they scan every file one whole scan would.
5. **Local gates read changed files safely.** Names with non-English letters, and renames, can no longer skip a gate.

## Consequences

- A full GitHub check went from 837 s to 299 s, and lint with no cache from 201 s to 52 s (medians, in the report).
- A full local frontend test run peaks at about 15.5 GB of memory on 16 threads, up from 3.8 GB.
- Linting again with nothing changed is slower, because Oxlint keeps no cache.
- A test that leaves state behind can now affect a later file in the same worker. The reset setup covers the known
  cases; a failure that depends on file order is the sign of a new one.
- CodeQL does not follow a data flow from one part into another. Shared packages are scanned in all four.

## Rollback

Revert the merge commit (`git revert -m 1 <merge>`). No stored data or API depends on it;
the next deployment rebuilds the images from the reverted tree.
