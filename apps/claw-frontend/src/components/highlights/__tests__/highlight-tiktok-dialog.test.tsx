import {
  HighlightTiktokPrivacy,
  HighlightYoutubeAccountStatus,
  HighlightYoutubeAvailability,
} from '@claw/shared-types';
import type { HighlightTiktokCreatorInfoResponse } from '@claw/shared-types';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HighlightTiktokDialog } from '@/components/highlights/highlight-tiktok-dialog';
import { createHighlightWrapper } from '@/hooks/highlights/__tests__/highlight-query-wrapper';
import { highlightTiktokRepository } from '@/repositories/highlights/highlight-tiktok.repository';
import { tiktokCreator } from '@/utilities/__tests__/highlight-tiktok.fixture';
import { englishT, highlightClip, highlightJob } from '@/utilities/__tests__/highlight-ui.fixture';

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: englishT, locale: 'en' }) }));
vi.mock('@/repositories/highlights/highlight.repository', () => ({
  highlightRepository: {
    attestRights: vi.fn(),
    createMediaToken: vi.fn().mockResolvedValue({ url: '/api/v1/highlights/media/token' }),
  },
}));
vi.mock('@/repositories/highlights/highlight-tiktok.repository', () => ({
  highlightTiktokRepository: {
    listAccounts: vi.fn(),
    getCreatorInfo: vi.fn(),
    listPosts: vi.fn(),
    createPosts: vi.fn(),
  },
}));

function mount(creator: HighlightTiktokCreatorInfoResponse = tiktokCreator()): void {
  vi.mocked(highlightTiktokRepository.getCreatorInfo).mockResolvedValue(creator);
  const Wrapper = createHighlightWrapper();
  render(
    <Wrapper>
      <HighlightTiktokDialog
        job={highlightJob({ rightsAttested: true })}
        clips={[highlightClip()]}
        target={{ clipId: 'clip-1' }}
        rightsVersion="highlight-rights-v1"
        onClose={vi.fn()}
      />
    </Wrapper>,
  );
}

const submitButton = (): HTMLElement =>
  screen.getByRole('button', { name: englishT('highlights.tiktok.submit') });
const privacyBox = (): HTMLElement =>
  screen.getByRole('combobox', { name: englishT('highlights.tiktok.privacyLabel') });
const privacyName = (value: string): string => englishT(`highlights.tiktokPrivacy.${value}`);

beforeEach(() => {
  vi.mocked(highlightTiktokRepository.listAccounts).mockResolvedValue({
    availability: HighlightYoutubeAvailability.AVAILABLE,
    items: [
      {
        id: 'acc-1',
        nickname: 'Clip Maker',
        status: HighlightYoutubeAccountStatus.ACTIVE,
        connectedAt: '2026-12-22T00:00:00.000Z',
      },
    ],
  });
  vi.mocked(highlightTiktokRepository.listPosts).mockResolvedValue({ items: [] });
  vi.mocked(highlightTiktokRepository.createPosts).mockResolvedValue({ items: [] });
});

afterEach(() => vi.clearAllMocks());

describe('Post to TikTok dialog', () => {
  it('chooses nothing for the user and sends only after privacy and consent', async () => {
    mount();
    await screen.findByText(englishT('highlights.tiktok.postingAs', { nickname: 'Clip Maker' }));

    expect(privacyBox()).toHaveTextContent(englishT('highlights.tiktok.privacyPlaceholder'));
    for (const name of [/^Comment/u, /^Duet/u, /^Stitch/u]) {
      expect(screen.getByRole('checkbox', { name })).not.toBeChecked();
    }
    expect(screen.getByRole('checkbox', { name: /^Duet/u })).toBeDisabled();
    expect(
      screen.getByRole('switch', { name: englishT('highlights.tiktok.disclosureLabel') }),
    ).not.toBeChecked();
    expect(submitButton()).toBeDisabled();

    await userEvent.click(privacyBox());
    await userEvent.click(
      await screen.findByRole('option', {
        name: privacyName(HighlightTiktokPrivacy.PUBLIC_TO_EVERYONE),
      }),
    );
    expect(submitButton()).toBeDisabled();
    expect(highlightTiktokRepository.createPosts).not.toHaveBeenCalled();

    expect(screen.getByRole('link', { name: 'Music Usage Confirmation' })).toHaveAttribute(
      'href',
      expect.stringContaining('https://www.tiktok.com/legal/'),
    );
    await userEvent.click(screen.getByRole('checkbox', { name: /By posting, you agree/u }));
    await userEvent.click(submitButton());

    await waitFor(() => expect(highlightTiktokRepository.createPosts).toHaveBeenCalledTimes(1));
    expect(vi.mocked(highlightTiktokRepository.createPosts).mock.calls[0]?.[1]).toMatchObject({
      privacyLevel: HighlightTiktokPrivacy.PUBLIC_TO_EVERYONE,
      allowComment: false,
      allowDuet: false,
      allowStitch: false,
      commercialDisclosure: false,
      consentAccepted: true,
      clips: [{ clipId: 'clip-1', title: 'A great moment' }],
    });
  });

  it('says why only private is possible while the app is unaudited', async () => {
    mount(tiktokCreator({ onlyPrivateAllowed: true }));
    expect(
      await screen.findByText(englishT('highlights.tiktok.unauditedNote')),
    ).toBeInTheDocument();
    // It names the audit, says the TikTok account must be private and offers the download.
    expect(englishT('highlights.tiktok.unauditedNote')).toMatch(/audit.*private.*download/isu);
    await userEvent.click(privacyBox());
    expect(
      await screen.findByRole('option', {
        name: privacyName(HighlightTiktokPrivacy.PUBLIC_TO_EVERYONE),
      }),
    ).toHaveAttribute('aria-disabled', 'true');
  });

  it('forbids "Only me" for branded content and asks for the branded consent', async () => {
    mount();
    await userEvent.click(
      await screen.findByRole('switch', {
        name: englishT('highlights.tiktok.disclosureLabel'),
      }),
    );
    expect(screen.getByText(englishT('highlights.tiktok.disclosureRequired'))).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('checkbox', { name: englishT('highlights.tiktok.brandedContent') }),
    );
    expect(screen.getByText(englishT('highlights.tiktok.labelPartnership'))).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Branded Content Policy' })).toBeInTheDocument();
    await userEvent.click(privacyBox());
    expect(
      await screen.findByRole('option', { name: privacyName(HighlightTiktokPrivacy.SELF_ONLY) }),
    ).toHaveAttribute('aria-disabled', 'true');
  });
});
