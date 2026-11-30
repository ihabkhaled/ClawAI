import { HighlightYoutubeAvailability, ProductFeature } from '@claw/shared-types';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';

import { HIGHLIGHTS_PANEL_PARAM, HIGHLIGHTS_YOUTUBE_PANEL } from '@/constants/highlight.constants';
import { Permission } from '@/enums/permission.enum';
import { usePermissions } from '@/hooks/auth/use-permissions';
import { useFeatureAccess } from '@/hooks/feature-access/use-feature-access';
import { useScrollIntoViewWhen } from '@/hooks/highlights/use-scroll-into-view-when';
import { useYoutubeAccounts } from '@/hooks/highlights/use-youtube-accounts';
import { useYoutubeConnect } from '@/hooks/highlights/use-youtube-connect';
import { useTranslation } from '@/lib/i18n';
import { highlightYoutubeRepository } from '@/repositories/highlights/highlight-youtube.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseYoutubeConnectionResult } from '@/types/highlight.types';
import { highlightRequestErrorMessage } from '@/utilities/highlight-format.utility';
import { showToast } from '@/utilities/toast.utility';

/** Controller for the YouTube card: connect, reconnect, disconnect, and `?panel=youtube`. */
export function useYoutubeConnection(): UseYoutubeConnectionResult {
  const { t, locale } = useTranslation();
  const client = useQueryClient();
  const { can } = usePermissions();
  const accounts = useYoutubeAccounts();
  const access = useFeatureAccess(ProductFeature.HIGHLIGHTS);
  const oauth = useYoutubeConnect(t);
  const isTargeted = useSearchParams().get(HIGHLIGHTS_PANEL_PARAM) === HIGHLIGHTS_YOUTUBE_PANEL;
  const cardRef = useScrollIntoViewWhen(isTargeted);
  const [disconnectId, setDisconnectId] = useState<string | null>(null);
  const disconnect = useMutation({
    mutationFn: (accountId: string) => highlightYoutubeRepository.disconnect(accountId),
    onSuccess: () => {
      showToast.success({
        title: t('common.success'),
        description: t('highlights.youtube.disconnected'),
      });
      void client.invalidateQueries({ queryKey: queryKeys.highlights.youtubeAccounts() });
    },
    onError: (error: Error) =>
      showToast.error({
        title: t('common.error'),
        description: highlightRequestErrorMessage(error, t, 'highlights.errors.unknown'),
      }),
    onSettled: () => setDisconnectId(null),
  });

  return {
    ...accounts,
    ...oauth,
    t,
    locale,
    cardRef,
    isAdmin: can(Permission.ADMIN_HIGHLIGHTS_MANAGE),
    canConnect:
      access.canCreate && accounts.availability === HighlightYoutubeAvailability.AVAILABLE,
    isNewWorkAllowed: access.canCreate,
    disconnectId,
    isDisconnecting: disconnect.isPending,
    askDisconnect: setDisconnectId,
    dismissDisconnect: () => setDisconnectId(null),
    confirmDisconnect: () => (disconnectId === null ? undefined : disconnect.mutate(disconnectId)),
  };
}
