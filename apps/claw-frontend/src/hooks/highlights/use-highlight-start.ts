import { HighlightYoutubeAvailability } from '@claw/shared-types';
import { useState } from 'react';

import { useHighlightCreateJob } from '@/hooks/highlights/use-highlight-create-job';
import type { HighlightStartInput, UseHighlightStartResult } from '@/types/highlight.types';
import { parseMajorToMicroUsd } from '@/utilities/credit.utility';
import {
  buildHighlightCreateRequest,
  highlightEstimateProblems,
  highlightPublishBlocker,
  isHighlightFullyCovered,
  suggestHighlightApproval,
} from '@/utilities/highlight-wizard.utility';
import { microUsdToDecimalString } from '@/utilities/model-cost.utility';

/** The last step: the approved maximum, the rights tick and the start. */
export function useHighlightStart(input: HighlightStartInput): UseHighlightStartResult {
  const { config, probe, form, estimate, userId, onPriceChanged, onJobCreated, t } = input;
  const [typed, setTyped] = useState<string | null>(null);
  // The tick belongs to one checked link: another link starts unticked.
  const [rightsFor, setRightsFor] = useState('');
  const job = useHighlightCreateJob(userId, onPriceChanged, onJobCreated, t);
  const suggested =
    estimate === null ? '' : microUsdToDecimalString(suggestHighlightApproval(estimate));
  const approvedText = typed ?? suggested;
  const parsed = parseMajorToMicroUsd(approvedText);
  const typedApproval =
    estimate !== null &&
    parsed !== null &&
    parsed >= estimate.highMicroUsd &&
    parsed <= estimate.maxApprovedMaxMicroUsd
      ? parsed
      : null;
  // A video ClawAI pays for is approved at nothing.
  const approved = estimate !== null && isHighlightFullyCovered(estimate) ? 0 : typedApproval;
  const rightsAccepted = probe !== null && rightsFor === probe.probeToken;
  const blocker = highlightPublishBlocker({
    availability: probe?.youtubeUpload ?? HighlightYoutubeAvailability.NOT_CONFIGURED,
    accountId: form.publish.accountId,
    rightsAccepted,
    declarations: [
      form.publish.madeForKids,
      form.publish.paidPromotion,
      form.publish.syntheticMedia,
    ],
  });
  const problems =
    estimate === null || config === null
      ? null
      : highlightEstimateProblems(estimate, config.limits);
  const canStart =
    config?.featureAvailable === true &&
    config.planAllowed &&
    approved !== null &&
    problems !== null &&
    problems.refused.length === 0 &&
    !problems.needsVision;

  const submit = (): void => {
    if (canStart && probe !== null && estimate !== null && approved !== null) {
      job.create(
        buildHighlightCreateRequest({
          probeToken: probe.probeToken,
          form,
          estimate,
          approvedMaxMicroUsd: approved,
          rightsAccepted,
          rightsVersion: config.rightsVersion,
          canAutoUpload: blocker === null,
        }),
      );
    }
  };

  return {
    approvedText,
    setApprovedText: setTyped,
    approvedMaxMicroUsd: approved,
    rightsAccepted,
    setRightsAccepted: (accepted) => setRightsFor(accepted ? (probe?.probeToken ?? '') : ''),
    blocker,
    canStart,
    isStarting: job.isStarting,
    error: job.error,
    start: submit,
  };
}
