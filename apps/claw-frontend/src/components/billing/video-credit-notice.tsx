import { Info } from 'lucide-react';
import type { ReactElement } from 'react';

import { VIDEO_IN_CHAT_PUBLIC_PAGE_LAUNCHED } from '@/constants/video-in-chat-marketing.constants';
import { cn } from '@/lib/utils';
import type { VideoCreditNoticeProps } from '@/types/feature-access.types';

/**
 * Two standing notes about what media costs, shown under the credit explanation on the pricing page and
 * the billing page: the service fee is already in the price (no percentage, rule 37), and the AI
 * provider's own search and code tools are charged per use and never used inside Research. Draws
 * nothing until `VIDEO_IN_CHAT_PUBLIC_PAGE_LAUNCHED` is true.
 */
export function VideoCreditNotice({ t, className }: VideoCreditNoticeProps): ReactElement | null {
  if (!VIDEO_IN_CHAT_PUBLIC_PAGE_LAUNCHED) {
    return null;
  }
  return (
    <div
      role="note"
      data-testid="video-credit-notice"
      className={cn(
        'text-muted-foreground border-border bg-muted/30 flex items-start gap-2 rounded-md border px-3 py-2 text-xs leading-relaxed',
        className,
      )}
    >
      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <div className="flex min-w-0 flex-col gap-1">
        <p>{t('videoProject.pricing.serviceFee')}</p>
        <p>{t('videoProject.pricing.vendorSearchNote')}</p>
      </div>
    </div>
  );
}
