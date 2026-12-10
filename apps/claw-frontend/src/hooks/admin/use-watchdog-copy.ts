import { useCallback } from 'react';

import { useTranslation } from '@/lib/i18n';
import { showToast } from '@/utilities';
import { copyTextToClipboard } from '@/utilities/clipboard.utility';

/** Copies text and says whether it worked. */
export function useWatchdogCopy(): (text: string) => void {
  const { t } = useTranslation();
  return useCallback(
    (text: string): void => {
      void copyTextToClipboard(text).then((copied) => {
        if (copied) {
          showToast.success({ title: t('adminWatchdog.attack.actions.copied') });
        } else {
          showToast.error({ title: t('adminWatchdog.attack.actions.copyFailed') });
        }
      });
    },
    [t],
  );
}
