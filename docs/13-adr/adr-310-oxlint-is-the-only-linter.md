# ADR-310: Oxlint is the only linter; ESLint is removed

- Status: Accepted (2026-12-17, the owner asked for the old libraries, their configs and their documents to go)
- Amends: [ADR-306](adr-306-oxlint-shared-test-processes-and-one-check-per-job.md) (the ESLint configs no longer stay as the reference) and [ADR-059](adr-059-split-eslint-architecture-plugin.md) (the architecture rules moved)
- Evidence: the before and after lint findings were identical (580 findings in 32 workspaces), and `npm run lint:fixtures` proves every enabled rule still fires
- Rules: [rule 48](../../rules/48-lint-and-test-only-what-changed.md), [rule 23](../../rules/23-git-commits-hooks-and-release-gates.md)

## Context

[ADR-306](adr-306-oxlint-shared-test-processes-and-one-check-per-job.md) made Oxlint the gate but kept 26 ESLint configs
and the ESLint packages in 25 `package.json` files, as the reference for a side-by-side comparison. The comparison
passed on current main: every rule had a working Oxlint replacement and the findings matched. Keeping ESLint after that
meant two linters to upgrade, two sets of documents, and packages that nothing ran.

## Decision

1. **Oxlint is the only linter.** Every `eslint.config.mjs` is deleted (root, 24 workspaces, the unused one in
   `agent-cli`). No workspace lists an ESLint package.
2. **ESLint packages stay once, in the root `package.json`, as a rule library that never runs.** The Oxlint JS plugins
   (`claw`, `frontend`, `security`) load the real upstream rule code from `eslint-plugin-unicorn`, `-import-x`, `-security`,
   `-react`, `-jsx-a11y`, `@typescript-eslint/eslint-plugin` and four `eslint` core rules, so rule ids, messages and
   `eslint-disable` comments are unchanged. Unicorn, import-x and typescript-eslint import `eslint` helpers while they
   run, so `eslint` stays listed too (with `eslint-import-resolver-node`, which import-x loads).
3. **Removed:** `@eslint/js`, `@eslint/compat`, `typescript-eslint`, `eslint-config-next`, `eslint-plugin-react-hooks`
   (Oxlint has the hooks rules), `eslint-plugin-import` (and its override), and every workspace-level copy.
4. **The architecture rules moved** from `eslint/architecture-plugin/` to `tools/lint/architecture/` and their tests run
   on Oxlint's own `RuleTester` (`npm run architecture:check`).
5. **The parity tool is replaced by a fixture proof.** `tools/lint/parity.mjs` and `parity-allowlist.json` are gone.
   `tools/lint/rule-fixtures.mjs` (`npm run lint:fixtures`, and the tooling tests) checks that every rule an Oxlint config
   switches on has a violation fixture, and that Oxlint flags it. The 8 accepted warnings only Oxlint reports are in
   `tools/lint/reviewed-warnings.json`.
6. **The fixture sandbox is linted for real.** The throwaway folder is git-ignored, and Oxlint skips what git ignores,
   so the run passes `--no-ignore=vcs`. Before this, the old check silently linted nothing and was not part of GitHub's checks.

## Consequences

- One linter to upgrade. Raising a root `eslint-plugin-*` package is judged by `npm run lint:fixtures` and `npm run lint:ratchet`.
- The comparison with ESLint is gone for good. The one known narrow difference: `react/display-name` does not flag an
  arrow function that returns an arrow component inside a test file (`use-deep-research-actions.test.tsx`).
- `typescript` stays 6.0.3 because the typescript-eslint rule library caps its peer range at <6.1. Builds and
  typecheck use TypeScript 7 (`typescript7`). Removing TypeScript 6 waits for that library.
- Five baseline entries are now above the real count; `npm run lint:baseline` locks the lower numbers in.

## Rollback

Revert the merge commit. ESLint configs and packages return from history; nothing stored depends on them.
