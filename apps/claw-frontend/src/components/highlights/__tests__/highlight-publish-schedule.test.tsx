import {
  HighlightVisibility,
  HighlightYoutubeAccountStatus,
  HighlightYoutubeAvailability,
} from '@claw/shared-types';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HighlightPublishDialog } from '@/components/highlights/highlight-publish-dialog';
import { createHighlightWrapper } from '@/hooks/highlights/__tests__/highlight-query-wrapper';
import { highlightYoutubeRepository } from '@/repositories/highlights/highlight-youtube.repository';
import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import { englishT, highlightClip, highlightJob } from '@/utilities/__tests__/highlight-ui.fixture';

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: englishT, locale: 'en' }) }));
vi.mock('@/repositories/highlights/highlight.repository', () => ({
  highlightRepository: { attestRights: vi.fn(), publishJob: vi.fn(), publishClip: vi.fn() },
}));
vi.mock('@/repositories/highlights/highlight-youtube.repository', () => ({
  highlightYoutubeRepository: { listAccounts: vi.fn() },
}));

beforeEach(() => {
  vi.mocked(highlightYoutubeRepository.listAccounts).mockResolvedValue({
    availability: HighlightYoutubeAvailability.AVAILABLE,
    items: [
      {
        id: 'acc-1',
        channelId: 'c',
        channelTitle: 'My channel',
        status: HighlightYoutubeAccountStatus.ACTIVE,
        connectedAt: '2026-11-29T00:00:00.000Z',
      },
    ],
  });
});

afterEach(() => vi.clearAllMocks());

async function choose(label: string, option: string): Promise<void> {
  await userEvent.click(screen.getByRole('combobox', { name: label }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
}

async function answerEverything(): Promise<void> {
  await screen.findByRole('button', { name: englishT('highlights.publication.submit') });
  await userEvent.click(screen.getByRole('checkbox', { name: /I confirm that I own/u }));
  for (const key of ['madeForKidsLabel', 'paidPromotionLabel', 'syntheticMediaLabel']) {
    await choose(englishT(`highlights.publish.${key}`), englishT('common.no'));
  }
}

// Not a speed limit: many simulated clicks and typing are slow on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

describe('scheduling uploads in the dialog', () => {
  it('previews every clip, locks the visibility to Public and sends the times', async () => {
    const Wrapper = createHighlightWrapper();
    render(
      <Wrapper>
        <HighlightPublishDialog
          job={highlightJob()}
          clips={[
            highlightClip({ id: 'clip-2', rank: 2, title: 'Second moment' }),
            highlightClip({ id: 'clip-1', rank: 1, title: 'First moment' }),
          ]}
          target={{ clipId: null }}
          rightsVersion="highlight-rights-v1"
          onClose={vi.fn()}
        />
      </Wrapper>,
    );
    await answerEverything();
    await choose(englishT('highlights.schedule.whenLabel'), englishT('highlights.schedule.later'));

    expect(
      screen.getByRole('combobox', { name: englishT('highlights.publish.visibilityLabel') }),
    ).toBeDisabled();
    expect(screen.getByText(englishT('highlights.schedule.publicNote'))).toBeInTheDocument();
    expect(screen.getByLabelText('Publish time of First moment')).toBeInTheDocument();
    expect(screen.getByLabelText('Publish time of Second moment')).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole('button', { name: englishT('highlights.schedule.submit') }),
    );

    await waitFor(() => expect(highlightRepository.publishJob).toHaveBeenCalled());
    const request = vi.mocked(highlightRepository.publishJob).mock.calls[0]?.[1];
    expect(request?.visibility).toBe(HighlightVisibility.PUBLIC);
    expect(request?.schedule?.gapMinutes).toBe(30);
    expect(request?.schedule?.times?.map((time) => time.clipId)).toEqual(['clip-1', 'clip-2']);
  });
});
