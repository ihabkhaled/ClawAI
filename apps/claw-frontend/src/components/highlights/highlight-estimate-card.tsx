import { HighlightDailyTokensNote } from '@/components/highlights/highlight-daily-tokens-note';
import { HighlightEstimatePrice } from '@/components/highlights/highlight-estimate-price';
import { HighlightFramesNotice } from '@/components/highlights/highlight-frames-notice';
import { HighlightNarratedNote } from '@/components/highlights/highlight-narrated-note';
import { HighlightRetentionNotice } from '@/components/highlights/highlight-retention-notice';
import { Button } from '@/components/ui/button';
import type { HighlightWizardStepProps } from '@/types/highlight-component.types';
import { highlightErrorMessageKey, highlightModelName } from '@/utilities/highlight-format.utility';
import {
  highlightEstimateProblems,
  isHighlightFrameCheckMissing,
} from '@/utilities/highlight-wizard.utility';

/** The price range, the maximum the user approves, any refused pick, and the start button. */
export function HighlightEstimateCard({ wizard }: HighlightWizardStepProps): React.ReactElement {
  const { t, locale, estimate: quote, start } = wizard;
  const { estimate } = quote;
  const limits = wizard.config.config?.limits;
  const problems =
    estimate === null || limits === undefined ? null : highlightEstimateProblems(estimate, limits);
  const showsFramesNotice =
    estimate !== null &&
    problems?.needsVision === false &&
    isHighlightFrameCheckMissing(estimate.models.filter((model) => model.supportsVision).length);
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
        <HighlightEstimatePrice estimate={estimate} start={start} t={t} locale={locale} />
      )}
      {estimate === null ? null : (
        <HighlightDailyTokensNote estimate={estimate} t={t} locale={locale} />
      )}
      <HighlightNarratedNote t={t} />
      {showsFramesNotice ? (
        <HighlightFramesNotice
          message={t('highlights.wizard.framesNotice')}
          uploadNote={
            wizard.form.publish.autoUpload ? t('highlights.wizard.framesNoticeUpload') : null
          }
        />
      ) : null}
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
      {/* Said before the button that spends: the results do not last (ADR-249). */}
      {estimate === null ? null : (
        <HighlightRetentionNotice hours={estimate.resultRetentionHours} t={t} locale={locale} />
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
