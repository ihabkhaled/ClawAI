import { useQuery } from '@tanstack/react-query';
import { useCallback } from 'react';

import { HIGHLIGHT_TIKTOK_PENDING_POST_STATUSES } from '@/constants/highlight-tiktok.constants';
import { useBoundedPoll } from '@/hooks/highlights/use-bounded-poll';
import { useTranslation } from '@/lib/i18n';
import { highlightTiktokRepository } from '@/repositories/highlights/highlight-tiktok.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseHighlightTiktokPostsResult } from '@/types/highlight-tiktok.types';

/** One job's TikTok posts. There is no live event, so it asks again while one is still on its way. */
export function useHighlightTiktokPosts(jobId: string): UseHighlightTiktokPostsResult {
  const { t, locale } = useTranslation();
  const query = useQuery({
    queryKey: queryKeys.highlights.tiktokPosts(jobId),
    queryFn: () => highlightTiktokRepository.listPosts(jobId),
  });
  const { refetch } = query;
  const posts = query.data?.items ?? [];
  const retry = useCallback((): void => void refetch(), [refetch]);
  useBoundedPoll(
    posts.some((post) => HIGHLIGHT_TIKTOK_PENDING_POST_STATUSES.has(post.status)),
    retry,
  );
  return { t, locale, posts, isError: query.isError, retry };
}
