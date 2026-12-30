import { describe, expect, it } from 'vitest';

import {
  type ResearchJob,
  type ResearchJobSource,
  ResearchJobStatus,
} from '../../../generated/prisma';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { fallbackReportOf } from '../utilities/deep-fallback-report.utility';
import { settlementOf } from '../utilities/deep-job-settlement.utility';
import { makeJob } from './deep-research-harness';
import { SOURCE_COLUMN_DEFAULTS } from './deep-research-row-defaults';

const source = (id: string, over: Partial<ResearchJobSource> = {}): ResearchJobSource =>
  ({
    ...SOURCE_COLUMN_DEFAULTS,
    id,
    jobId: 'job-1',
    citationIndex: null,
    snippet: 'a snippet',
    title: `Title ${id}`,
    url: `https://${id}.example/`,
    host: `${id}.example`,
    score: 1,
    note: 'What the page says',
    fetched: true,
    ...over,
  }) as ResearchJobSource;

const ended = (over: Partial<ResearchJob> = {}): ResearchJob =>
  makeJob({
    status: ResearchJobStatus.COMPLETED_PARTIAL,
    stopReason: DeepJobStopReason.REPORT_NOT_WRITTEN,
    reportMarkdown: null,
    ...over,
  });

describe('the report code builds when none was written', () => {
  it('lists every source with its note and number, in the job language', () => {
    const report = fallbackReportOf(
      ended({ language: 'ar-EG' }),
      [source('b', { citationIndex: 2 }), source('a', { citationIndex: 1 })],
      120,
    );
    expect(report).toContain('المصادر والملاحظات');
    expect(report?.indexOf('[1] Title a')).toBeLessThan(report?.indexOf('[2] Title b') ?? 0);
    expect(report).toContain('What the page says');
  });

  it('numbers the sources itself when the job was never handed to a writer', () => {
    expect(fallbackReportOf(ended(), [source('a')], 120)).toContain('[1] Title a');
  });

  it('keeps hostile titles, notes and addresses from making links or markup', () => {
    const report = fallbackReportOf(
      ended(),
      [
        source('a', {
          title: '[click](https://evil.example) <script>',
          note: 'see https://evil.example/now',
          url: 'https://a.example/x)y<z',
        }),
      ],
      120,
    );
    expect(report).not.toContain('<script>');
    expect(report).not.toContain('[click]');
    expect(report).not.toContain('evil.example/now');
    expect(report).toContain('<https://a.example/x%29y%3Cz>');
  });

  it('builds nothing over a written report, for a running job or without sources', () => {
    expect(fallbackReportOf(ended({ reportMarkdown: 'Real' }), [source('a')], 120)).toBeNull();
    expect(
      fallbackReportOf(ended({ status: ResearchJobStatus.WRITING }), [source('a')], 120),
    ).toBeNull();
    expect(
      fallbackReportOf(ended({ status: ResearchJobStatus.FAILED }), [source('a')], 120),
    ).toBeNull();
    expect(fallbackReportOf(ended(), [], 120)).toBeNull();
  });

  it('charges nothing: the row still holds no report', () => {
    const job = ended({ searchesAnswered: 4, failedQueries: 0 });
    expect(fallbackReportOf(job, [source('a')], 120)).not.toBeNull();
    expect(settlementOf(job)).toBe('RELEASE');
  });
});
