import { useCallback } from 'react';

import { useTranslation } from '@/lib/i18n';
import type { HighlightTiktokScheduleSlot } from '@/types/highlight-tiktok.types';
import { formatHighlightDate } from '@/utilities/highlight-format.utility';

/** The line under a clip the daily limit moves to a later day, or null when it stays. */
export function useHighlightTiktokRollOver(
  slots: readonly HighlightTiktokScheduleSlot[],
): (clipId: string) => string | null {
  const { t, locale } = useTranslation();
  return useCallback(
    (clipId: string): string | null => {
      const rolledAt = slots.find((slot) => slot.clipId === clipId)?.rolledAt ?? null;
      if (rolledAt === null) {
        return null;
      }
      const time = formatHighlightDate(new Date(rolledAt).toISOString(), locale);
      return t('highlights.tiktok.rollsOver', { time });
    },
    [slots, t, locale],
  );
}
