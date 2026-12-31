# ADR-300: The NestJS side of the settings registry is one shared package, not a central service and not a copy per service

- Status: Accepted (2026-12-12, owner decision). Package added in this change; the four existing registries (auth, payment, routing, chat) are **not** touched by it and move to the package one by one.
- Related: [rules/76](../../rules/76-business-and-operational-numbers-are-registry-settings.md), [ADR-295](adr-295-business-and-operational-numbers-are-registry-settings.md), [ADR-297](adr-297-payment-service-hosts-its-own-settings-registry.md), [ADR-298](adr-298-chat-and-routing-settings-registries.md), [rules/14](../../rules/14-shared-packages.md), [rules/12](../../rules/12-types-enums-constants-and-declaration-ownership.md), [skill](../../skills/convert-a-constant-to-a-setting.md), [runbook](../11-runbooks/runbook-registry-settings.md)
- Package: `packages/shared-settings-nest` (`@claw/shared-settings-nest`), next to the pure-TypeScript `@claw/shared-settings`.

## Trade-off note (rules/76 item 11)

- **Change.** The Nest code that auth, payment, routing and chat each copy (`modules/tunable-settings`: about 25 source files and as many specs
  per service) becomes one package. A service registers `TunableSettingsModule.register({...})` once and adds only what is its own: its
  registry, the actor resolver, two Prisma models, one migration and the ops entries. No new production service, no runtime call between services.
- **Trigger.** Five more services need a registry (threads, thread-generation, file, research, live). At 25 copied files each that is 125 more
  files that must stay identical, and the comparison of the four existing copies already found four places where they drifted apart (below).
- **Options.**
  1. **A central settings service** (one process owning one database for every service's keys). Rejected by the owner. Estimated cost about 200 to
     230 files (service, schema, auth, the events or API every other service would call to read a key, nginx, compose, CI, Dockerfiles, metrics,
     docs), a new production service with its own database, about 0.3 GB of RAM, and a **new failure point on every hot path**: a service would
     depend on it to start or to read a limit while serving a request. ADR-295 had already rejected it for the same reason (a billing-path read
     would need a network call or its own cache anyway).
  2. **Keep a copy per service.** Rejected: five more copies, and the four we have already differ (see "Drift"). A fix to the audit or the
     version rule has to be made, reviewed and tested nine times.
  3. **A shared package** (chosen). One implementation, tested once with fake delegates and once in a real Nest app, parameterised at the seams
     where services genuinely differ. Each service keeps its own database, its own tables and its own reader, exactly as ADR-295 decided.
- **Cost.** One workspace package (27 source files, 21 specs, 148 tests, 100 % line and 98.8 % branch coverage), added to the root workspaces glob (already
  `packages/*`), `package-lock.json` and the coverage thresholds. A service that adopts it also adds the package to its `package.json` and both
  Dockerfiles. The four existing copies stay until each service switches; until then there are five implementations, not one.
- **Risk if wrong.** The package sits on the write path of every admin settings change (and the boot seed). A defect there would be repeated in
  every adopting service at once. Mitigations: the package has the same tables and the same wire contract as the copies (a service can switch back
  without a migration), it is adopted one service at a time starting with the lowest-risk one, the seed stays `ON CONFLICT DO NOTHING`, and the
  reader (the thing that serves values to the hot paths) is still `@claw/shared-settings`, unchanged by this ADR.
- **Rollback.** Nothing runs differently after this change: no service imports the package yet, so there is nothing to roll back at runtime and
  deleting the package is harmless. After a service adopts it, revert that service's adoption commit: its copy returns from git, the two tables are
  the same tables, no data moves. An older image ignores the tables, as before.
- **Fallback if the registry is down.** Unchanged: the reader serves the last good value, then the default; a `failMode: refuse` key refuses the
  request it guards (rules/76 rule 5). The package adds no network dependency, so it cannot make the registry less available.
- **Decision.** Option 3. One sentence: the duplication is in the plumbing, not in the data or the decisions, so the plumbing is shared and the data
  stays in each service's own database.
- **Dissent.** A shared package couples the release of five services to one implementation, where a copy lets one service change without the
  others. Kept as a cost: a change to the package rebuilds every adopter (the shared build and the Dockerfile completeness checks already handle
  that for the other shared packages), and a service that needs something different overrides it through a parameter or owns that part itself.

## What is shared and what stays per service

| Shared (in the package)                                                                       | Per service (a parameter or a file the service owns)                                                    |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| DTOs and their zod schemas (reason required, key shape, history page size cap)                | the **registry** (`<svc>.settings.ts`): keys, defaults, bounds, danger, fail mode                       |
| row mapping, key-name secrecy check, error to failure mapping                                 | the **actor resolver** (required): who may read and who may write                                       |
| Prisma repository (structural delegate type), compare-and-set, history, boot insert           | the **exception factory** (the service's own `BusinessException` signature)                             |
| seeder, drift report, cached reader provider, audit service, default RabbitMQ audit publisher | the **Prisma client token** (`PrismaService`) and the two models in its `schema.prisma`                 |
| metrics sink and exporter, metric names built from a prefix                                   | the **metrics class** with `registerSection` and the prefix `claw_<service>`                            |
| the admin service (list, update, reset, history) and `HistoryRecordingStore`                  | the **controller parts**: route prefix, role guard, read and write permission decorators, `CurrentUser` |
| the controller factory and the Nest module factory `TunableSettingsModule.register`           | the **migration** and any foreign key (auth links history to `users`; the package never needs one)      |

### Why the controller is a factory

A route prefix is a decorator argument (`@Controller('admin/billing/tunable-settings')`), so it cannot be a module option on one shared class.
`createAdminTunableSettingsController(options)` returns a new class per call: the four routes, their zod pipes and the service call are written
once inside it, and the prefix, the class decorators (`Roles(ADMIN)`), the read and write permission decorators and the `CurrentUser` decorator
come from the service. The permission decorators are applied to the named methods after the class is declared (`SetMetadata` decorators store
their metadata on the method either way); a spec pins which methods carry which decorator, and a wiring spec runs a real Nest app with a guard
that reads them. The alternatives (a base class with an abstract prefix, or a dynamic route registered at boot) are not supported by Nest's
decorators and would have needed a service-side subclass per service, which is the file we are removing.

### Why the Prisma client is a structural interface

The package never imports `@prisma/client` or a service's `generated/prisma`. `TunableSettingsPrismaClient` lists the five delegate methods and
`$transaction` and `$executeRaw` it uses; the raw insert is a tagged template, so every value is a bound parameter. A one-off check during this
change assigned each of the four generated clients (auth, payment, routing, chat) to the interface; all four compile, and a deliberate mismatch
fails. A service that adopts the package gets the same proof from its own typecheck.

## The four drifts the copies had, fixed once

1. **The audit read the wrong row.** `recordAudit` read `history(key, 1)` after the commit, so under two concurrent admin changes the audit line
   could carry the other admin's version and reason. The shared service wraps the store in `HistoryRecordingStore` and audits the history row **this
   request wrote inside its transaction**; it never reads the history table for the audit.
2. **A reset that changed nothing was audited and counted.** The copies counted and audited whenever a row existed in a read taken before the reset.
   `resetSetting` in `@claw/shared-settings` writes no history row when the key has no row, so a reset that lost the race to another reset (or a
   reset of an untouched key) was counted as a change. The shared service counts and audits only when a history row was written. The same rule means an
   update to the value already stored (no row written) is neither counted nor audited, as before.
3. **Two services hard-coded the actor, one derived it.** payment, routing and chat gave every ADMIN both settings permissions; auth derives `canEdit`
   from the real role matrix. The actor resolver is now a **required** option with no default, so each service states its rule in its own file.
4. **Two id formats.** auth's boot insert used `randomUUID()` while the Prisma default is `cuid()`. The shared repository uses `randomUUID()`: the
   `id` column is an opaque text key with no database default and nothing reads its shape, so rows written by the Prisma `cuid()` default and rows
   written by the boot insert coexist. The ids of existing rows are not changed.

## Table contract (what a service's migration creates)

Same as ADR-297 (the no-foreign-key shape): `tunable_settings` (`id` TEXT primary key, `key` VARCHAR(128) unique, `value` TEXT, `version` INT default 1,
`default_hash` VARCHAR(64) null, `updated_at` TIMESTAMP(3), `updated_by_user_id` TEXT null) and `tunable_setting_history` (`id` TEXT primary key, `key`,
`action` VARCHAR(16), `old_value`, `new_value`, `version`, `reason` VARCHAR(500), `actor_user_id` null, `created_at`, index on `(key, created_at)` and on
`actor_user_id`). Prisma models are `TunableSetting` and `TunableSettingHistory` (copy `apps/claw-payment-service/prisma/schema.prisma`, the block under
"Admin-tunable settings registry"). The migration is `IF NOT EXISTS` and additive (copy
`apps/claw-payment-service/deprecated-prisma7-migrations/20261212130000_tunable_settings/migration.sql`). A service whose actors are users it owns may add a foreign
key with `ON DELETE SET NULL` in its own migration, as auth does; the package does not need it.

## Adoption recipe (what a service does)

About eight source files plus the ops entries. Typecheck of the service is the proof the Prisma models fit.

1. **Registry**: `src/modules/tunable-settings/settings/<svc>.settings.ts` (`defineRegistry('<scope>', {...})`), and its spec pinning every default to the
   old constant (rule 76, skill step 7).
2. **Module**: `src/modules/tunable-settings/tunable-settings.module.ts`, a wrapper module that calls `TunableSettingsModule.register({...})` once
   and `exports: [TunableSettingsModule]` (Nest re-exports a module, not a provider of an imported module; one wrapper means one instance, one seed,
   one metrics section). Other modules import the wrapper and inject `CachedSettingsReader` by class.
3. **Actor resolver**: `utilities/<svc>-settings-actor.resolver.ts`, an `@Injectable()` class implementing `TunableSettingsActorResolver`
   (`resolve(caller)` returns `{ id, canEdit, permissions }`). Copy payment's rule (an ADMIN holds both) or auth's (real role matrix); decide, do not default.
4. **Exception factory**: an arrow in the wrapper module mapping `{ message, code, status, details }` to the service's `BusinessException`. The service's
   exception filter must pass `min`, `max` and `currentVersion` from `details` to the body (payment's `pickSettingsErrorDetails`).
5. **Prisma**: the two models in `prisma/contract.prisma` and one migration, `npm run migrate:dev -- --name tunable_settings`.
6. **Package and Docker**: `package.json` gains `@claw/shared-settings` and `@claw/shared-settings-nest` (`"*"`); `Dockerfile` and `Dockerfile.dev` gain the
   `COPY packages/shared-settings-nest/package.json`, `--workspace=packages/shared-settings-nest` (both `npm ci` stages) and the build line
   `cd /app/packages/shared-settings-nest && npm run build` **after** `shared-rabbitmq` and `shared-settings` (the package depends on both, on
   `shared-types` and on `shared-utilities`). `tools/__tests__/dockerfile-shared-package-completeness.test.mjs` and `shared-package-build-order.test.mjs` check it.
7. **Metrics**: the service needs a metrics class with `registerSection(render)` that serves `GET /api/v1/metrics` internally (copy payment's
   `modules/metrics`, three files, if the service has none); the prefix is `claw_<service>`. Add the Prometheus scrape job and a rules file
   (`infra/prometheus/prometheus.yml`, `rules/<svc>-settings.rules.yml`, `rule-tests/<svc>-settings.rules.test.yml`: copy payment's, rename the series).
8. **Route and screen**: if the service's `/api/v1/admin/...` prefix is not already proxied, add the nginx location (`locations.conf` and the distributed
   template). The frontend needs a `REGISTRY_SETTINGS_API_BASES` entry (`apps/claw-frontend/src/constants/registry-settings.constants.ts`), a
   `registry-setting-text/<scope>.ts` dictionary for the 13 locales and the scope in the guard's `SCOPES` list. The generic page then works at
   `/admin/settings/<scope>`.
9. **Docs**: the service guide, the runbook's service list, `tools/tunables/baseline/<workspace>.json` (entries leave as constants convert), and an ADR
   line for the service's first keys.

## What was registered for the new package in this change

Root `package.json` workspaces (`packages/*`, no change), `package-lock.json` (workspace link, package entry, nested `@types/node` like every other
workspace), `tools/coverage/thresholds.json` (both the `floors` and the `workspaces` section, 80 % on every axis), `context/package-boundaries.md` and
`context/architecture-map.md`. The shared build order, the Dockerfile completeness check and the CI path filters read the package manifests and need no
list. Nothing in `apps/*` changed.

## Status

**Update 2026-12-12 ([ADR-301](adr-301-second-money-panel-and-first-adopters-of-the-shared-registry-module.md)):** threads, thread-generation, file and research have adopted the package (seven first keys); live-service deliberately has no registry. The paragraph below is the state when the package landed.

Accepted and built. Not done: no service uses the package yet (the four existing copies are unchanged), so the wiring is proven by specs on an in-memory
Prisma client and a real Nest app, not by a live PostgreSQL. The first adopter is chosen separately; threads, thread-generation, file, research and live
follow the recipe above.
