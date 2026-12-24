import { useMutation } from '@tanstack/react-query';

import { highlightTiktokRepository } from '@/repositories/highlights/highlight-tiktok.repository';
import type { TranslateFunction } from '@/types';
import { highlightRequestErrorMessage } from '@/utilities/highlight-format.utility';
import { goToExternalUrl } from '@/utilities/highlight-link.utility';
import { isTiktokAuthorizationUrl } from '@/utilities/highlight-tiktok.utility';
import { showToast } from '@/utilities/toast.utility';

/** Asks for the consent URL and follows it only when it is TikTok's own origin. */
export function useTiktokConnect(t: TranslateFunction): {
  isConnecting: boolean;
  connect: () => void;
} {
  const mutation = useMutation({
    mutationFn: async () => {
      const result = await highlightTiktokRepository.startOauth();
      if (!isTiktokAuthorizationUrl(result.authorizationUrl)) {
        throw new Error('Unexpected authorization origin');
      }
      goToExternalUrl(result.authorizationUrl);
    },
    onError: (error: Error) =>
      showToast.error({
        title: t('common.error'),
        description: highlightRequestErrorMessage(error, t, 'highlights.tiktok.connectError'),
      }),
  });
  return { isConnecting: mutation.isPending, connect: () => mutation.mutate() };
}
