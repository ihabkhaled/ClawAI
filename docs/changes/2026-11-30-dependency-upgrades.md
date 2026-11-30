# Dependencies are up to date, and they can no longer go down by accident

## What changed for you

- **Nothing in the product behaves differently.** This is a maintenance release: the open dependency
  proposals are applied together, including the two new major versions used only by the frontend tests
  (jsdom 31 and `@testing-library/jest-dom` 8).
- **The frontend end-to-end test tool is now really on the version the project asked for.** It had been
  installing an older Playwright than the one written in the project.
- **A version can no longer move backwards unnoticed.** A new check stops a commit, a push and the CI run
  when a library or a build action would go to an older version.

## Where

- Every workspace manifest and `package-lock.json`; `.github/workflows/ci.yml`.
- New check: `tools/deps/no-downgrade.mjs` (`npm run deps:check`).
- [rules/70](../../rules/70-dependency-upgrades-only-move-up.md),
  [skills/upgrade-or-merge-a-dependency-pr.md](../../skills/upgrade-or-merge-a-dependency-pr.md),
  [ADR-241](../13-adr/adr-241-dependencies-only-move-up.md).

## Faults found while applying them

- A grouped dependency proposal also moved `@playwright/test` backwards. The base version was kept.
- The lockfile on `main` held Playwright 1.64.1 while the manifest asked for `^1.65.1`. The existing
  lockfile check accepted it.
- The jsdom 31 proposal broke every frontend test: npm installed jsdom where the test runner could not
  import it. Fixed with one scoped override, explained in ADR-241.
- One frontend test (the invoice table on touch screens) had never checked anything. The old test tool
  accepted its broken selector and found nothing; jsdom 31 rejects it. The selector is fixed and the check
  now fails when the table is missing.
- The grouped Dependabot job failed and opened no proposal for its other packages: a second, literal
  `mongoose` version in the root `overrides` made npm refuse the upgrade. The override now follows the
  direct version.

## Left for later

Releases younger than three days are not taken. At the time of this change that left out newer builds of
`amqplib`, `geoip-country`, `docx`, `@hookform/resolvers`, `lucide-react` and the new major `tar` 8.

## Proof

[QA evidence](../qa-evidence/2026-11-30-dependency-upgrades.md).
