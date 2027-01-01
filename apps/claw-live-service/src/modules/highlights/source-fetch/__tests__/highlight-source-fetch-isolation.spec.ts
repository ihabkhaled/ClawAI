/* eslint-disable security/detect-non-literal-fs-filename -- reads this service's own migration file */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { HIGHLIGHT_WORKER_TABLE_GRANTS } from '../../gateway/constants/highlight-worker-grants.constants';

// ADR-302: the sealed token and the daily counter are the API role's alone. The worker has no grant,
// and the migration that creates the tables grants nothing.

const BASELINE = join(process.cwd(), 'prisma/migrations/app/20261231T1343_baseline/ops.json');

type Operation = { id: string; execute: { sql: string }[] };

/** What the baseline runs for the two paid fetch tables, constraints included. */
function paidFetchSql(): string {
  return (JSON.parse(readFileSync(BASELINE, 'utf8')) as Operation[])
    .flatMap((operation) => operation.execute.map((step) => step.sql))
    .filter((sql) => sql.includes('highlight_source_fetch_'))
    .join('\n');
}

describe('the paid fetch tables and the highlight worker', () => {
  it.each(['highlight_source_fetch_config', 'highlight_source_fetch_days'])(
    'gives the worker no grant on %s',
    (table) => {
      expect(HIGHLIGHT_WORKER_TABLE_GRANTS.map(([name]) => name)).not.toContain(table);
    },
  );

  it('creates both tables, with the bounds as checks, and grants nothing', () => {
    const sql = paidFetchSql();

    expect(sql).toContain('CREATE TABLE "public"."highlight_source_fetch_config"');
    expect(sql).toContain('CREATE TABLE "public"."highlight_source_fetch_days"');
    expect(sql).toContain('quality = ANY (ARRAY[360, 480, 720, 1080])');
    expect(sql).toContain('(max_attempts_per_job >= 1) AND (max_attempts_per_job <= 5)');
    expect(sql).toContain('(max_calls_per_day >= 0) AND (max_calls_per_day <= 100000)');
    expect(sql).toContain('(request_timeout_seconds >= 30) AND (request_timeout_seconds <= 300)');
    expect(sql).not.toMatch(/GRANT|claw_highlight_worker|INSERT INTO/u);
  });
});
