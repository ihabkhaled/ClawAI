import { Coins } from 'lucide-react';
import Link from 'next/link';
import type { ReactElement } from 'react';

import {
  CREDIT_FALLBACK_SETTINGS_HREF,
  CREDIT_FALLBACK_TOP_UP_REASONS,
} from '@/constants/credit-fallback.constants';
import type { CreditFallbackNoticeProps } from '@/types';
import {
  creditFallbackSentenceKey,
  creditFallbackShowsSettingsLink,
} from '@/utilities/credit-fallback-notice.utility';

/**
 * "Your connector credit is used up, so X answered instead. No credit was used."
 * Shown above an answer an included model wrote after a credit model was refused or skipped
 * (AUTO would have spent purchased credit), or above a paid answer that used some credit
 * because no free model could answer. A changed model or spent credit is never silent.
 * Banner only: in Ask mode it links to the setting, there is no popup.
 */
export function CreditFallbackNotice({
  info,
  answeredModel,
  t,
}: CreditFallbackNoticeProps): ReactElement {
  const params = { original: info.originalModel, answered: answeredModel };
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="credit-fallback-notice"
      className="border-warning/40 bg-warning-surface text-warning flex w-full items-start gap-2 rounded-md border px-3 py-2 text-xs"
    >
      <Coins className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <div className="flex min-w-0 flex-col gap-0.5 break-words">
        <span className="font-semibold">{t(creditFallbackSentenceKey(info), params)}</span>
        {CREDIT_FALLBACK_TOP_UP_REASONS.has(info.reason) ? (
          <span className="text-warning/90">{t('creditFallback.topUp', params)}</span>
        ) : null}
        {creditFallbackShowsSettingsLink(info) ? (
          <Link
            href={CREDIT_FALLBACK_SETTINGS_HREF}
            data-testid="credit-fallback-settings-link"
            className="text-warning/90 w-fit underline underline-offset-2"
          >
            {t('creditFallback.changeSetting')}
          </Link>
        ) : null}
      </div>
    </div>
  );
}
