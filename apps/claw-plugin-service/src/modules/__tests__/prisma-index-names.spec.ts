import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

// kg item 6: Postgres cuts an identifier at 63 bytes. A unique key or an index whose name Prisma would build is longer
// than that must name itself with `map:` to the name the migration really created, or `prisma migrate diff` wants a
// rename that never ends. A migration that already ran is never edited, so the schema follows it.

// invariant(protocol): the longest identifier Postgres keeps (NAMEDATALEN - 1).
const POSTGRES_IDENTIFIER_MAX = 63;

const PRISMA_DIR = fileURLToPath(new URL('../../../prisma/', import.meta.url));
// eslint-disable-next-line security/detect-non-literal-fs-filename -- this service's own contract
const contract = readFileSync(`${PRISMA_DIR}contract.prisma`, 'utf8');
// eslint-disable-next-line security/detect-non-literal-fs-filename -- this service's own migrations
const migrationOps = readdirSync(`${PRISMA_DIR}migrations/app`, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && /^\d/.test(entry.name))
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- this service's own migrations
  .map((entry) => readFileSync(`${PRISMA_DIR}migrations/app/${entry.name}/ops.json`, 'utf8'))
  .join('\n');

type Constraint = { model: string; defaultName: string; mapped: string | null };

function constraints(): Constraint[] {
  const found: Constraint[] = [];
  for (const block of contract.matchAll(/^ {2}model (\w+) \{(.*?)^ {2}\}/gms)) {
    const [, model = '', body = ''] = block;
    const table = /@@map\("([^"]+)"\)/.exec(body)?.[1] ?? model;
    const column = new Map<string, string>();
    for (const line of body.split('\n')) {
      const field = /^\s+(\w+)\s+\S+/.exec(line)?.[1];
      if (field !== undefined) column.set(field, /@map\("([^"]+)"\)/.exec(line)?.[1] ?? field);
    }
    for (const match of body.matchAll(/@@(?:index|unique)\(\[([^\]]+)\](.*)\)/g)) {
      const options = match[2] ?? '';
      const suffix = options.includes('unique: true') ? 'key' : 'idx';
      const fields = (match[1] ?? '').split(',').map((raw) => raw.trim().split('(')[0] ?? '');
      const mapped = /map:\s*"([^"]+)"/.exec(options)?.[1] ?? null;
      const parts = fields.map((field) => column.get(field) ?? field);
      found.push({ model, defaultName: [table, ...parts, suffix].join('_'), mapped });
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
    const created = [...migrationOps.matchAll(/INDEX \\"([^"\\]+)\\"/g)].map((match) =>
      (match[1] ?? '').slice(0, POSTGRES_IDENTIFIER_MAX),
    );
    const missing = constraints()
      .filter((item) => item.mapped !== null && !created.includes(item.mapped))
      .map((item) => `${item.model}: ${item.mapped ?? ''}`);
    expect(missing).toEqual([]);
  });
});
