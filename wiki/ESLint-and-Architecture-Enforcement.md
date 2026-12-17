# Lint and Architecture Enforcement (Oxlint)

Oxlint is the only linter (ADR-310). ClawAI's Oxlint config files (root `oxlint.config.mts`, a thin `oxlint.config.mts` per backend workspace, shared rules in `tools/lint/oxlint/backend.config.mjs`, and `apps/claw-frontend/.oxlintrc.json`) are an architecture-enforcement layer, not only a style configuration.

It applies targeted rules across:

- backend services, controllers, repositories, managers, guards, interceptors, adapters and utilities;
- frontend architecture;
- shared packages;
- known exception/compatibility files;
- repository-wide declaration and import boundaries.

The repository also ships `tools/lint/architecture/` (rules, config and tests) with its own RuleTester suite (`npm run architecture:check`), `npm run lint:fixtures` proves every enabled rule fires on a violation fixture, and CI has a dedicated **architecture-rules** job.

## Why this matters

Architectural expectations such as layer boundaries and ownership are made executable. That reduces the gap between “documented convention” and “what CI actually blocks.”

See [[Backend-Coding-Standards]], [[Frontend-Coding-Standards]], [[Rules-Catalog]], and [[CI-CD-Pipeline]].
