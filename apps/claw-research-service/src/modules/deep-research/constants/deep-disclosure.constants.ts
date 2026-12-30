import { SECRET_PATTERNS } from '../../../common/constants/content-safety.constants';
import { DeepDisclosureCategory } from '../enums/deep-disclosure-category.enum';

import type { DeepDisclosurePattern } from '../types/deep-disclosure.types';

/** Raised when the wording, the categories or the recipients change: every earlier consent then stops counting. */
export const DEEP_DISCLOSURE_VERSION = '1';

export const DEEP_DISCLOSURE_PURPOSE = 'DEEP_RESEARCH';
export const DEEP_DISCLOSURE_SCOPE = 'JOB_INPUT';
export const DEEP_DISCLOSURE_DECISION = 'AUTHORIZED';

/** The kinds of outside service a job's text can reach. */
export const DEEP_DISCLOSURE_RECIPIENTS = ['SEARCH_ENGINES', 'PAGE_READERS', 'AI_MODELS'];

export const DEEP_DISCLOSURE_HASH_LABEL = 'research-disclosure-consent';

export const DEEP_DISCLOSURE_CONSENT_CODE = 'DEEP_DISCLOSURE_CONSENT_REQUIRED';
export const DEEP_DISCLOSURE_CONSENT_MESSAGE_KEY = 'errors.research.deep.disclosureConsent';
export const DEEP_DISCLOSURE_CREDENTIAL_CODE = 'DEEP_DISCLOSURE_CREDENTIAL';
export const DEEP_DISCLOSURE_CREDENTIAL_MESSAGE_KEY = 'errors.research.deep.disclosureCredential';

export const DEEP_DISCLOSURE_REMOVED = '[removed]';

const credential = (pattern: RegExp): DeepDisclosurePattern => ({
  category: DeepDisclosureCategory.CREDENTIAL,
  pattern,
});
const personal = (pattern: RegExp): DeepDisclosurePattern => ({
  category: DeepDisclosureCategory.PERSONAL,
  pattern,
});

/**
 * Local patterns only: no model and no provider is ever asked whether text is sensitive. Every repetition is
 * bounded, so each stays linear on hostile input. A pattern check misses things, and no screen may say otherwise.
 */
export const DEEP_DISCLOSURE_PATTERNS: readonly DeepDisclosurePattern[] = [
  ...SECRET_PATTERNS.map(({ pattern }) => credential(pattern)),
  credential(/-----BEGIN [A-Z ]{0,20}PRIVATE KEY-----/g),
  credential(/\bsk-[A-Za-z0-9_-]{16,200}/g),
  credential(/\bAIza[0-9A-Za-z_-]{35}/g),
  credential(/\beyJ[\w-]{10,2000}\.[\w-]{10,4000}\.[\w-]{5,2000}/g),
  credential(
    /(?:\b(?:password|passwd|pwd)|كلمة (?:السر|المرور))\s{0,3}(?:is\s|[:=])\s{0,3}\S{4,200}/giu,
  ),
  // oxlint-disable-next-line security/detect-unsafe-regex -- bounded repetition; hostile text is timed in deep-disclosure.spec
  personal(/[\w.%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63}){1,8}/g),
  // A phone number starts with +, 00 or 0, so a run of years or an order number is not one.
  // oxlint-disable-next-line security/detect-unsafe-regex -- bounded repetition; hostile text is timed in deep-disclosure.spec
  personal(/(?<![\w.])(?:\+|00|0)\d(?:[ ()-]?\d){7,13}(?!\d)/g),
  // oxlint-disable-next-line security/detect-unsafe-regex -- bounded repetition; hostile text is timed in deep-disclosure.spec
  personal(/\b(?:\d[ -]?){12,18}\d\b/g),
  // oxlint-disable-next-line security/detect-unsafe-regex -- bounded repetition; hostile text is timed in deep-disclosure.spec
  personal(/\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?\b/g),
  personal(/\b\d{3}-\d{2}-\d{4}\b/g),
  {
    category: DeepDisclosureCategory.HEALTH_MONEY,
    pattern:
      /\b(?:diagnos(?:is|ed)|medical record|prescription|salary|bank account|tax return)\b|التشخيص|راتبي|حسابي البنكي/giu,
  },
  {
    category: DeepDisclosureCategory.CONFIDENTIAL,
    pattern:
      /\b(?:confidential|do not share|internal use only|trade secret|under nda)\b|سري للغاية|للاستخدام الداخلي/giu,
  },
];
