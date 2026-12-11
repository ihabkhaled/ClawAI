import {
  HighlightErrorCode,
  HighlightMediaDisposition,
  HighlightMediaKind,
} from '@claw/shared-types';
import type { HighlightClipView, HighlightRenditionAspect } from '@claw/shared-types';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { HIGHLIGHT_POSTER_ROOT_MARGIN } from '@/constants/highlight.constants';
import { useInView } from '@/hooks/common/use-in-view';
import { useHighlightClipEdit } from '@/hooks/highlights/use-highlight-clip-edit';
import { useHighlightClipMedia } from '@/hooks/highlights/use-highlight-clip-media';
import { useHighlightClipRecut } from '@/hooks/highlights/use-highlight-clip-recut';
import { useTranslation } from '@/lib/i18n';
import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseHighlightClipCardResult } from '@/types/highlight.types';
import { readyHighlightRenditions } from '@/utilities/highlight-clip.utility';
import {
  highlightErrorCodeOf,
  highlightRequestErrorMessage,
} from '@/utilities/highlight-format.utility';
import {
  resolveHighlightMediaUrl,
  startHighlightDownload,
} from '@/utilities/highlight-link.utility';
import { showToast } from '@/utilities/toast.utility';

/** One clip card: its poster (asked for once visible), downloads, copy editing and deletion. */
export function useHighlightClipCard(clip: HighlightClipView): UseHighlightClipCardResult {
  const { t, locale } = useTranslation();
  const client = useQueryClient();
  const { inViewRef, isInView } = useInView(HIGHLIGHT_POSTER_ROOT_MARGIN);
  const withPoster = readyHighlightRenditions(clip).find((item) => item.hasThumbnail);
  const poster = useHighlightClipMedia(
    clip.id,
    HighlightMediaKind.THUMBNAIL,
    withPoster?.aspect ?? null,
    isInView,
    withPoster?.id ?? '',
  );
  const edit = useHighlightClipEdit(clip, t);
  const recut = useHighlightClipRecut(clip, t);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const fail = (fallback: string) => (error: Error) => {
    // The server's clock decides: after its "expired" the page reads the job and clips again.
    if (highlightErrorCodeOf(error) === HighlightErrorCode.HIGHLIGHT_RESULTS_EXPIRED) {
      void client.invalidateQueries({ queryKey: queryKeys.highlights.job(clip.jobId) });
      void client.invalidateQueries({ queryKey: queryKeys.highlights.clips(clip.jobId) });
    }
    showToast.error({
      title: t('common.error'),
      description: highlightRequestErrorMessage(error, t, fallback),
    });
  };
  const download = useMutation({
    mutationFn: async (aspect: HighlightRenditionAspect) => {
      const token = await highlightRepository.createMediaToken(clip.id, {
        kind: HighlightMediaKind.VIDEO,
        aspect,
        disposition: HighlightMediaDisposition.ATTACHMENT,
      });
      const url = resolveHighlightMediaUrl(token.url);
      if (url === null) {
        throw new Error('Unexpected media address');
      }
      startHighlightDownload(url);
    },
    onError: fail('highlights.clips.downloadError'),
  });
  const remove = useMutation({
    mutationFn: () => highlightRepository.deleteClip(clip.id),
    onSuccess: () =>
      void client.invalidateQueries({ queryKey: queryKeys.highlights.clips(clip.jobId) }),
    onError: fail('highlights.clips.deleteError'),
    onSettled: () => setConfirmingDelete(false),
  });

  return {
    t,
    locale,
    posterRef: inViewRef,
    posterUrl: poster.url,
    downloadingAspect: download.isPending ? (download.variables ?? null) : null,
    download: (aspect) => download.mutate(aspect),
    edit,
    recut,
    confirmingDelete,
    isDeleting: remove.isPending,
    askDelete: () => setConfirmingDelete(true),
    dismissDelete: () => setConfirmingDelete(false),
    confirmDelete: () => remove.mutate(),
  };
}
