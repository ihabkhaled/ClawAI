import { HIGHLIGHT_YOUTUBE_CONSENT_VERSION } from '@claw/shared-types';
import { useMutation } from '@tanstack/react-query';

import { highlightYoutubeRepository } from '@/repositories/highlights/highlight-youtube.repository';
import type { TranslateFunction } from '@/types';
import { highlightRequestErrorMessage } from '@/utilities/highlight-format.utility';
import { goToExternalUrl, isGoogleAuthorizationUrl } from '@/utilities/highlight-link.utility';
import { showToast } from '@/utilities/toast.utility';

/** Asks for the consent URL and follows it only when it is Google's own sign-in origin. */
export function useYoutubeConnect(t: TranslateFunction): {
  isConnecting: boolean;
  connect: () => void;
} {
  const mutation = useMutation({
    mutationFn: async () => {
      const result = await highlightYoutubeRepository.startOauth({
        consentVersion: HIGHLIGHT_YOUTUBE_CONSENT_VERSION,
      });
      if (!isGoogleAuthorizationUrl(result.authorizationUrl)) {
        throw new Error('Unexpected authorization origin');
      }
      goToExternalUrl(result.authorizationUrl);
    },
    onError: (error: Error) =>
      showToast.error({
        title: t('common.error'),
        description: highlightRequestErrorMessage(error, t, 'highlights.youtube.connectError'),
      }),
  });
  return { isConnecting: mutation.isPending, connect: () => mutation.mutate() };
}
