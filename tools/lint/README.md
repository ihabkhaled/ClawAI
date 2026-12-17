# Lint tooling

Oxlint is the only linter ([ADR-310](../../docs/13-adr/adr-310-oxlint-is-the-only-linter.md)). ESLint does not run anywhere.

| What                               | Where                                                                                                                      |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Backend rules (shared)             | `tools/lint/oxlint/backend.config.mjs`, used by each service's thin `oxlint.config.mts`                                    |
| Frontend rules                     | `apps/claw-frontend/.oxlintrc.json`                                                                                        |
| Root files                         | `oxlint.config.mts`                                                                                                        |
| Plugins that load upstream rules   | `oxlint/claw-plugin.mjs`, `apps/claw-frontend/oxlint-frontend-plugin.mjs`, `apps/claw-frontend/oxlint-security-plugin.mjs` |
| Architecture rules and their tests | `architecture/` (`npm run architecture:check`)                                                                             |
| Lint chosen files (hooks)          | `lint-files.mjs` (`node tools/lint/lint-files.mjs [--fix] [--max-warnings 0] <files>`)                                     |
| Warning ratchet                    | `ratchet.mjs`, `warnings-baseline.json` (`npm run lint:ratchet`, `npm run lint:baseline`)                                  |
| Accepted warnings only Oxlint sees | `reviewed-warnings.json` (file, rule, reason)                                                                              |
| Proof that each rule fires         | `rule-fixtures.mjs`, `__fixtures__/` (`npm run lint:fixtures`; also in the tooling tests)                                  |

## Rule ids

Ids are the upstream names (`@typescript-eslint/no-explicit-any`, `unicorn/...`, `no-restricted-syntax`). `oxlint/rule-ids.mjs`
maps Oxlint's own codes back to them, so the baseline, the fixtures and `eslint-disable` comments keep working.

## The ESLint packages in the root `package.json`

They are a rule library, not a linter. The Oxlint plugins load rule code from `eslint-plugin-unicorn`, `-import-x`,
`-security`, `-react`, `-jsx-a11y`, `@typescript-eslint/eslint-plugin` and `eslint` (whose helpers those plugins import at
run time). A test fails if any workspace lists an ESLint package or an `eslint.config.*` returns.

## Adding or changing a rule

1. Enable it in the config file above.
2. Add a fixture `tools/lint/__fixtures__/<family>/<path>.fixture` whose first lines are `// corpus: <rule>` (and
   `| <message part>` for a `no-restricted-syntax` ban). A rule nothing can trigger gets a written reason in
   `__fixtures__/untriggerable.json` instead.
3. Run `npm run lint:fixtures`. Then `npm run lint:ratchet`.

A fixture lives in a git-ignored sandbox during the run, so the run uses `--no-ignore=vcs`; do not remove that flag.
