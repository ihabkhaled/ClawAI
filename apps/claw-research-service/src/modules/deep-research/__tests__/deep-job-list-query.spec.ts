import { describe, expect, it } from 'vitest';

import { listDeepJobsSchema } from '../dto/deep-job-list.dto';
import { cleanSearchText, likeContains } from '../utilities/deep-job-list-query.utility';
import { jobListCountSql, jobListPageSql } from './deep-sql-render';
import { toSourceView } from '../utilities/deep-job-source-view.utility';
import { hasWrittenReport } from '../utilities/deep-job-view.utility';
import type { ResearchJobSource } from '../../../generated/prisma';
import { SOURCE_COLUMN_DEFAULTS } from './deep-research-row-defaults';
import { makeJob } from './deep-research-harness';

const makeSource = (overrides: Partial<ResearchJobSource>): ResearchJobSource => ({
  id: 's1',
  jobId: 'j1',
  url: 'https://example.test/a',
  canonicalKey: 'example.test/a',
  host: 'example.test',
  title: 'A',
  snippet: '',
  query: 'q',
  score: 0,
  fetchTried: false,
  fetched: false,
  contentHash: null,
  providerKind: null,
  publishedAt: null,
  createdAt: new Date(0),
  ...SOURCE_COLUMN_DEFAULTS,
  ...overrides,
});

const parse = (input: Record<string, unknown>) => listDeepJobsSchema.parse(input);

describe('job list query', () => {
  it('turns LIKE wildcards and the escape into plain characters', () => {
    expect(likeContains('100%_\\')).toBe('%100\\%\\_\\\\%');
  });

  it('cleans search text: no NUL, one space between words, no edge space', () => {
    expect(cleanSearchText('  sol\u0000ar \n  energy  ')).toBe('solar energy');
  });

  it('never writes the user text into the SQL, only into parameters', () => {
    const hostile = "x'); DROP TABLE research_jobs; --";
    const sql = jobListPageSql('owner-1', parse({ q: hostile, language: "en'--" }));
    expect(sql.sql).not.toContain('DROP');
    expect(sql.sql).not.toContain("en'--");
    expect(sql.values).toContain(hostile);
    expect(sql.values).toContain('owner-1');
  });

  it('always scopes to the owner and hides removed jobs, in page and count', () => {
    for (const sql of [jobListPageSql('u', parse({})), jobListCountSql('u', parse({}))]) {
      expect(sql.sql).toContain('"userId" = ?');
      expect(sql.sql).toContain('"deletedAt" IS NULL');
    }
  });

  it('sorts only by a column of the allow-list, never by request text', () => {
    expect(jobListPageSql('u', parse({ sort: 'duration', order: 'asc' })).sql).toContain(
      '"activeMs" ASC',
    );
    expect(() => parse({ sort: '"createdAt"; DROP' })).toThrow();
  });

  it('ranks by relevance only when there is search text', () => {
    expect(jobListPageSql('u', parse({ q: 'solar' })).sql).toContain('ts_rank');
    expect(jobListPageSql('u', parse({ sort: 'relevance' })).sql).not.toContain('ts_rank');
  });

  it('computes the offset from page and limit', () => {
    expect(jobListPageSql('u', parse({ page: '3', limit: '50' })).values).toContain(100);
  });

  it('accepts only the four page sizes and defaults to 25', () => {
    expect(parse({}).limit).toBe(25);
    for (const ok of ['10', '25', '50', '100']) {
      expect(parse({ limit: ok }).limit).toBe(Number(ok));
    }
    for (const bad of ['0', '20', '101', '-1', '1e3', 'abc']) {
      expect(() => parse({ limit: bad })).toThrow();
    }
  });

  it('treats empty text filters as not sent', () => {
    const query = parse({ q: '   ', language: '' });
    expect(query.q).toBeUndefined();
    expect(query.language).toBeUndefined();
  });
});

describe('job and source views', () => {
  it('shows a report when Markdown exists or the older summary is ready', () => {
    expect(hasWrittenReport(makeJob({ reportMarkdown: '# a' }))).toBe(true);
    expect(hasWrittenReport(makeJob({ report: { status: 'READY' } }))).toBe(true);
    expect(hasWrittenReport(makeJob({ report: { status: 'WRITING' } }))).toBe(false);
    expect(hasWrittenReport(makeJob({}))).toBe(false);
  });

  it('shows an ownership label only with a recorded source and not UNKNOWN', () => {
    const labelled = toSourceView(
      makeSource({ ownershipLabel: 'STATE', ownershipSource: 'public registry' }),
    );
    expect(labelled.ownershipLabel).toBe('STATE');
    const noSource = toSourceView(makeSource({ ownershipLabel: 'STATE', ownershipSource: null }));
    expect(noSource.ownershipLabel).toBeNull();
    const unknown = toSourceView(
      makeSource({ ownershipLabel: 'UNKNOWN', ownershipSource: 'something' }),
    );
    expect(unknown.ownershipLabel).toBeNull();
  });

  it('keeps the failure reason only for a page that was not read', () => {
    expect(toSourceView(makeSource({ fetched: true, failureCode: 'x' })).failureCode).toBeNull();
    expect(toSourceView(makeSource({ fetched: false, failureCode: 'blocked' })).failureCode).toBe(
      'blocked',
    );
  });
});
