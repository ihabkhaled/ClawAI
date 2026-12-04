import { HighlightVisibility, HighlightYoutubeAvailability } from '@claw/shared-types';
import type {
  HighlightConfigResponse,
  HighlightCreateJobRequest,
  HighlightEstimateRequest,
  HighlightEstimateResponse,
  HighlightJobSettings,
  HighlightLimitsView,
  HighlightPublishSettings,
} from '@claw/shared-types';

import {
  HIGHLIGHT_DEFAULT_CLIP_COUNT,
  HIGHLIGHT_EMPTY_FORM,
  HIGHLIGHT_EXCLUDED_MODEL_BADGES,
  HIGHLIGHT_EXCLUDED_MODEL_PROVIDERS,
  HIGHLIGHT_FRAME_CHECK_MIN_SEEING,
} from '@/constants/highlight-wizard.constants';
import { HIGHLIGHT_STYLE_INSTRUCTIONS_MAX_CHARS } from '@/constants/highlight.constants';
import {
  HighlightDeclarationAnswer,
  HighlightPublishBlocker,
  HighlightWizardStep,
} from '@/enums/highlight.enum';
import type { GroupedModels } from '@/types';
import type {
  HighlightBlockerInput,
  HighlightStepInput,
  HighlightWizardForm,
} from '@/types/highlight.types';
import { toHighlightLocale } from '@/utilities/highlight-format.utility';
import { modelSeesImages } from '@/utilities/media-capabilities.utility';

export function createHighlightForm(
  config: HighlightConfigResponse,
  locale: string,
): HighlightWizardForm {
  const { limits } = config;
  return {
    ...HIGHLIGHT_EMPTY_FORM,
    clipCount: String(Math.min(HIGHLIGHT_DEFAULT_CLIP_COUNT, limits.maxClips)),
    clipMinSeconds: String(Math.round(limits.defaultClipMinMs / 1000)),
    clipMaxSeconds: String(Math.round(limits.defaultClipMaxMs / 1000)),
    outputLanguage: toHighlightLocale(locale),
  };
}

function wholeNumber(value: string): number | null {
  const trimmed = value.trim();
  const parsed = Number(trimmed);
  return trimmed !== '' && Number.isInteger(parsed) ? parsed : null;
}

export function isHighlightClipCountValid(value: string, limits: HighlightLimitsView): boolean {
  const count = wholeNumber(value);
  return count !== null && count >= 1 && count <= limits.maxClips;
}

export function isHighlightClipLengthValid(
  minSeconds: string,
  maxSeconds: string,
  limits: HighlightLimitsView,
): boolean {
  const min = wholeNumber(minSeconds);
  const max = wholeNumber(maxSeconds);
  if (min === null || max === null || min > max) {
    return false;
  }
  return min * 1000 >= limits.minClipMs && max * 1000 <= limits.maxClipMs;
}

export function isHighlightModelCountValid(count: number, limits: HighlightLimitsView): boolean {
  return count >= limits.minModels && count <= limits.maxModels;
}

export function isHighlightOutputValid(
  form: HighlightWizardForm,
  limits: HighlightLimitsView,
): boolean {
  return (
    isHighlightClipCountValid(form.clipCount, limits) &&
    isHighlightClipLengthValid(form.clipMinSeconds, form.clipMaxSeconds, limits) &&
    form.categories.length > 0 &&
    [...form.userNote].length <= limits.userNoteMaxChars &&
    [...form.styleInstructions].length <= HIGHLIGHT_STYLE_INSTRUCTIONS_MAX_CHARS
  );
}

/** Whether the step's own fields allow going on. */
export function isHighlightStepComplete(input: HighlightStepInput): boolean {
  const { step, form, limits, hasProbe } = input;
  if (step === HighlightWizardStep.SOURCE) {
    return hasProbe;
  }
  if (step === HighlightWizardStep.MODELS) {
    return isHighlightModelCountValid(form.models.length, limits);
  }
  return isHighlightOutputValid(form, limits);
}

export function buildHighlightSettings(form: HighlightWizardForm): HighlightJobSettings {
  const note = form.userNote.trim();
  const style = form.styleInstructions.trim();
  return {
    outputLanguage: form.outputLanguage,
    aspect: form.aspect,
    clipCount: Number(form.clipCount),
    clipMinMs: Number(form.clipMinSeconds) * 1000,
    clipMaxMs: Number(form.clipMaxSeconds) * 1000,
    categories: form.categories,
    ...(note === '' ? {} : { userNote: note }),
    ...(style === '' ? {} : { styleInstructions: style }),
  };
}

export function buildHighlightEstimateRequest(
  probeToken: string,
  form: HighlightWizardForm,
): HighlightEstimateRequest {
  return { probeToken, settings: buildHighlightSettings(form), models: form.models };
}

function answerToBoolean(answer: HighlightDeclarationAnswer | null): boolean | null {
  return answer === null ? null : answer === HighlightDeclarationAnswer.YES;
}

/** Why upload cannot be offered, in the order the user can fix it. Null when it can. */
export function highlightPublishBlocker(
  input: HighlightBlockerInput,
): HighlightPublishBlocker | null {
  if (input.availability === HighlightYoutubeAvailability.SOURCE_IS_YOUTUBE) {
    return HighlightPublishBlocker.SOURCE_IS_YOUTUBE;
  }
  if (input.availability === HighlightYoutubeAvailability.NOT_CONFIGURED) {
    return HighlightPublishBlocker.NOT_CONFIGURED;
  }
  if (input.availability === HighlightYoutubeAvailability.DISABLED) {
    return HighlightPublishBlocker.DISABLED;
  }
  if (input.accountId === '') {
    return HighlightPublishBlocker.NO_ACCOUNT;
  }
  if (!input.rightsAccepted) {
    return HighlightPublishBlocker.NO_RIGHTS;
  }
  return input.declarations.includes(null) ? HighlightPublishBlocker.NO_DECLARATIONS : null;
}

/**
 * `autoUpload` goes out as false unless every condition holds. Declarations never have a default.
 * The job's visibility describes its automatic uploads (ADR-270), so without them it is private.
 */
export function buildHighlightPublishSettings(
  form: HighlightWizardForm,
  canAutoUpload: boolean,
): HighlightPublishSettings {
  const { publish } = form;
  if (!canAutoUpload || !publish.autoUpload) {
    return { visibility: HighlightVisibility.PRIVATE, autoUpload: false };
  }
  return {
    visibility: publish.visibility,
    autoUpload: true,
    youtubeAccountId: publish.accountId,
    madeForKids: answerToBoolean(publish.madeForKids),
    paidPromotion: answerToBoolean(publish.paidPromotion),
    syntheticMedia: answerToBoolean(publish.syntheticMedia),
    notifySubscribers: publish.notifySubscribers,
  };
}

export function buildHighlightCreateRequest(input: {
  probeToken: string;
  form: HighlightWizardForm;
  estimate: HighlightEstimateResponse;
  approvedMaxMicroUsd: number;
  rightsAccepted: boolean;
  rightsVersion: string;
  canAutoUpload: boolean;
}): HighlightCreateJobRequest {
  return {
    ...buildHighlightEstimateRequest(input.probeToken, input.form),
    publish: buildHighlightPublishSettings(input.form, input.canAutoUpload),
    ...(input.rightsAccepted
      ? { rights: { accepted: true, rightsVersion: input.rightsVersion } }
      : {}),
    approvedMaxMicroUsd: input.approvedMaxMicroUsd,
    policyVersion: input.estimate.policyVersion,
  };
}

/** ClawAI pays the whole video (a Free job): there is no price and nothing to approve. */
export function isHighlightFullyCovered(estimate: HighlightEstimateResponse): boolean {
  return estimate.modelsPaidByClawAi && estimate.highMicroUsd === 0;
}

/** The suggested approval: the default cap, never below the high estimate, never above the maximum. */
export function suggestHighlightApproval(estimate: HighlightEstimateResponse): number {
  return Math.min(
    Math.max(estimate.defaultApprovedMaxMicroUsd, estimate.highMicroUsd),
    estimate.maxApprovedMaxMicroUsd,
  );
}

/** Picks the server refused, and whether enough of the picks can see images. */
export function highlightEstimateProblems(
  estimate: HighlightEstimateResponse,
  limits: HighlightLimitsView,
): { refused: HighlightEstimateResponse['models']; needsVision: boolean } {
  return {
    refused: estimate.models.filter((model) => model.refusal !== null),
    needsVision:
      estimate.models.filter((model) => model.supportsVision).length < limits.minVisionModels,
  };
}

/** The picker's models that could judge a video: cloud chat models only. */
export function eligibleHighlightModelGroups(groups: readonly GroupedModels[]): GroupedModels[] {
  return groups
    .filter((group) => !HIGHLIGHT_EXCLUDED_MODEL_PROVIDERS.has(group.provider))
    .map((group) => ({
      ...group,
      models: group.models.filter(
        (model) =>
          model.capabilities?.some((badge) => HIGHLIGHT_EXCLUDED_MODEL_BADGES.has(badge)) !== true,
      ),
    }))
    .filter((group) => group.models.length > 0);
}

export function countHighlightVisionPicks(
  groups: readonly GroupedModels[],
  picks: HighlightWizardForm['models'],
): number {
  return picks.filter((pick) =>
    groups.some((group) =>
      group.models.some(
        (model) =>
          model.provider === pick.provider && model.model === pick.model && modelSeesImages(model),
      ),
    ),
  ).length;
}

/** True when too few judges read images for the pictures to be double-checked. Never a refusal. */
export function isHighlightFrameCheckMissing(seeingJudges: number): boolean {
  return seeingJudges < HIGHLIGHT_FRAME_CHECK_MIN_SEEING;
}
