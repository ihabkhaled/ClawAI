import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { DeepResearchReportExpiry } from '@/components/research/deep/deep-research-report-expiry';

const t = (key: string, params?: Record<string, string | number>): string =>
  params === undefined ? key : `${key}:${Object.values(params).join(',')}`;

describe('how long a Deep research report is kept, as its owner sees it', () => {
  it('names the day the report is deleted', () => {
    render(
      <DeepResearchReportExpiry
        t={t}
        locale="en"
        reportExpiresAt="2027-03-05T12:00:00.000Z"
        reportNeverExpires={undefined}
      />,
    );
    expect(screen.getByTestId('deep-report-expiry').textContent).toContain(
      'deepResearchJobs.detail.keptUntil:',
    );
    expect(screen.getByTestId('deep-report-expiry').textContent).toContain('2027');
  });

  it('says there is no automatic expiry', () => {
    render(
      <DeepResearchReportExpiry t={t} locale="en" reportExpiresAt={undefined} reportNeverExpires />,
    );
    expect(screen.getByTestId('deep-report-expiry').textContent).toBe(
      'deepResearchJobs.detail.noExpiry',
    );
  });

  it('says nothing while the job runs or before the date is set', () => {
    const { container } = render(
      <DeepResearchReportExpiry
        t={vi.fn()}
        locale="en"
        reportExpiresAt={undefined}
        reportNeverExpires={undefined}
      />,
    );
    expect(container.innerHTML).toBe('');
  });
});
