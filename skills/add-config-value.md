---
name: add-config-value
summary: Add a Zod-validated AppConfig value for a secret, a bootstrap value or a URL and propagate the env var to .env, installers, and docs. A tunable number is a registry setting instead.
task_keywords:
  [
    env var,
    environment variable,
    appconfig,
    config value,
    zod config,
    process.env,
    .env.example,
    install.sh,
    install.ps1,
    environment-variables doc,
  ]
applies_to: [backend, apps/claw-<service>-service/src/app/config, infra]
required_rules: [02-backend-rules, 05-infra-rules, 06-docs-rules]
required_context: [ai-context-pack]
affected_workspaces: [apps/claw-<service>-service]
required_tests: [config validation spec (valid + missing/invalid)]
required_docs: [docs/06-data/environment-variables.md]
validation_lane: the hooks (git commit, then git push) gate this change for its type — rules/23 gate matrix
---

# Skill: Add a Config Value

Configuration is Zod-validated in `src/app/config/app.config.ts`. Code reads from `AppConfig`, never `process.env`. Adding an env var means updating the schema AND every place the variable is declared.

Env vars are only for **secrets and bootstrap values** ([rule 76](../rules/76-business-and-operational-numbers-are-registry-settings.md),
[rules/15](../rules/15-configuration-and-environment.md) rule 8). A number an operator might retune is a registry setting.

## When to use

- A new secret or credential reference, a URL or port, a connection string, or another bootstrap value the service needs
  before it can read the database.

## When NOT to use

- The value is a limit, cap, threshold, timeout, retry count, retention period, rate, weight or an operator switch → it is a
  registry setting: [`convert-a-constant-to-a-setting`](convert-a-constant-to-a-setting.md). Do not add an env var for it.
- The value is an invariant that never changes (wire format, column size, provider limit, security bound, unit table, math) →
  a constant in `src/common/constants/` with `// invariant(<category>): <why>`.
- The value is a secret being exposed to the frontend → forbidden.

## Read first

- [`./resolve-task-context.md`](./resolve-task-context.md).
- [`../rules/05-infra-rules.md`](../rules/05-infra-rules.md), [`../rules/02-backend-rules.md`](../rules/02-backend-rules.md) (no `process.env`).
- Existing `src/app/config/app.config.ts` in the target service.

## Repository discovery steps

1. Read the service's `app.config.ts` to see the Zod env schema and the exposed `AppConfig` accessors.
2. Grep the codebase for the nearest analogous variable to copy its default + placement.
3. List all files that declare env vars: `.env`, `.env.example`, `scripts/install.sh`, `scripts/install.ps1`, `docs/06-data/environment-variables.md`.

## Tests-first plan

- Add a config spec: valid value parses; missing required value fails validation; invalid type/range fails.

## Implementation steps

1. Add the field to the Zod env schema in `app.config.ts` (with `.default(...)` or required + coercion for numbers/booleans).
2. Expose a typed accessor on `AppConfig`; consume it via dependency injection — never `process.env` directly.
3. Add the variable with a working dev value to `.env` and a documented example to `.env.example`.
4. Add it to the generated `.env` block in `scripts/install.sh` AND `scripts/install.ps1`.
5. Document it in `docs/06-data/environment-variables.md` (group + default + description).
6. If the value is needed by other services, add it to each service's schema and to the compose files' `env_file`/`environment` as applicable.

## Security considerations

- Never expose secrets to the frontend; only `NEXT_PUBLIC_*` values reach the browser.
- Never log the value if it is a secret; extend Pino redaction rather than bypass it.
- Secrets stay in `.env` (gitignored) — never commit real credentials.

## Failure modes

- Reading `process.env.FOO` directly → banned; breaks the Zod-validated single source of truth.
- Adding to `.env` but not `.env.example`/installers → fresh installs miss the variable and fail at boot.
- Missing docs entry → environment-variables doc drifts.

## Validation commands

```bash
# The hooks gate the change for its type (rules/23-git-commits-hooks-and-release-gates.md, gate matrix)
git add <explicit paths>
git commit -m "<type>(<scope>): <subject>" -m "Docs: updated <what>"
git push origin <branch>
```

## Documentation updates

- `docs/06-data/environment-variables.md`; update root `CLAUDE.md` Environment Variables section if it is a notable new flag.

## Definition of done

- Zod schema + accessor added, all five env-declaration surfaces updated, config spec green, docs updated.
