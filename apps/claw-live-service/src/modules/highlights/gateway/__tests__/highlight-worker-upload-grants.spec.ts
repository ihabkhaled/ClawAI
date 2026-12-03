// What the isolated worker may do to `highlight_uploads` (ADR-259), checked without a database: the grant list, the
// generated statements and the guard, and that every column the worker's SQL writes is in the grant (so the list
// and the code cannot drift: a worker query on an ungranted column fails in production, never in a spec).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  HIGHLIGHT_WORKER_GUARD_STATEMENTS,
  HIGHLIGHT_WORKER_TABLE_GRANTS,
  HIGHLIGHT_WORKER_UPLOAD_COLUMNS,
} from '../constants/highlight-worker-grants.constants';
import {
  highlightScramVerifier,
  highlightWorkerRoleStatements,
} from '../utilities/highlight-worker-role-sql.utility';

const REPOSITORY = readFileSync(
  join(
    __dirname,
    '..',
    '..',
    'upload-check',
    'repositories',
    'highlight-upload-check.repository.ts',
  ),
  'utf8',
);

/** The columns the repository's UPDATE statements set. */
function columnsSet(source: string): string[] {
  const names = new Set<string>();
  for (const block of source.matchAll(/SET([\s\S]*?)(?:FROM|WHERE)/gu)) {
    for (const match of (block[1] ?? '').matchAll(/(?:^|[\s,])([a-z_]+)\s*=(?!>)/gu)) {
      if (match[1] !== undefined) names.add(match[1]);
    }
  }
  return [...names].sort();
}

describe('the worker grants on highlight_uploads', () => {
  it('may read the table and update only the verdict, the measured facts and its own lease columns', () => {
    expect(HIGHLIGHT_WORKER_TABLE_GRANTS).toContainEqual(['highlight_uploads', 'SELECT']);
    expect([...HIGHLIGHT_WORKER_UPLOAD_COLUMNS].sort()).toEqual(
      [
        'check_attempts',
        'check_generation',
        'check_lease_expires_at',
        'check_lease_owner',
        'check_retry_at',
        'duration_ms',
        'failure_code',
        'height',
        'scanned_at',
        'sha256',
        'status',
        'updated_at',
        'width',
      ].sort(),
    );
  });

  it('never grants who owns the file, how big it is, what it is called, the chunk bitmap or the queued limits', () => {
    for (const column of [
      'id',
      'user_id',
      'extension',
      'size_bytes',
      'chunk_bytes',
      'total_chunks',
      'received',
      'check_max_seconds',
      'check_max_height',
      'check_max_bytes',
      'check_queued_at',
      'created_at',
    ]) {
      expect(HIGHLIGHT_WORKER_UPLOAD_COLUMNS).not.toContain(column);
    }
  });

  it('grants no insert and no delete on the table', () => {
    const grant = HIGHLIGHT_WORKER_TABLE_GRANTS.find(([table]) => table === 'highlight_uploads');
    expect(grant?.[1]).toBe('SELECT');
  });

  it('may upsert the one scanner health row and nothing wider (ADR-259 amendment)', () => {
    expect(HIGHLIGHT_WORKER_TABLE_GRANTS).toContainEqual([
      'highlight_scanner_health',
      'SELECT, INSERT, UPDATE',
    ]);
  });

  it('covers every column the worker repository writes', () => {
    const written = columnsSet(REPOSITORY);
    expect(written.length).toBeGreaterThan(8);
    expect(written.filter((column) => !HIGHLIGHT_WORKER_UPLOAD_COLUMNS.includes(column))).toEqual(
      [],
    );
  });

  it('the role statements grant exactly that list and install the upload guard', () => {
    const statements = highlightWorkerRoleStatements(highlightScramVerifier('p'.repeat(40)));
    const columns = HIGHLIGHT_WORKER_UPLOAD_COLUMNS.join(', ');
    expect(statements).toContain(
      `GRANT UPDATE (${columns}) ON TABLE highlight_uploads TO claw_highlight_worker`,
    );
    expect(statements).toContain(
      'GRANT SELECT ON TABLE highlight_uploads TO claw_highlight_worker',
    );
    expect(statements.join('\n')).toContain(
      'CREATE TRIGGER highlight_worker_upload_guard BEFORE UPDATE ON highlight_uploads',
    );
  });

  it('the guard allows only an upload being checked to move to READY (scanned) or REJECTED (with a code)', () => {
    const guard = HIGHLIGHT_WORKER_GUARD_STATEMENTS.find((statement) =>
      statement.includes('highlight_worker_upload_guard() RETURNS trigger'),
    );
    expect(guard).toBeDefined();
    expect(guard).toContain("OLD.status::text <> 'VALIDATING'");
    expect(guard).toContain("NEW.status::text NOT IN ('VALIDATING', 'READY', 'REJECTED')");
    expect(guard).toContain('NEW.scanned_at IS NULL');
    expect(guard).toContain('NEW.failure_code IS NULL');
    expect(guard).toContain('NEW.check_generation < OLD.check_generation');
    // The API (the owner) is never held back.
    expect(guard).toContain("current_user <> 'claw_highlight_worker'");
  });
});
