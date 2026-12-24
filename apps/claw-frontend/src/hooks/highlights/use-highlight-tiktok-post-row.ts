import type { HighlightTiktokPostView } from '@claw/shared-types';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { HIGHLIGHT_TIKTOK_CANCELLABLE_POST_STATUSES } from '@/constants/highlight-tiktok.constants';
import { useTranslation } from '@/lib/i18n';
import { highlightTiktokRepository } from '@/repositories/highlights/highlight-tiktok.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseHighlightTiktokPostRowResult } from '@/types/highlight-tiktok.types';
import { highlightRequestErrorMessage } from '@/utilities/highlight-format.utility';
import { showToast } from '@/utilities/toast.utility';

/** One TikTok post: it can be cancelled until it is handed to TikTok. */
export function useHighlightTiktokPostRow(
  post: HighlightTiktokPostView,
): UseHighlightTiktokPostRowResult {
  const { t } = useTranslation();
  const client = useQueryClient();
  const cancel = useMutation({
    mutationFn: () => highlightTiktokRepository.cancelPost(post.id),
    onError: (error: Error) =>
      showToast.error({
        title: t('common.error'),
        description: highlightRequestErrorMessage(error, t, 'highlights.tiktok.cancelError'),
      }),
    // Also after a refusal: it moved on, so the row is stale. A cancel moves the other times too.
    onSettled: () =>
      void client.invalidateQueries({ queryKey: queryKeys.highlights.tiktokPostsRoot() }),
  });
  return {
    t,
    isBusy: cancel.isPending,
    canCancel: HIGHLIGHT_TIKTOK_CANCELLABLE_POST_STATUSES.has(post.status),
    cancel: () => cancel.mutate(),
  };
}
