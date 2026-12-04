'use client';

import Link from 'next/link';

import { LoadingSpinner } from '@/components/common/loading-spinner';
import { PageHeader } from '@/components/common/page-header';
import { FeatureUnavailable } from '@/components/feature-access/feature-unavailable';
import { HighlightAccessNotice } from '@/components/highlights/highlight-access-notice';
import { HighlightModelsStep } from '@/components/highlights/highlight-models-step';
import { HighlightNarratedNote } from '@/components/highlights/highlight-narrated-note';
import { HighlightOutputStep } from '@/components/highlights/highlight-output-step';
import { HighlightPublishStep } from '@/components/highlights/highlight-publish-step';
import { HighlightRetryNotice } from '@/components/highlights/highlight-retry-notice';
import { HighlightSourceStep } from '@/components/highlights/highlight-source-step';
import { Button } from '@/components/ui/button';
import { HIGHLIGHT_WIZARD_STEPS } from '@/constants/highlight-wizard.constants';
import { ROUTES } from '@/constants/routes.constants';
import { HighlightWizardStep } from '@/enums/highlight.enum';
import { useHighlightNewPage } from '@/hooks/highlights/use-highlight-new-page';
import { cn } from '@/lib/utils';

/** The four-step wizard. The form is shown only when a new job may be started. */
export default function NewHighlightPage(): React.ReactElement {
  const wizard = useHighlightNewPage();
  const { t, step, stepIndex, access } = wizard;
  const config = wizard.config.config;
  const current = HIGHLIGHT_WIZARD_STEPS[stepIndex];
  // Hidden: this page only starts new work, so there is nothing here to manage.
  if (access.isHidden) {
    return <FeatureUnavailable access={access} t={t} />;
  }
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
      <HighlightAccessNotice access={access} config={config} hasContent t={t} />
      {/* The last step's price card carries the same note. */}
      {step === HighlightWizardStep.PUBLISH ? null : <HighlightNarratedNote t={t} />}
      {access.canCreate && config?.featureAvailable === true && config.planAllowed ? (
        <>
          <HighlightRetryNotice retry={wizard.retry} t={t} />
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
