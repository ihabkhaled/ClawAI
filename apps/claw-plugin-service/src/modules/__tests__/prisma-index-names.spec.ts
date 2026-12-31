import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

// kg item 6: Postgres cuts an identifier at 63 bytes. A unique key or an index whose name Prisma would build is longer
// than that must name itself with `map:` to the name the migration really created, or `prisma7 migrate diff` wants a
// rename that never ends. A migration that already ran is never edited, so the schema follows it.

// invariant(protocol): the longest identifier Postgres keeps (NAMEDATALEN - 1).
const POSTGRES_IDENTIFIER_MAX = 63;

const PRISMA_DIR = fileURLToPath(new URL('../../../prisma/', import.meta.url));
// eslint-disable-next-line security/detect-non-literal-fs-filename -- this service's own schema
const schema = readFileSync(`${PRISMA_DIR}schema.prisma`, 'utf8');
// eslint-disable-next-line security/detect-non-literal-fs-filename -- this service's own migrations
const migrationSql = readdirSync(`${PRISMA_DIR}migrations`, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- this service's own migrations
  .map((entry) => readFileSync(`${PRISMA_DIR}migrations/${entry.name}/migration.sql`, 'utf8'))
  .join('\n');

type Constraint = { model: string; defaultName: string; mapped: string | null };

function constraints(): Constraint[] {
  const found: Constraint[] = [];
  for (const block of schema.matchAll(/^model (\w+) \{(.*?)^\}/gms)) {
    const [, model = '', body = ''] = block;
    const table = /@@map\("([^"]+)"\)/.exec(body)?.[1] ?? model;
    const column = new Map<string, string>();
    for (const line of body.split('\n')) {
      const field = /^\s+(\w+)\s+\S+/.exec(line)?.[1];
      if (field !== undefined) column.set(field, /@map\("([^"]+)"\)/.exec(line)?.[1] ?? field);
    }
    for (const [pattern, suffix] of [
      [/@@unique\(\[([^\]]+)\](.*)\)/g, 'key'],
      [/@@index\(\[([^\]]+)\](.*)\)/g, 'idx'],
    ] as const) {
      for (const match of body.matchAll(pattern)) {
        const fields = (match[1] ?? '').split(',').map((raw) => raw.trim().split('(')[0] ?? '');
        const mapped = /map:\s*"([^"]+)"/.exec(match[2] ?? '')?.[1] ?? null;
        const parts = fields.map((field) => column.get(field) ?? field);
        found.push({ model, defaultName: [table, ...parts, suffix].join('_'), mapped });
      }
    }
  }
  return found;
}

describe('Prisma names of long unique keys and indexes', () => {
  it('finds the constraints it checks', () => {
    expect(constraints().length).toBeGreaterThan(10);
  });

  it('names every key whose default name is past the Postgres limit with `map:`', () => {
    const unnamed = constraints()
      .filter((item) => item.defaultName.length > POSTGRES_IDENTIFIER_MAX && item.mapped === null)
      .map((item) => `${item.model}: ${item.defaultName}`);
    expect(unnamed).toEqual([]);
  });

  it('every `map:` name is one a migration really created, as Postgres keeps it', () => {
    const statements = migrationSql.replaceAll('INDEX IF NOT EXISTS', 'INDEX');
    const created = [...statements.matchAll(/INDEX "([^"]+)"/g)].map((match) =>
      (match[1] ?? '').slice(0, POSTGRES_IDENTIFIER_MAX),
    );
    const missing = constraints()
      .filter((item) => item.mapped !== null && !created.includes(item.mapped))
      .map((item) => `${item.model}: ${item.mapped ?? ''}`);
    expect(missing).toEqual([]);
  });
});
