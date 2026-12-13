import { HighlightJobStatus } from '@claw/shared-types';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { HighlightJobRow } from '@/components/highlights/highlight-job-row';
import { HighlightRetryButton } from '@/components/highlights/highlight-retry-button';
import { createHighlightWrapper } from '@/hooks/highlights/__tests__/highlight-query-wrapper';
import { englishT, highlightJob } from '@/utilities/__tests__/highlight-ui.fixture';

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: englishT, locale: 'en' }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

function row(status: HighlightJobStatus, retryable: boolean, canRetry: boolean): void {
  render(
    <ul>
      <HighlightJobRow
        job={highlightJob({ status, retryable, title: 'Old video' })}
        t={englishT}
        locale="en"
        canRetry={canRetry}
        onDelete={vi.fn()}
      />
    </ul>,
    { wrapper: createHighlightWrapper() },
  );
}

const label = `${englishT('highlights.retry.button')}: Old video`;
const link = (): HTMLElement | null => screen.queryByRole('link', { name: label });
const button = (): HTMLElement | null => screen.queryByRole('button', { name: label });

describe('Retry on an unsuccessful job', () => {
  it('continues a FAILED job in place with a button, not a link', () => {
    row(HighlightJobStatus.FAILED, true, true);
    expect(button()).toBeInTheDocument();
    expect(link()).not.toBeInTheDocument();
  });

  it('opens the wizard for a cancelled job from its list row', () => {
    row(HighlightJobStatus.CANCELLED, true, true);
    expect(link()).toHaveAttribute('href', '/highlights/new?retry=job-1');
    expect(button()).not.toBeInTheDocument();
  });

  it('is not offered when the server says the job cannot be retried', () => {
    row(HighlightJobStatus.FAILED, false, true);
    expect(link()).not.toBeInTheDocument();
    expect(button()).not.toBeInTheDocument();
  });

  it('is not offered to a user who may not start new work', () => {
    row(HighlightJobStatus.FAILED, true, false);
    expect(link()).not.toBeInTheDocument();
    expect(button()).not.toBeInTheDocument();
  });

  it('escapes the job id in the address', () => {
    render(<HighlightRetryButton jobId="a/b&c" title="x" t={englishT} />);
    expect(screen.getByRole('link')).toHaveAttribute('href', '/highlights/new?retry=a%2Fb%26c');
  });
});
