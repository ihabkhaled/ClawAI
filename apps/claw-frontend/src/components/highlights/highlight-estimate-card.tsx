import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { HighlightWizardStepProps } from '@/types/highlight-component.types';
import { formatMicroUsd } from '@/utilities/credit.utility';
import { highlightErrorMessageKey, highlightModelName } from '@/utilities/highlight-format.utility';
import { highlightEstimateProblems } from '@/utilities/highlight-wizard.utility';

/** The price range, the maximum the user approves, any refused pick, and the start button. */
export function HighlightEstimateCard({ wizard }: HighlightWizardStepProps): React.ReactElement {
  const { t, locale, estimate: quote, start } = wizard;
  const { estimate } = quote;
  const limits = wizard.config.config?.limits;
  const problems =
    estimate === null || limits === undefined ? null : highlightEstimateProblems(estimate, limits);
  return (
    <section
      aria-labelledby="highlight-estimate-title"
      className="border-border bg-card flex flex-col gap-3 rounded-lg border p-4"
    >
      <h3 id="highlight-estimate-title" className="text-sm font-semibold">
        {t('highlights.estimate.title')}
      </h3>
      {quote.isLoading ? (
        <p role="status" className="text-muted-foreground text-sm">
          {t('highlights.estimate.loading')}
        </p>
      ) : null}
      {quote.error === null ? null : (
        <div role="alert" className="flex flex-wrap items-center gap-3">
          <p className="text-destructive text-sm">{quote.error}</p>
          <Button variant="outline" size="sm" onClick={quote.refresh}>
            {t('common.retry')}
          </Button>
        </div>
      )}
      {estimate === null ? null : (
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
          <p className="text-muted-foreground text-xs">{t('highlights.estimate.priceNote')}</p>
          <div className="space-y-1">
            <label htmlFor="highlight-approved" className="text-sm font-medium">
              {t('highlights.estimate.approveLabel')}
            </label>
            <Input
              id="highlight-approved"
              name="highlight-approved"
              inputMode="decimal"
              dir="ltr"
              value={start.approvedText}
              error={start.approvedMaxMicroUsd === null}
              aria-describedby="highlight-approved-hint"
              onChange={(event) => start.setApprovedText(event.target.value)}
            />
            <p
              id="highlight-approved-hint"
              className={
                start.approvedMaxMicroUsd === null
                  ? 'text-destructive text-xs'
                  : 'text-muted-foreground text-xs'
              }
            >
              {t(
                start.approvedMaxMicroUsd === null
                  ? 'highlights.estimate.approveInvalid'
                  : 'highlights.estimate.approveHint',
                {
                  low: formatMicroUsd(estimate.highMicroUsd, locale),
                  max: formatMicroUsd(estimate.maxApprovedMaxMicroUsd, locale),
                },
              )}
            </p>
          </div>
        </>
      )}
      {problems === null || problems.refused.length === 0 ? null : (
        <ul role="alert" className="text-destructive space-y-1 text-sm">
          {problems.refused.map((model) => (
            <li key={`${model.provider}:${model.model}`}>
              {t('highlights.estimate.modelRefused', {
                model: highlightModelName(model.model),
                reason: t(highlightErrorMessageKey(model.refusal)),
              })}
            </li>
          ))}
        </ul>
      )}
      {problems?.needsVision === true && limits !== undefined ? (
        <p role="alert" className="text-destructive text-sm">
          {t('highlights.estimate.visionNeeded', { vision: limits.minVisionModels })}
        </p>
      ) : null}
      {start.error === null ? null : (
        <p role="alert" className="text-destructive text-sm">
          {start.error}
        </p>
      )}
      <Button
        className="touch:min-h-11 self-start"
        onClick={start.start}
        disabled={!start.canStart || start.isStarting}
        isLoading={start.isStarting}
      >
        {t('highlights.estimate.start')}
      </Button>
    </section>
  );
}
