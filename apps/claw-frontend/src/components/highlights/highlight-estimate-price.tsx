import { HighlightApprovalField } from '@/components/highlights/highlight-approval-field';
import type { HighlightApprovalFieldProps } from '@/types/highlight-component.types';
import { formatMicroUsd } from '@/utilities/credit.utility';
import { isHighlightFullyCovered } from '@/utilities/highlight-wizard.utility';

/** What the user pays: nothing when ClawAI covers the video, else a range and their approval. */
export function HighlightEstimatePrice({
  estimate,
  start,
  t,
  locale,
}: HighlightApprovalFieldProps): React.ReactElement {
  if (isHighlightFullyCovered(estimate)) {
    return <p className="text-sm font-semibold">{t('highlights.estimate.covered')}</p>;
  }
  return (
    <>
      <p className="text-lg font-semibold" data-testid="highlight-estimate-range">
        {t('highlights.estimate.range', {
          low: formatMicroUsd(estimate.lowMicroUsd, locale),
          high: formatMicroUsd(estimate.highMicroUsd, locale),
        })}
      </p>
      <p className="text-muted-foreground text-xs">
        {t('highlights.estimate.sourceMinutes', { minutes: estimate.sourceMinutes })}
        {' · '}
        {t('highlights.estimate.renditions', { count: estimate.renditionCount })}
      </p>
      {estimate.modelsPaidByClawAi ? (
        <p className="text-sm">{t('highlights.estimate.modelsCovered')}</p>
      ) : null}
      <p className="text-muted-foreground text-xs">{t('highlights.estimate.priceNote')}</p>
      <HighlightApprovalField estimate={estimate} start={start} t={t} locale={locale} />
    </>
  );
}
