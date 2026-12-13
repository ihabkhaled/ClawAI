import { HighlightPlatformChargeCategory } from '../enums/highlight-platform-charge-category.enum';

/**
 * Ledger and auth key of a charged platform call: `hlx:<code>:<request id>`. Its own prefix keeps it
 * out of the shapes the worker gateway accepts for a fixed charge (`hl:<job>:analysis:..`,
 * `hl:<rendition>:<version>`), so a worker can never open one. The code names the category, which is
 * how the job's allowance of that category is summed (at most 128 characters in all).
 */
export const HIGHLIGHT_PLATFORM_CHARGE_KEY_PREFIX = 'hlx';

// invariant(unit): two letters per category keep `hlx:<code>:<request id>` inside auth's 128-character requestId.
export const HIGHLIGHT_PLATFORM_CHARGE_CODES: Readonly<
  Record<HighlightPlatformChargeCategory, string>
> = {
  [HighlightPlatformChargeCategory.CLIP_RESEARCH]: 'rs',
  [HighlightPlatformChargeCategory.CAPTION_CORRECTION]: 'cc',
  [HighlightPlatformChargeCategory.CLIP_REHEAR]: 'sp',
  [HighlightPlatformChargeCategory.SWEEP]: 'sw',
};

/** auth's ceiling for a requestId, which is the charge key. */
// invariant(provider-limit): auth-service refuses a requestId longer than 128 characters.
export const HIGHLIGHT_PLATFORM_CHARGE_KEY_MAX_CHARS = 128;

/**
 * A category whose refusal (the approved maximum or an empty wallet) must not stop the work: the
 * request still runs and the platform pays the share. OBSERVE's analysis is mandatory and already paid
 * for by the plan fee; the optional steps are skipped instead.
 */
export const HIGHLIGHT_PLATFORM_ABSORBED_ON_REFUSAL: readonly HighlightPlatformChargeCategory[] = [
  HighlightPlatformChargeCategory.SWEEP,
];

/** The request id of a clip's research call (COPY): `hlp:<job>:research:<rank>`. */
export const HIGHLIGHT_PLATFORM_CLIP_RESEARCH_REQUEST_PATTERN =
  /^hlp:[\w-]{1,128}:research:\d{1,4}$/u;

/** The request id of a caption correction call (RENDER): `hlk:<clip>:<attempt>:<offset>`. */
export const HIGHLIGHT_PLATFORM_CAPTION_CORRECTION_REQUEST_PATTERN =
  /^hlk:[\w-]{1,128}:\d{1,2}:\d{1,5}$/u;
