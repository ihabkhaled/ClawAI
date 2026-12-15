import { HighlightErrorCode, HighlightFailureSide, HighlightStage } from '@claw/shared-types';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { AdminHighlightFailureCell } from '@/components/admin/highlights/admin-highlight-failure-cell';
import { englishT } from '@/utilities/__tests__/highlight-ui.fixture';

describe('AdminHighlightFailureCell', () => {
  it('shows the job code and each reason with stage, code, side, provider, model and count', () => {
    const { container } = render(
      <AdminHighlightFailureCell
        t={englishT}
        job={{
          failureCode: HighlightErrorCode.HIGHLIGHT_MODEL_QUORUM,
          failureReasons: [
            {
              stage: HighlightStage.JUDGE,
              code: HighlightErrorCode.HIGHLIGHT_MODEL_REPLY_CUT_OFF,
              side: HighlightFailureSide.SYSTEM,
              provider: 'gemini',
              model: 'models/gemini-2.5-flash',
              count: 4,
            },
          ],
        }}
      />,
    );
    const text = container.textContent ?? '';
    expect(text).toContain('HIGHLIGHT_MODEL_QUORUM');
    expect(text).toContain('JUDGE');
    expect(text).toContain('HIGHLIGHT_MODEL_REPLY_CUT_OFF');
    expect(screen.getByText('System side')).toBeTruthy();
    expect(text).toContain('gemini / models/gemini-2.5-flash');
    expect(text).toContain('×4');
  });

  it('renders nothing for a job that did not fail', () => {
    const { container } = render(
      <AdminHighlightFailureCell t={englishT} job={{ failureCode: null, failureReasons: [] }} />,
    );
    expect(container.firstChild).toBeNull();
  });
});
