import { Check } from 'lucide-react';
import type { ReactElement } from 'react';

import { VIDEO_IN_CHAT_PUBLIC_PAGE_LAUNCHED } from '@/constants/video-in-chat-marketing.constants';
import type { PlanVideoLineProps } from '@/types/feature-access.types';

/**
 * The video line of a plan card: "Filmed AI video, paid from your monthly credit" on a paid plan, "A free
 * drawn video each month" on Free. It names no number or price outcome an admin setting can change
 * and draws NOTHING until `VIDEO_IN_CHAT_PUBLIC_PAGE_LAUNCHED` is true, so a plan never advertises a
 * feature a user cannot reach.
 */
export function PlanVideoLine({ isFree, t }: PlanVideoLineProps): ReactElement | null {
  if (!VIDEO_IN_CHAT_PUBLIC_PAGE_LAUNCHED) {
    return null;
  }
  return (
    <p className="flex items-start gap-2 text-sm" data-testid="plan-video-line">
      <Check className="text-success mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0">
        {isFree ? t('videoProject.pricing.freeVideo') : t('videoProject.pricing.videoCredit')}
      </span>
    </p>
  );
}
