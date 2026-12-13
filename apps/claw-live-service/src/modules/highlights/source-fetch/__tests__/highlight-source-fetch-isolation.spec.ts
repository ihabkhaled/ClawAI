/* eslint-disable security/detect-non-literal-fs-filename -- reads this service's own migration file */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { HIGHLIGHT_WORKER_TABLE_GRANTS } from '../../gateway/constants/highlight-worker-grants.constants';

// ADR-302: the sealed token and the daily counter are the API role's alone. The worker has no grant,
// and the migration that creates the tables grants nothing.

const MIGRATION = join(
  process.cwd(),
  'prisma/migrations/20261213120000_highlight_source_fetch/migration.sql',
);

describe('the paid fetch tables and the highlight worker', () => {
  it.each(['highlight_source_fetch_config', 'highlight_source_fetch_days'])(
    'gives the worker no grant on %s',
    (table) => {
      expect(HIGHLIGHT_WORKER_TABLE_GRANTS.map(([name]) => name)).not.toContain(table);
    },
  );

  it('creates both tables, with the bounds as checks, and grants nothing', () => {
    const sql = readFileSync(MIGRATION, 'utf8');

    expect(sql).toContain('CREATE TABLE "highlight_source_fetch_config"');
    expect(sql).toContain('CREATE TABLE "highlight_source_fetch_days"');
    expect(sql).toContain('"quality" IN (360, 480, 720, 1080)');
    expect(sql).toContain('"max_attempts_per_job" BETWEEN 1 AND 5');
    expect(sql).toContain('"max_calls_per_day" BETWEEN 0 AND 100000');
    expect(sql).toContain('"request_timeout_seconds" BETWEEN 30 AND 300');
    expect(sql).not.toMatch(/GRANT|claw_highlight_worker|INSERT INTO/u);
  });
});
