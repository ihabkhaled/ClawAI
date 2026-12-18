import { describe, expect, it } from 'vitest';

import { ResearchCatalogImportProblem } from '@/enums/research-catalog-import-problem.enum';
import { parseResearchCatalogImport } from '@/utilities/research-catalog-import.utility';

const NOW = new Date('2026-12-18T03:00:00.000Z');
const line = (domain: string, verdict = 'READ_FEED'): string => JSON.stringify({ domain, verdict });

describe('parseResearchCatalogImport (what the preview shows before anything is sent)', () => {
  it('reads one JSON object per line and numbers the problems by line', () => {
    const text = [line('a.example.com'), 'not json', '', line('b.example.com', 'NOPE'), '[1]'].join(
      '\n',
    );
    const result = parseResearchCatalogImport(text, NOW);
    expect(result.payload?.sites.map((site) => site.domain)).toEqual(['a.example.com']);
    expect(result.errors).toEqual([
      { line: 2, problem: ResearchCatalogImportProblem.INVALID_JSON },
      { line: 4, problem: ResearchCatalogImportProblem.VERDICT_INVALID },
      { line: 5, problem: ResearchCatalogImportProblem.NOT_AN_OBJECT },
    ]);
  });

  it('reads one whole document with a sites list and keeps its run id and vantage', () => {
    const text = JSON.stringify({
      runId: 'run-7',
      vantage: 'lab',
      sites: [{ domain: 'x.example.org', verdict: 'DEAD' }],
    });
    const result = parseResearchCatalogImport(text, NOW);
    expect(result.errors).toEqual([]);
    expect(result.payload).toMatchObject({ runId: 'run-7', vantage: 'lab' });
  });

  it('gives a paste with no run id a made-up one and the admin vantage', () => {
    const result = parseResearchCatalogImport(line('a.example.com'), NOW);
    expect(result.payload?.runId).toBe('ui-2026-12-18T03:00:00.000Z');
    expect(result.payload?.vantage).toBe('admin-upload');
  });

  it('flags a domain that is missing, is a URL path or an address, and a repeated domain', () => {
    const text = [
      JSON.stringify({ verdict: 'DEAD' }),
      JSON.stringify({ domain: 'localhost', verdict: 'DEAD' }),
      JSON.stringify({ domain: '../../etc/passwd', verdict: 'DEAD' }),
      line('dup.example.com'),
      line('DUP.example.com'),
    ].join('\n');
    const result = parseResearchCatalogImport(text, NOW);
    expect(result.errors.map((error) => error.problem)).toEqual([
      ResearchCatalogImportProblem.DOMAIN_MISSING,
      ResearchCatalogImportProblem.DOMAIN_MISSING,
      ResearchCatalogImportProblem.DOMAIN_MISSING,
      ResearchCatalogImportProblem.DUPLICATE_DOMAIN,
    ]);
    expect(result.payload?.sites).toHaveLength(1);
  });

  it('stops at the 500th site with one problem, so a huge paste cannot fill the preview', () => {
    const text = Array.from({ length: 800 }, (_, index) =>
      line(`s${String(index)}.example.com`),
    ).join('\n');
    const result = parseResearchCatalogImport(text, NOW);
    expect(result.payload?.sites).toHaveLength(500);
    expect(result.errors).toEqual([
      { line: 501, problem: ResearchCatalogImportProblem.TOO_MANY_LINES },
    ]);
  });

  it('treats a prototype-pollution key as plain data, never as an object to merge', () => {
    const text = '{"domain":"a.example.com","verdict":"DEAD","__proto__":{"polluted":true}}';
    parseResearchCatalogImport(text, NOW);
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
  });

  it('returns nothing and no problem for an empty paste', () => {
    expect(parseResearchCatalogImport('  \n\n', NOW)).toEqual({ payload: null, errors: [] });
  });
});
