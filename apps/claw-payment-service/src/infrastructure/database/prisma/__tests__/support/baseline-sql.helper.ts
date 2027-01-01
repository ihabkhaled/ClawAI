import { readFile } from 'node:fs/promises';

type BaselineOperation = { id: string; execute?: { sql: string }[] };

/** The SQL the baseline migration runs, per operation, joined in order. */
export async function readBaselineSql(): Promise<string> {
  const text = await readFile('prisma/migrations/app/20261231T1345_baseline/ops.json', 'utf8');
  const operations = JSON.parse(text) as BaselineOperation[];
  return operations
    .flatMap((operation) => operation.execute ?? [])
    .map((step) => step.sql)
    .join(';\n');
}
