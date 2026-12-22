import { HighlightYoutubeAvailability, ProductFeature } from '@claw/shared-types';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';

import { HIGHLIGHTS_TIKTOK_PANEL } from '@/constants/highlight-tiktok.constants';
import { HIGHLIGHTS_PANEL_PARAM } from '@/constants/highlight.constants';
import { Permission } from '@/enums/permission.enum';
import { usePermissions } from '@/hooks/auth/use-permissions';
import { useFeatureAccess } from '@/hooks/feature-access/use-feature-access';
import { useScrollIntoViewWhen } from '@/hooks/highlights/use-scroll-into-view-when';
import { useTiktokAccounts } from '@/hooks/highlights/use-tiktok-accounts';
import { useTiktokConnect } from '@/hooks/highlights/use-tiktok-connect';
import { useTranslation } from '@/lib/i18n';
import { highlightTiktokRepository } from '@/repositories/highlights/highlight-tiktok.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseTiktokConnectionResult } from '@/types/highlight-tiktok.types';
import { highlightRequestErrorMessage } from '@/utilities/highlight-format.utility';
import { showToast } from '@/utilities/toast.utility';

/** Controller for the TikTok card: connect, reconnect, disconnect, and `?panel=tiktok`. */
export function useTiktokConnection(): UseTiktokConnectionResult {
  const { t } = useTranslation();
  const client = useQueryClient();
  const { can } = usePermissions();
  const accounts = useTiktokAccounts();
  const access = useFeatureAccess(ProductFeature.HIGHLIGHTS);
  const oauth = useTiktokConnect(t);
  const isTargeted = useSearchParams().get(HIGHLIGHTS_PANEL_PARAM) === HIGHLIGHTS_TIKTOK_PANEL;
  const cardRef = useScrollIntoViewWhen(isTargeted);
  const [disconnectId, setDisconnectId] = useState<string | null>(null);
  const disconnect = useMutation({
    mutationFn: (accountId: string) => highlightTiktokRepository.disconnect(accountId),
    onSuccess: () => {
      showToast.success({
        title: t('common.success'),
        description: t('highlights.tiktok.disconnected'),
      });
      void client.invalidateQueries({ queryKey: queryKeys.highlights.tiktokAccounts() });
      // Disconnecting cancels the waiting posts.
      void client.invalidateQueries({ queryKey: queryKeys.highlights.tiktokPostsRoot() });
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
