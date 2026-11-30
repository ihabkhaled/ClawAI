import { HighlightPauseReason } from '@claw/shared-types';
import Link from 'next/link';

import { FeatureGateNotice } from '@/components/feature-access/feature-gate-notice';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ROUTES } from '@/constants/routes.constants';
import type { HighlightProgressProps } from '@/types/highlight-component.types';
import { formatMicroUsd } from '@/utilities/credit.utility';

/** A paused job: why, and resuming with a maximum the user approves. */
export function HighlightPausedPanel({ page, job }: HighlightProgressProps): React.ReactElement {
  const { t, locale, actions, config, access } = page;
  const max = config.config?.maxApprovedMaxMicroUsd ?? 0;
  return (
    <div
      role="status"
      className="border-warning/40 bg-warning/10 flex flex-col gap-3 rounded-lg border p-3"
    >
      <p className="text-sm font-semibold">{t('highlights.job.pausedTitle')}</p>
      <p className="text-sm">
        {t(
          job.pauseReason === HighlightPauseReason.APPROVED_CAP
            ? 'highlights.job.pausedCap'
            : 'highlights.job.pausedCredits',
        )}
      </p>
      {job.pauseReason === HighlightPauseReason.CREDITS ? (
        <Link className="text-sm underline" href={ROUTES.BILLING}>
          {t('highlights.job.addCredit')}
        </Link>
      ) : null}
      {access.canCreate ? (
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
      ) : (
        <FeatureGateNotice access={access} hasContent t={t} />
      )}
    </div>
  );
}
