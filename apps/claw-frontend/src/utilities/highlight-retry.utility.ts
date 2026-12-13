// Retry of an unsuccessful job: the wizard is filled in from the server's retry draft. Nothing here
// creates a job: the user still sees the price and presses Start.

import type {
  HighlightPublishSettings,
  HighlightRetryDraftResponse,
  HighlightYoutubeAccountView,
} from '@claw/shared-types';

import { HIGHLIGHT_RETRY_PARAM } from '@/constants/highlight.constants';
import { ROUTES } from '@/constants/routes.constants';
import { HighlightDeclarationAnswer, HighlightWizardStep } from '@/enums/highlight.enum';
import type {
  HighlightPublishForm,
  HighlightRetryStepInput,
  HighlightWizardForm,
} from '@/types/highlight.types';
import {
  isHighlightModelCountValid,
  isHighlightOutputValid,
} from '@/utilities/highlight-wizard.utility';

export function highlightRetryHref(jobId: string): string {
  return `${ROUTES.HIGHLIGHT_NEW}?${HIGHLIGHT_RETRY_PARAM}=${encodeURIComponent(jobId)}`;
}

/** The server refuses a continue with 409 (the job cannot go on) or 422: the wizard takes over. */
export function isHighlightContinueRefused(error: unknown): boolean {
  const status = (error as { status?: number } | null)?.status;
  return status === 409 || status === 422;
}

function toAnswer(value: boolean | null | undefined): HighlightDeclarationAnswer | null {
  if (typeof value !== 'boolean') {
    return null;
  }
  return value ? HighlightDeclarationAnswer.YES : HighlightDeclarationAnswer.NO;
}

function toPublishForm(
  publish: HighlightPublishSettings | null,
  fallback: HighlightPublishForm,
): HighlightPublishForm {
  if (publish === null) {
    return fallback;
  }
  return {
    autoUpload: publish.autoUpload,
    visibility: publish.visibility,
    accountId: publish.youtubeAccountId ?? '',
    madeForKids: toAnswer(publish.madeForKids),
    paidPromotion: toAnswer(publish.paidPromotion),
    syntheticMedia: toAnswer(publish.syntheticMedia),
    notifySubscribers: publish.notifySubscribers === true,
  };
}

/** The earlier job's choices as wizard values. A model that is gone stays listed, to be replaced. */
export function highlightFormFromRetryDraft(
  draft: HighlightRetryDraftResponse,
  defaults: HighlightWizardForm,
): HighlightWizardForm {
  const { settings } = draft;
  return {
    url: draft.link ?? '',
    models: draft.models.map(({ provider, model }) => ({ provider, model })),
    clipCount: String(settings.clipCount),
    clipMinSeconds: String(Math.round(settings.clipMinMs / 1000)),
    clipMaxSeconds: String(Math.round(settings.clipMaxMs / 1000)),
    categories: [...settings.categories],
    aspect: settings.aspect,
    outputLanguage: settings.outputLanguage,
    userNote: settings.userNote ?? '',
    styleInstructions: settings.styleInstructions ?? '',
    publish: toPublishForm(draft.publish, defaults.publish),
  };
}

/** Where a filled-in wizard stops: the first step that still needs the user, else the price. */
export function highlightRetryStep(input: HighlightRetryStepInput): HighlightWizardStep {
  const { form, limits, models } = input;
  const needsModels =
    models.isError ||
    models.groups.length === 0 ||
    models.selected.some((pick) => pick.isUnavailable) ||
    !isHighlightModelCountValid(form.models.length, limits);
  if (needsModels) {
    return HighlightWizardStep.MODELS;
  }
  return isHighlightOutputValid(form, limits)
    ? HighlightWizardStep.PUBLISH
    : HighlightWizardStep.OUTPUT;
}

/** A saved channel that is no longer connected counts as "no channel chosen". */
export function withConnectedHighlightAccount(
  form: HighlightWizardForm,
  accounts: ReadonlyArray<Pick<HighlightYoutubeAccountView, 'id'>> | null,
): HighlightWizardForm {
  const { accountId } = form.publish;
  if (accounts === null || accountId === '' || accounts.some((item) => item.id === accountId)) {
    return form;
  }
  return { ...form, publish: { ...form.publish, accountId: '' } };
}
