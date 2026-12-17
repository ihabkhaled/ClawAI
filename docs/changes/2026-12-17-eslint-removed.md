# ESLint removed, Oxlint is the only linter (2026-12-17)

1. **What was wrong.** After the Oxlint move (ADR-306) 26 ESLint configs and ESLint packages in 25 `package.json` files
   stayed behind as a reference, and about 170 documents still told people to run ESLint.
2. **Removed.** Every `eslint.config.mjs`, the `eslint/` folder, `@eslint/js`, `@eslint/compat`, `typescript-eslint`,
   `eslint-config-next`, `eslint-plugin-react-hooks`, `eslint-plugin-import` and all workspace-level ESLint packages.
3. **Kept once, at the root.** The rule packages the Oxlint plugins load (unicorn, import-x, security, react, jsx-a11y,
   typescript-eslint rules, `eslint` helpers). ESLint never runs. A test keeps it that way.
4. **Moved.** Architecture rules to `tools/lint/architecture/`, tested on Oxlint's RuleTester. The parity tool became
   `tools/lint/rule-fixtures.mjs`, run in the tooling tests, with 246 fixtures proving every enabled rule fires.
5. **Fixed on the way.** The old corpus check linted nothing (the sandbox was git-ignored) and was not in GitHub's checks.
6. **Documents.** Rules, skills, context, agents, app notes, the testing and runtime docs and the wiki now say Oxlint;
   history (QA records, change notes, old ADRs) is left as written. ADR-310 records the decision.
