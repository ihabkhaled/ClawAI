import { HighlightYoutubeAppState } from '@claw/shared-types';
import type { HighlightAdminTiktokAppUpdateRequest } from '@claw/shared-types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { HIGHLIGHT_TIKTOK_CALLBACK_PATH } from '@/constants/highlight-tiktok.constants';
import { highlightAdminRepository } from '@/repositories/highlights/highlight-admin.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { TranslateFunction } from '@/types';
import type { UseAdminHighlightTiktokResult } from '@/types/highlight-admin.types';
import { highlightRequestErrorMessage } from '@/utilities/highlight-format.utility';
import { showToast } from '@/utilities/toast.utility';

/**
 * The TikTok developer app. The secret is write-only: it lives only in this form until saved, and a
 * new client key needs a new secret. The redirect and download addresses are shown read-only.
 */
export function useAdminHighlightTiktok(t: TranslateFunction): UseAdminHighlightTiktokResult {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.highlights.adminTiktokApp(),
    queryFn: () => highlightAdminRepository.getTiktokApp(),
  });
  const view = query.data ?? null;
  const [typedKey, setClientKey] = useState<string | null>(null);
  const [clientSecret, setClientSecret] = useState('');
  const [typedEnabled, setEnabled] = useState<boolean | null>(null);
  const [typedAudited, setAudited] = useState<boolean | null>(null);
  const clientKey = typedKey ?? view?.clientKey ?? '';
  const enabled = typedEnabled ?? view?.enabled ?? false;
  const audited = typedAudited ?? view?.audited ?? false;
  // Shown only, never sent: the server accepts its own address and no other.
  const redirectUri =
    view?.redirectUri ??
    (typeof window === 'undefined'
      ? ''
      : `${window.location.origin}${HIGHLIGHT_TIKTOK_CALLBACK_PATH}`);
  const needsSecret = view?.hasClientSecret !== true || clientKey.trim() !== view.clientKey;
  // Values pasted from the developer portal often carry whitespace, which the server refuses.
  const pastedSecret = clientSecret.trim();
  const canSave = clientKey.trim() !== '' && (!needsSecret || pastedSecret !== '');
  const state = view?.state ?? null;
  const mutation = useMutation({
    // The variables carry the secret: do not keep them once this page is gone.
    gcTime: 0,
    mutationFn: (input: HighlightAdminTiktokAppUpdateRequest) =>
      highlightAdminRepository.saveTiktokApp(input),
    onSuccess: () => {
      showToast.success({ title: t('common.success'), description: t('highlights.admin.saved') });
      setClientSecret('');
      setClientKey(null);
      setEnabled(null);
      setAudited(null);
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
    clientKey,
    clientSecret,
    redirectUri,
    enabled,
    audited,
    needsSecret,
    canSave,
    isSaving: mutation.isPending,
    setClientKey,
    setClientSecret,
    setEnabled,
    setAudited,
    save: () =>
      canSave
        ? mutation.mutate({
            clientKey: clientKey.trim(),
            clientSecret: pastedSecret,
            enabled,
            audited,
          })
        : undefined,
  };
}
