# 10 — Repositories and Persistence

## Purpose

Repositories are the only place database queries live. Isolating persistence
behind a repository keeps services free of ORM detail, keeps queries reviewable,
and enforces the "each service owns its data" boundary.

## Applies to

`apps/claw-*/src/**/*.repository.ts`, Prisma contracts (`prisma/contract.prisma`),
Mongoose schemas (audit / client-logs / server-logs).

## Mandatory rules

1. **Pure data access only** — no business logic, no external API calls.
2. **NEVER throw.** Return data or `null`; the service decides what a miss means.
3. **One database operation per method**, using Prisma ORM/Mongoose query builders —
   **no raw SQL**.
4. **Explicit return types** — do not rely on inferred Prisma types leaking out. Row, create and update
   types and enums come from `src/generated/prisma`.
5. **A repository touches only its own service's DB.** No cross-service queries
   (see [03](03-microservice-boundaries.md)).
6. **Schema changes ship with a Prisma migration** (`npm run migrate:dev -- --name <name>`, [52](52-every-schema-ships-a-migration.md))
   and, if new default data is needed, a seed update. Migrations are additive/reversible. The old
   `deprecated-prisma7-migrations/` is reference only, never used.
7. **No secrets returned in plain form** — encrypted columns (e.g. connector
   `encryptedConfig`) stay encrypted; decryption is a service/adapter concern.
8. **One condition per group, never one per row.** A query over a catalogue (models, prices) asks `provider + model IN (...)`
   once per provider; an `OR` with one branch per row passes on a small seed and times out on a synced catalogue.

## Prohibited patterns

- `throw` anywhere in a repository.
- `this.prisma.raw` for domain queries (raw SQL is banned; see the raw form below for what the ORM cannot say).
- `@prisma/client`, `PrismaClient`, or a layer that imitates `findMany`/`$transaction`.
- Business branching (`if (user.role === …)`) inside a repository method.
- A repository method performing two writes / a transaction of unrelated ops
  better expressed in the service.

## Correct pattern

```ts
// apps/claw-connector-service/src/modules/connectors/repositories/connectors.repository.ts (abridged)
async findById(id: string): Promise<ConnectorWithProviderDefinition | null> {
  const row = await this.prisma.orm.public.Connector.where({ id })
    .include('models', (models) => models.count())
    .include('providerDefinition', (definition) => definition.select('key', 'displayName'))
    .first(); // returns null, never throws
  if (row === null) return null;
  const { models, ...connector } = row;
  return { ...connector, _count: { models } };
}
```

## Query mapping (Prisma 7 to 8)

`db` is the service's `PrismaService` or a `tx`; models live under `db.orm.public.<Model>`.

| Prisma 7                      | Prisma 8                                                                                           |
| ----------------------------- | -------------------------------------------------------------------------------------------------- |
| `findMany`                    | `.where(..).orderBy((u) => u.createdAt.desc()).offset(n).limit(n).all()`                           |
| `findFirst`, `findUnique`     | `.where(..).first()`                                                                               |
| operators                     | `.where((u) => u.age.gte(3))`; `and or not all` from `@prisma/orm-postgres/orm-client`             |
| optional filter (`undefined`) | `.with(optionalFilters({ a }))`; an owner or tenant id is never optional                           |
| `select`, `include`           | `.select('a', 'b')`, `.include('rel', (r) => r.select('x'))`; a required to-one: `withRelation`    |
| `_count`, relation filter     | `.include('items', (i) => i.count())`; `u.items.some(..)`, `.none()`, `.every()`                   |
| `create`, `createMany`        | `.create(data)`, `.createAndCount(rows)` or `.createAll(rows)`; `{ onConflict: 'skip' }`           |
| `update`, `delete` by id      | `requireRow(await ..where({ id }).updateFirst(data), 'User')`; `deleteFirst` the same              |
| `updateMany`, `deleteMany`    | `.updateAndCount(data)`, `.deleteAndCount()`; a filter is required (`all()` if every row is meant) |
| `{ increment: n }`            | `.updateAndCount((u, { fns }) => ({ n: fns.add(u.n, 1) }))`                                        |
| `upsert`                      | `.upsert({ create, update, conflictOn: ['a', 'b'] })`                                              |
| `count`, `aggregate`          | `.aggregate((agg) => ({ total: agg.count() }))`; also `.groupBy('a').aggregate(..)`                |
| `$transaction`                | `db.transaction(async (tx) => ..)`, one statement at a time; no array form; default timeout 5 s    |
| `P2002`, `P2003`, `P2034`     | `isUniqueViolation`, `isForeignKeyViolation`, `isTransactionConflict` (`@claw/shared-utilities`)   |
| `P2025`                       | `RecordNotFoundError` (thrown by `requireRow`)                                                     |
| `Prisma.Decimal`, `cuid()`    | `BigNumber` from `@prisma/orm-postgres/runtime`; new ids are `cuid2` and are not time ordered      |

Raw SQL is one tagged template; lists go in as arrays, never as spliced text. Every returned column names its codec.

```ts
const plan = db.raw.sql`SELECT id FROM users WHERE id = ANY(${ids})`
  .returnsRow({ id: 'pg/text@1' })
  .build();
const rows = await db.query(plan);
const { affectedRows } = await db.execute(db.raw.sql`DELETE FROM t`.affectedCount().build());
```

Specs wrap the mock with `prismaDouble(handlers)` (from the service's `prisma-double.helper`, built on
`createPrismaDouble` in `@claw/shared-utilities`): queries reach `handlers.user.findMany(..)` as plain objects.

## Enforcement

- **Oxlint** (repository-file restrictions) — bans `throw`, inline declarations.
- **Architecture test** — repositories are the only files importing the DB client;
  no raw-SQL calls.
- **CI job** — `npm run prisma:generate` and `tools/__tests__/prisma-migrations-present.test.mjs` validate contract + migration presence.

- Mechanism: `tools/lint/architecture/rules/repository-no-throw.mjs` - repositories do not throw.

## Related skills

- [07-database-toolkit](../skills/07-database-toolkit.md)

## Related context

- Root `CLAUDE.md` — "Repository Rules", "Data Models (Quick Reference)".
- `.ai/manifests/prisma-models.json`.

## Definition of done

- [ ] No throw / no business logic / no raw SQL in repositories.
- [ ] Methods return data or null with explicit types.
- [ ] Schema change accompanied by a migration (+ seed if needed).
- [ ] No cross-service DB access.
