import { HighlightSourceKind } from '@claw/shared-types';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { HighlightJobRow } from '@/components/highlights/highlight-job-row';
import type { HighlightJobRowProps } from '@/types/highlight-component.types';
import { highlightJob } from '@/utilities/__tests__/highlight-ui.fixture';

vi.mock('@/components/shared/relative-time', () => ({ RelativeTime: () => null }));
vi.mock('@/hooks/highlights/use-highlight-countdown', () => ({
  useHighlightCountdown: () => null,
}));

const job: HighlightJobRowProps['job'] = {
  ...highlightJob(),
  platform: 'YOUTUBE',
  sourceKind: HighlightSourceKind.LINK,
};

describe('highlight platform names', () => {
  it('shows the brand name in the job list, never the platform code', () => {
    render(
      <HighlightJobRow
        job={job}
        t={(key: string) => key}
        locale="en"
        canRetry={false}
        onDelete={() => undefined}
      />,
    );

    expect(screen.getByText('YouTube')).toBeInTheDocument();
    expect(screen.queryByText('YOUTUBE')).toBeNull();
  });
});
