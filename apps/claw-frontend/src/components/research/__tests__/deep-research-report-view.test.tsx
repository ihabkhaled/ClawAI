import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { DeepResearchReportView } from '@/components/research/deep/deep-research-report-view';
import { DeepResearchJobStatus, DeepResearchReportStatus } from '@/enums/deep-research.enum';
import type { DeepResearchJobDetail } from '@/types/deep-research.types';
import { isAwaitingDeepReport } from '@/utilities/deep-research.utility';

const t = (key: string): string => key;
const NOW = Date.parse('2026-12-01T10:10:00.000Z');

const finished = {
  status: DeepResearchJobStatus.COMPLETED,
  finishedAt: '2026-12-01T10:09:30.000Z',
} as DeepResearchJobDetail;

describe('DeepResearchReportView', () => {
  it('says the report is being written', () => {
    render(<DeepResearchReportView t={t} report={{ status: DeepResearchReportStatus.WRITING }} />);

    expect(screen.getByRole('status')).toHaveTextContent('deepResearch.report.writing');
  });

  it('says the report could not be written', () => {
    render(
      <DeepResearchReportView t={t} report={{ status: DeepResearchReportStatus.UNAVAILABLE }} />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('deepResearch.report.unavailable');
  });

  it('links each citation to its source and shows model text as plain text', () => {
    const { container } = render(
      <DeepResearchReportView
        t={t}
        report={{
          status: DeepResearchReportStatus.READY,
          model: 'a-model',
          generatedAt: '2026-12-01T10:09:40.000Z',
          sections: [
            {
              heading: 'Findings',
              paragraphs: [{ text: '<img src=x onerror=alert(1)>', sources: [1] }],
            },
          ],
          sources: [{ index: 1, title: 'A paper', url: 'https://example.org/paper' }],
        }}
      />,
    );

    expect(screen.getByRole('link', { name: '[1]' })).toHaveAttribute(
      'href',
      '#deep-report-source-1',
    );
    expect(screen.getByRole('link', { name: 'A paper' })).toHaveAttribute(
      'rel',
      'noopener noreferrer',
    );
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('<img src=x onerror=alert(1)>', { exact: false })).toBeInTheDocument();
  });
});

describe('isAwaitingDeepReport', () => {
  it('keeps asking while the report is written or may be about to start', () => {
    expect(isAwaitingDeepReport(finished, NOW)).toBe(true);
    expect(
      isAwaitingDeepReport(
        { ...finished, report: { status: DeepResearchReportStatus.WRITING } },
        NOW,
      ),
    ).toBe(true);
  });

  it('stops once the report is settled, or none came in time', () => {
    expect(
      isAwaitingDeepReport(
        { ...finished, report: { status: DeepResearchReportStatus.UNAVAILABLE } },
        NOW,
      ),
    ).toBe(false);
    expect(isAwaitingDeepReport(finished, NOW + 60_000)).toBe(false);
    expect(isAwaitingDeepReport({ ...finished, status: DeepResearchJobStatus.FAILED }, NOW)).toBe(
      false,
    );
  });
});
