import { Info } from 'lucide-react';
import type { ReactElement } from 'react';

import { cn } from '@/lib/utils';
import type { VideoCreditNoticeProps } from '@/types/feature-access.types';

/**
 * The standing notes about what media costs, shown under the credit explanation on the pricing page and
 * the billing page: media is paid from credit by use, the service fee is already in the price (no
 * percentage, rule 37), and the AI provider's own search and code tools are charged per use.
 */
export function VideoCreditNotice({ t, className }: VideoCreditNoticeProps): ReactElement {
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
        <p>{t('videoProject.pricing.mediaNote')}</p>
        <p>{t('videoProject.pricing.serviceFee')}</p>
        <p>{t('videoProject.pricing.vendorSearchNote')}</p>
      </div>
    </div>
  );
}
