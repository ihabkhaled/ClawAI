import { HighlightYoutubeAvailability, ProductFeature } from '@claw/shared-types';

import { HighlightWizardStep } from '@/enums/highlight.enum';
import { useFeatureAccess } from '@/hooks/feature-access/use-feature-access';
import { useHighlightConfig } from '@/hooks/highlights/use-highlight-config';
import { useHighlightEstimate } from '@/hooks/highlights/use-highlight-estimate';
import { useHighlightModelStep } from '@/hooks/highlights/use-highlight-model-step';
import { useHighlightRetry } from '@/hooks/highlights/use-highlight-retry';
import { useHighlightSourceStep } from '@/hooks/highlights/use-highlight-source-step';
import { useHighlightStart } from '@/hooks/highlights/use-highlight-start';
import { useHighlightWizardForm } from '@/hooks/highlights/use-highlight-wizard-form';
import { useHighlightWizardSteps } from '@/hooks/highlights/use-highlight-wizard-steps';
import { useYoutubeAccounts } from '@/hooks/highlights/use-youtube-accounts';
import { useTranslation } from '@/lib/i18n';
import type { UseHighlightNewPageResult } from '@/types/highlight.types';
import { withConnectedHighlightAccount } from '@/utilities/highlight-retry.utility';
import {
  buildHighlightEstimateRequest,
  isHighlightOutputValid,
  isHighlightStepComplete,
} from '@/utilities/highlight-wizard.utility';
import { activeHighlightAccounts } from '@/utilities/highlight-youtube.utility';

/** Controller for /highlights/new: source, models, output, then publishing and the price. A retry fills it in. */
export function useHighlightNewPage(): UseHighlightNewPageResult {
  const { t, locale } = useTranslation();
  const config = useHighlightConfig();
  const access = useFeatureAccess(ProductFeature.HIGHLIGHTS);
  const wizardForm = useHighlightWizardForm(config.config, locale);
  const { patch, userId } = wizardForm;
  const steps = useHighlightWizardSteps();
  const limits = config.config?.limits;
  const source = useHighlightSourceStep(wizardForm.form.url, patch, t, {
    fileSourceEnabled: limits?.fileSourceEnabled,
    maxUploadBytes: limits?.maxUploadBytes,
    maxSourceSeconds: limits?.maxSourceSeconds,
    maxSourceHeight: limits?.maxSourceHeight,
    maxSourcePixels: limits?.maxSourcePixels,
  });
  const models = useHighlightModelStep(
    wizardForm.form.models,
    limits?.maxModels ?? 0,
    patch,
    t,
    access.canCreate,
  );
  const isLast = steps.step === HighlightWizardStep.PUBLISH;
  // The channel list is read on step 1 too, for "pick one of my YouTube videos" (ADR-260).
  const youtube = useYoutubeAccounts(
    steps.step === HighlightWizardStep.SOURCE ||
      (isLast && source.probe?.youtubeUpload === HighlightYoutubeAvailability.AVAILABLE),
  );
  // Judged on the price step only, where the channel list is read (a retried job names a channel).
  const form = withConnectedHighlightAccount(
    wizardForm.form,
    isLast && youtube.availability !== null ? activeHighlightAccounts(youtube.accounts) : null,
  );
  const retry = useHighlightRetry({
    enabled: access.canCreate && config.config?.planAllowed === true,
    config: config.config,
    locale,
    form,
    patch,
    source,
    models,
    stepIndex: steps.stepIndex,
    goTo: steps.goTo,
  });
  const canEstimate =
    isLast && limits !== undefined && source.probe !== null && isHighlightOutputValid(form, limits);
  const estimate = useHighlightEstimate(
    canEstimate && source.probe !== null
      ? buildHighlightEstimateRequest(source.probe.probeToken, form)
      : null,
    t,
  );
  const start = useHighlightStart({
    config: config.config,
    probe: source.probe,
    form,
    estimate: estimate.estimate,
    userId,
    onPriceChanged: estimate.refresh,
    onJobCreated: source.upload.markUsed,
    t,
  });
  const canGoNext =
    !isLast &&
    limits !== undefined &&
    isHighlightStepComplete({ step: steps.step, form, limits, hasProbe: source.probe !== null }) &&
    !(
      steps.step === HighlightWizardStep.MODELS &&
      models.selected.some((pick) => pick.isUnavailable)
    );

  return {
    t,
    locale,
    config,
    form,
    patch,
    step: steps.step,
    stepIndex: steps.stepIndex,
    headingRef: steps.headingRef,
    canGoNext,
    goNext: () => (canGoNext ? steps.move(1) : undefined),
    goBack: () => steps.move(-1),
    source,
    models,
    // Only a channel that can take an upload may be chosen.
    youtube: { ...youtube, accounts: activeHighlightAccounts(youtube.accounts) },
    estimate,
    start,
    retry,
    access,
  };
}
