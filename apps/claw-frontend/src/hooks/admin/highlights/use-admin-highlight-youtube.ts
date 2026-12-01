import {
  type HighlightAdminYoutubeAppUpdateRequest,
  HighlightYoutubeAppState,
} from '@claw/shared-types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { HIGHLIGHT_YOUTUBE_CALLBACK_PATH } from '@/constants/highlight.constants';
import { highlightAdminRepository } from '@/repositories/highlights/highlight-admin.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { TranslateFunction } from '@/types';
import type { UseAdminHighlightYoutubeResult } from '@/types/highlight-admin.types';
import { highlightRequestErrorMessage } from '@/utilities/highlight-format.utility';
import { highlightYoutubeAppState } from '@/utilities/highlight-youtube-app.utility';
import { showToast } from '@/utilities/toast.utility';

/**
 * The Google OAuth app. The secret is write-only: it lives only in this form until saved, and a new
 * client ID needs a new secret. The redirect address is shown read-only.
 */
export function useAdminHighlightYoutube(t: TranslateFunction): UseAdminHighlightYoutubeResult {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.highlights.adminYoutubeApp(),
    queryFn: () => highlightAdminRepository.getYoutubeApp(),
  });
  const view = query.data ?? null;
  const [typedId, setClientId] = useState<string | null>(null);
  const [clientSecret, setClientSecret] = useState('');
  const [typedEnabled, setEnabled] = useState<boolean | null>(null);
  const clientId = typedId ?? view?.clientId ?? '';
  const enabled = typedEnabled ?? view?.enabled ?? false;
  // Shown only, never sent: the server accepts its own address and no other.
  const redirectUri =
    view?.redirectUri ??
    (typeof window === 'undefined'
      ? ''
      : `${window.location.origin}${HIGHLIGHT_YOUTUBE_CALLBACK_PATH}`);
  const needsSecret = view?.hasClientSecret !== true || clientId.trim() !== view.clientId;
  // Values pasted from the Google console often carry whitespace, which the server refuses.
  const pastedSecret = clientSecret.trim();
  const canSave = clientId.trim() !== '' && (!needsSecret || pastedSecret !== '');
  const state = view === null ? null : highlightYoutubeAppState(view);
  const mutation = useMutation({
    // The variables carry the secret: do not keep them once this page is gone.
    gcTime: 0,
    mutationFn: (input: HighlightAdminYoutubeAppUpdateRequest) =>
      highlightAdminRepository.saveYoutubeApp(input),
    onSuccess: () => {
      showToast.success({ title: t('common.success'), description: t('highlights.admin.saved') });
      setClientSecret('');
      setClientId(null);
      setEnabled(null);
      void client.invalidateQueries({ queryKey: queryKeys.highlights.all });
    },
    onError: (error: Error) =>
      showToast.error({
        title: t('common.error'),
        description: highlightRequestErrorMessage(error, t, 'highlights.admin.saveError'),
      }),
  });

  return {
    view,
    state,
    isConfigured: state !== null && state !== HighlightYoutubeAppState.NOT_CONFIGURED,
    missing: view?.missing ?? [],
    isLoading: query.isLoading,
    isError: query.isError,
    clientId,
    clientSecret,
    redirectUri,
    enabled,
    needsSecret,
    canSave,
    isSaving: mutation.isPending,
    setClientId,
    setClientSecret,
    setEnabled,
    save: () =>
      canSave
        ? mutation.mutate({ clientId: clientId.trim(), clientSecret: pastedSecret, enabled })
        : undefined,
  };
}
