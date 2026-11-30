'use client';

import Link from 'next/link';

import { LoadingSpinner } from '@/components/common/loading-spinner';
import { PageHeader } from '@/components/common/page-header';
import { HighlightGateNotice } from '@/components/highlights/highlight-gate-notice';
import { HighlightModelsStep } from '@/components/highlights/highlight-models-step';
import { HighlightNarratedNote } from '@/components/highlights/highlight-narrated-note';
import { HighlightOutputStep } from '@/components/highlights/highlight-output-step';
import { HighlightPublishStep } from '@/components/highlights/highlight-publish-step';
import { HighlightSourceStep } from '@/components/highlights/highlight-source-step';
import { Button } from '@/components/ui/button';
import { HIGHLIGHT_WIZARD_STEPS } from '@/constants/highlight-wizard.constants';
import { ROUTES } from '@/constants/routes.constants';
import { HighlightWizardStep } from '@/enums/highlight.enum';
import { useHighlightNewPage } from '@/hooks/highlights/use-highlight-new-page';
import { cn } from '@/lib/utils';

/** The four-step wizard. The form is shown only when the plan may start a job. */
export default function NewHighlightPage(): React.ReactElement {
  const wizard = useHighlightNewPage();
  const { t, step, stepIndex } = wizard;
  const config = wizard.config.config;
  const current = HIGHLIGHT_WIZARD_STEPS[stepIndex];
  return (
    <div className="flex flex-col gap-6 p-4 md:p-6">
      <PageHeader
        title={t('highlights.wizard.title')}
        description={t('highlights.wizard.description')}
      />
      {wizard.config.isLoading ? <LoadingSpinner label={t('common.loading')} /> : null}
      {wizard.config.isError ? (
        <div role="alert" className="flex flex-col items-start gap-3">
          <p className="text-destructive text-sm">{t('highlights.errors.unknown')}</p>
          <Button variant="outline" size="sm" onClick={wizard.config.retry}>
            {t('common.retry')}
          </Button>
        </div>
      ) : null}
      {config === null ? null : <HighlightGateNotice config={config} t={t} />}
      {/* The last step's price card carries the same note. */}
      {step === HighlightWizardStep.PUBLISH ? null : <HighlightNarratedNote t={t} />}
      {config?.featureAvailable === true && config.planAllowed ? (
        <>
          <ol aria-label={t('highlights.wizard.stepsLabel')} className="flex flex-wrap gap-2">
            {HIGHLIGHT_WIZARD_STEPS.map((item, index) => (
              <li
                key={item.step}
                aria-current={item.step === step ? 'step' : undefined}
                className={cn(
                  'rounded-full border px-3 py-1 text-xs',
                  item.step === step
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border text-muted-foreground',
                )}
              >
                {`${String(index + 1)}. ${t(item.labelKey)}`}
              </li>
            ))}
          </ol>
          <h2 ref={wizard.headingRef} tabIndex={-1} className="text-lg font-semibold">
            {current === undefined ? null : t(current.labelKey)}
          </h2>
          {step === HighlightWizardStep.SOURCE ? <HighlightSourceStep wizard={wizard} /> : null}
          {step === HighlightWizardStep.MODELS ? <HighlightModelsStep wizard={wizard} /> : null}
          {step === HighlightWizardStep.OUTPUT ? <HighlightOutputStep wizard={wizard} /> : null}
          {step === HighlightWizardStep.PUBLISH ? <HighlightPublishStep wizard={wizard} /> : null}
          <div className="border-border flex justify-between gap-3 border-t pt-4">
            {stepIndex === 0 ? (
              <Button asChild variant="outline">
                <Link href={ROUTES.HIGHLIGHTS}>{t('common.cancel')}</Link>
              </Button>
            ) : (
              <Button variant="outline" onClick={wizard.goBack}>
                {t('common.back')}
              </Button>
            )}
            {step === HighlightWizardStep.PUBLISH ? null : (
              <Button onClick={wizard.goNext} disabled={!wizard.canGoNext}>
                {t('common.next')}
              </Button>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
