import { HighlightPauseReason } from '@claw/shared-types';
import Link from 'next/link';

import { PlanLimitCreditLink } from '@/components/billing/plan-limit-credit-link';
import { PlanLimitMessage } from '@/components/billing/plan-limit-message';
import { FeatureGateNotice } from '@/components/feature-access/feature-gate-notice';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ROUTES } from '@/constants/routes.constants';
import { PlanLimitMessageKey } from '@/enums/plan-limit-message-key.enum';
import type { HighlightProgressProps } from '@/types/highlight-component.types';
import { formatMicroUsd } from '@/utilities/credit.utility';
import { highlightPauseMessageKey } from '@/utilities/highlight-job.utility';

/** A paused job: why, and resuming with a maximum the user approves. */
export function HighlightPausedPanel({ page, job }: HighlightProgressProps): React.ReactElement {
  const { t, locale, actions, config, access, isUsageLimitReached } = page;
  const max = config.config?.maxApprovedMaxMicroUsd ?? 0;
  const isTokenPause = job.pauseReason === HighlightPauseReason.TOKENS;
  return (
    <div
      role="status"
      className="border-warning/40 bg-warning/10 flex flex-col gap-3 rounded-lg border p-3"
    >
      <p className="text-sm font-semibold">{t('highlights.job.pausedTitle')}</p>
      <p className="text-sm">
        {isUsageLimitReached ? (
          <PlanLimitMessage messageKey={PlanLimitMessageKey.Card} t={t} locale={locale} />
        ) : (
          t(highlightPauseMessageKey(job.pauseReason))
        )}
      </p>
      {job.pauseReason === HighlightPauseReason.CREDITS && !isUsageLimitReached ? (
        <Link className="text-sm underline" href={ROUTES.BILLING}>
          {t('highlights.job.addCredit')}
        </Link>
      ) : null}
      {isUsageLimitReached ? <PlanLimitCreditLink t={t} /> : null}
      {isTokenPause || isUsageLimitReached ? (
        <Link className="text-sm underline" href={ROUTES.PLAN}>
          {t('highlights.job.seePlans')}
        </Link>
      ) : null}
      {access.canCreate && isTokenPause && !isUsageLimitReached ? (
        // The approval stays as it was: only the allowance is missing, so there is no amount to ask.
        <Button
          className="self-start"
          onClick={actions.resume}
          disabled={!actions.canResume || actions.isResuming}
          isLoading={actions.isResuming}
        >
          {t('highlights.job.resume')}
        </Button>
      ) : null}
      {access.canCreate && !isTokenPause && !isUsageLimitReached ? (
        <>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <div className="space-y-1">
              <label htmlFor="highlight-resume-cap" className="text-sm font-medium">
                {t('highlights.job.resumeAmountLabel')}
              </label>
              <Input
                id="highlight-resume-cap"
                name="highlight-resume-cap"
                inputMode="decimal"
                dir="ltr"
                value={actions.resumeText}
                error={!actions.canResume}
                aria-describedby="highlight-resume-hint"
                onChange={(event) => actions.setResumeText(event.target.value)}
              />
            </div>
            <Button
              onClick={actions.resume}
              disabled={!actions.canResume || actions.isResuming}
              isLoading={actions.isResuming}
            >
              {t('highlights.job.resume')}
            </Button>
          </div>
          <p id="highlight-resume-hint" className="text-muted-foreground text-xs">
            {t('highlights.estimate.approveHint', {
              low: formatMicroUsd(job.chargedMicroUsd, locale),
              max: formatMicroUsd(max, locale),
            })}
          </p>
        </>
      ) : null}
      {access.canCreate ? null : <FeatureGateNotice access={access} hasContent t={t} />}
    </div>
  );
}
