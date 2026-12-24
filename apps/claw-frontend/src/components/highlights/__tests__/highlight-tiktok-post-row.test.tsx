import {
  HighlightErrorCode,
  HighlightRenditionAspect,
  HighlightTiktokPostStatus,
  HighlightTiktokPrivacy,
  type HighlightTiktokPostView,
} from '@claw/shared-types';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { HighlightTiktokPostRow } from '@/components/highlights/highlight-tiktok-post-row';
import { createHighlightWrapper } from '@/hooks/highlights/__tests__/highlight-query-wrapper';
import { englishT } from '@/utilities/__tests__/highlight-ui.fixture';

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: englishT, locale: 'en' }) }));
vi.mock('@/repositories/highlights/highlight-tiktok.repository', () => ({
  highlightTiktokRepository: { cancelPost: vi.fn() },
}));

function failedPost(overrides: Partial<HighlightTiktokPostView> = {}): HighlightTiktokPostView {
  return {
    id: 'post-1',
    jobId: 'job-1',
    clipId: 'clip-1',
    accountId: 'acc-1',
    accountNickname: 'Clip Maker',
    aspect: HighlightRenditionAspect.PORTRAIT,
    status: HighlightTiktokPostStatus.FAILED,
    title: 'A great moment',
    privacyLevel: HighlightTiktokPrivacy.PUBLIC_TO_EVERYONE,
    allowComment: false,
    allowDuet: false,
    allowStitch: false,
    yourBrand: false,
    brandedContent: false,
    publishAt: '2026-12-23T10:20:00.000Z',
    errorCode: HighlightErrorCode.HIGHLIGHT_TIKTOK_POST_FAILED,
    failReason: null,
    postId: null,
    createdAt: '2026-12-23T10:19:00.000Z',
    publishedAt: null,
    ...overrides,
  };
}

function mount(post: HighlightTiktokPostView): void {
  const Wrapper = createHighlightWrapper();
  render(
    <Wrapper>
      <ul>
        <HighlightTiktokPostRow post={post} clipTitle="Clip" locale="en" />
      </ul>
    </Wrapper>,
  );
}

describe('a failed TikTok post', () => {
  it('explains the unaudited refusal in plain words, never as the raw code', () => {
    mount(failedPost({ failReason: 'unaudited_client_can_only_post_to_private_accounts' }));

    expect(
      screen.getByText(englishT('highlights.tiktok.failReasons.unaudited')),
    ).toBeInTheDocument();
    expect(screen.queryByText(/unaudited_client_can_only_post_to_private_accounts/u)).toBeNull();
    expect(screen.queryByText(englishT('highlights.errors.tiktokPostFailed'))).toBeNull();
  });

  it('says the same for a post the server stopped before asking TikTok', () => {
    mount(
      failedPost({
        errorCode: HighlightErrorCode.HIGHLIGHT_TIKTOK_UNAUDITED_PRIVATE_ONLY,
      }),
    );

    const text = englishT('highlights.errors.tiktokPrivateOnly');
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(text).toMatch(/download the clip/iu);
  });

  it('shows a word it has no sentence for as TikTok sent it', () => {
    mount(failedPost({ failReason: 'some_new_tiktok_word' }));

    expect(screen.getByText(/some_new_tiktok_word/u)).toBeInTheDocument();
    expect(screen.getByText(englishT('highlights.errors.tiktokPostFailed'))).toBeInTheDocument();
  });
});
