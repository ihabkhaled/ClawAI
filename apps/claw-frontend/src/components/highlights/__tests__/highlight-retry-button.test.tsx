import { HighlightJobStatus } from '@claw/shared-types';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { HighlightJobRow } from '@/components/highlights/highlight-job-row';
import { HighlightRetryButton } from '@/components/highlights/highlight-retry-button';
import { englishT, highlightJob } from '@/utilities/__tests__/highlight-ui.fixture';

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: englishT, locale: 'en' }) }));

function row(retryable: boolean, canRetry: boolean): void {
  render(
    <ul>
      <HighlightJobRow
        job={highlightJob({ status: HighlightJobStatus.FAILED, retryable, title: 'Old video' })}
        t={englishT}
        locale="en"
        canRetry={canRetry}
        onDelete={vi.fn()}
      />
    </ul>,
  );
}

const link = (): HTMLElement | null =>
  screen.queryByRole('link', { name: `${englishT('highlights.retry.button')}: Old video` });

describe('Retry on an unsuccessful job', () => {
  it('opens the wizard for that job from its list row', () => {
    row(true, true);
    expect(link()).toHaveAttribute('href', '/highlights/new?retry=job-1');
  });

  it('is not offered when the server says the job cannot be retried', () => {
    row(false, true);
    expect(link()).not.toBeInTheDocument();
  });

  it('is not offered to a user who may not start new work', () => {
    row(true, false);
    expect(link()).not.toBeInTheDocument();
  });

  it('escapes the job id in the address', () => {
    render(<HighlightRetryButton jobId="a/b&c" title="x" t={englishT} />);
    expect(screen.getByRole('link')).toHaveAttribute('href', '/highlights/new?retry=a%2Fb%26c');
  });
});
