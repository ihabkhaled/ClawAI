import { HighlightAspect, HighlightVisibility, Locale } from '@claw/shared-types';

import { HighlightWizardStep } from '@/enums/highlight.enum';
import { ModelCapabilityBadge } from '@/enums/model-capability-badge.enum';
import type { GroupedModels } from '@/types';
import type { HighlightWizardForm } from '@/types/highlight.types';

export const HIGHLIGHT_WIZARD_STEPS: ReadonlyArray<{
  step: HighlightWizardStep;
  labelKey: string;
}> = [
  { step: HighlightWizardStep.SOURCE, labelKey: 'highlights.wizard.stepSource' },
  { step: HighlightWizardStep.MODELS, labelKey: 'highlights.wizard.stepModels' },
  { step: HighlightWizardStep.OUTPUT, labelKey: 'highlights.wizard.stepOutput' },
  { step: HighlightWizardStep.PUBLISH, labelKey: 'highlights.wizard.stepPublish' },
];

export const HIGHLIGHT_DEFAULT_CLIP_COUNT = 5;

/** The empty form. Limits and language are filled from the config and the interface locale. */
export const HIGHLIGHT_EMPTY_FORM: HighlightWizardForm = {
  url: '',
  models: [],
  clipCount: String(HIGHLIGHT_DEFAULT_CLIP_COUNT),
  clipMinSeconds: '20',
  clipMaxSeconds: '60',
  categories: [],
  aspect: HighlightAspect.PORTRAIT,
  outputLanguage: Locale.EN,
  userNote: '',
  styleInstructions: '',
  publish: {
    autoUpload: false,
    visibility: HighlightVisibility.PRIVATE,
    accountId: '',
    madeForKids: null,
    paidPromotion: null,
    syntheticMedia: null,
    notifySubscribers: false,
  },
};

/** Local runtimes and media generators cannot judge a video; the server checks every pick again. */
export const HIGHLIGHT_EXCLUDED_MODEL_PROVIDERS: ReadonlySet<string> = new Set([
  'local-ollama',
  'local-llamacpp',
  'IMAGE_OPENAI',
  'IMAGE_GEMINI',
  'IMAGE_LOCAL',
]);

export const HIGHLIGHT_EXCLUDED_MODEL_BADGES: ReadonlySet<ModelCapabilityBadge> = new Set([
  ModelCapabilityBadge.ImageOutput,
  ModelCapabilityBadge.VideoOutput,
  ModelCapabilityBadge.AudioOutput,
]);

/** The most models one eligibility request may name (the server's bound). */
export const HIGHLIGHT_ELIGIBILITY_CHUNK = 200;

/** The estimate is asked for after the last change has settled. */
export const HIGHLIGHT_ESTIMATE_DEBOUNCE_MS = 500;

/** One empty list, so a hook that must not ask keeps a stable input. */
export const NO_HIGHLIGHT_MODEL_CANDIDATES: readonly GroupedModels[] = [];

/**
 * Seeing judges the server's frame check needs (live `HIGHLIGHT_VERIFY_MIN_VIEWERS`). With fewer,
 * clips are still made, from the speech and the frame notes, and the pictures are not
 * double-checked by the user's models.
 */
export const HIGHLIGHT_FRAME_CHECK_MIN_SEEING = 2;
