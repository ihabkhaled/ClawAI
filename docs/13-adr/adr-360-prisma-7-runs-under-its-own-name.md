# ADR-360: Prisma 7 runs under its own name until Prisma 8 can replace it

- Status: Accepted
- Date: 2026-12-31
- Asked by: the owner, on pull request #438 (`prisma` 7.10.1 to 8.0.1)

## Context

`prisma` 8 is a new product, not a newer Prisma 7. There is no `@prisma/client` 8 and no `@prisma/adapter-pg` 8. The new
CLI refuses `generate` and `migrate deploy` (`CLI.V7_COMMAND`), so with only the version changed no client is generated
and no container migrates its database. Queries use another API (`db.orm.public.User...`) and migrations another
history. About 2,250 TypeScript files here use the Prisma 7 client.

The [official guide](https://www.prisma.io/docs/guides/upgrade-prisma-orm/postgresql-incremental) moves an application
in five phases and says an application may stop between any two. Prisma 7 gets fixes for 18 months after 8.0.1.

## Decision

1. **Phase 1 is done for all 19 PostgreSQL services.** The CLI is `@prisma/prisma7` (command `prisma7`), the config is
   `prisma7.config.ts`. `@prisma/client`, `@prisma/adapter-pg`, schemas, migrations and queries stay on 7.10.1.
2. **`@prisma/prisma7` is a production dependency.** Production images run `prisma7 migrate deploy` at start.
   `tools/__tests__/prisma7-own-name.test.mjs` pins both points.
3. **Prisma 8 is not installed in the workspace yet.** `@prisma/client` 7 lists `prisma` as an optional peer, so npm puts
   a root `prisma` 8 into every production image: 1,048 MB of modules in chat-service instead of 394 MB, with a `tar`
   that has open high advisories. Nothing would use it.
4. **`npm run prisma8:check` says which schemas Prisma 8 can read.** It installs Prisma 8 in a temporary folder. Today 18
   of 19 are ready. memory-service needed `extensions = [vector]`, which makes an empty migration.

## What still blocks Prisma 8

- research-service: two `pg_trgm` search indexes name an operator class (`gin_trgm_ops`). A Prisma 8 schema cannot, and
  PostgreSQL has no GIN index on text without one.
- `@db.Date` and `@db.Time` fields become strings and `Decimal` becomes a `BigNumber`: every reader changes, money too.
- The root `effect` override forces 3.x, and Prisma 8 pins 4.2.0: scope the override to `@prisma/config` first.
- `prisma db sign` and then `prisma db migrate` take over migrations in production, once per database.

## Consequences

- `npx prisma migrate ...` no longer finds a config. Use `npx prisma7 ...` or the npm scripts, whose names did not change.
- A database does not change: same engine version, same `_prisma_migrations` table, same SQL files. Rollback is the
  previous image.

## Alternatives

- Close the pull request and ignore major 8: the names stay taken and the same work comes back later.
- Rewrite every query for Prisma 8 in one change: impossible to review, and research-service cannot follow.
- Install Prisma 8 at the root next to 7, as the guide's phase 2 does: the image cost above, for no user.
