// The DDL a database is built from: every `execute` statement of the app migrations, oldest first.
type MigrationOps = { execute: { sql: string }[] }[];

const OPS = import.meta.glob<MigrationOps>('../../../../../prisma/migrations/app/*/ops.json', {
  import: 'default',
  eager: true,
});

export const MIGRATION_STATEMENTS: string[] = Object.entries(OPS)
  .sort(([a], [b]) => a.localeCompare(b))
  .flatMap(([, ops]) => ops.flatMap((op) => op.execute.map((step) => step.sql)));

export const MIGRATION_SQL = MIGRATION_STATEMENTS.join(';\n');
