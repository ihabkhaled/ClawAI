/**
 * `bundle.validation` from research-service (ADR-243) as chat shows it. The claim text comes from web pages, so the
 * whole list goes inside an untrusted fence. An older research-service sends none, and then nothing is printed.
 */

export const RESEARCH_VALIDATION_TAG = 'research_validation';

/** The statuses research-service assigns. Any other value is not shown. */
export const RESEARCH_CLAIM_STATUSES: ReadonlySet<string> = new Set([
  'VERIFIED',
  'STRONGLY_SUPPORTED',
  'PARTIALLY_SUPPORTED',
  'DISPUTED',
  'CONTRADICTED',
  'UNVERIFIED',
  'INSUFFICIENT_EVIDENCE',
]);

export const RESEARCH_CLAIM_SUPPORTS = 'SUPPORTS';
export const RESEARCH_CLAIM_CONTRADICTS = 'CONTRADICTS';

export const RESEARCH_VALIDATION_MAX_CLAIMS = 8;
export const RESEARCH_VALIDATION_MAX_TEXT_CHARS = 300;
export const RESEARCH_VALIDATION_MAX_EXPLANATION_CHARS = 200;

/** Fixed platform text, printed before the fence. */
export const RESEARCH_VALIDATION_LEAD =
  'EVIDENCE CHECK of the sources above, computed from their text. A status is about the figure the sources report, not about whether it is true. When a point is disputed or unverified, say so to the user.';

/** Angle brackets in every spelling a page might use: none of them may survive inside the fence. */
export const RESEARCH_VALIDATION_ANGLE_PATTERN =
  /[<>＜＞﹤﹥]|&lt;?|&gt;?|&#0*6[02];?|&#x0*3[ce];?/giu;
