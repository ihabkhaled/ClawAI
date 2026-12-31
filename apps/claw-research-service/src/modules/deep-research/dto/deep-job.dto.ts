import {
  DeepResearchBudgetChoice,
  DeepResearchDateScope,
  DeepResearchLanguageScope,
  DeepResearchPriceLineKey,
} from '@claw/shared-types';
import { z } from 'zod';

import { RESEARCH_THREAD_ID_MAX_LENGTH } from '../../../common/constants/research-engine.constants';
import {
  DEEP_CHOSEN_LANGUAGES_MAX,
  DEEP_CONTEXT_SUMMARY_MAX_CHARS,
  DEEP_FOCUS_MAX_CHARS,
  DEEP_JOB_OPTION_UNITS_MAX,
  DEEP_JOB_OPTIONS_MAX,
  DEEP_LANGUAGE_TAG_MAX_CHARS,
  DEEP_REQUEST_KEY_MAX_CHARS,
  DEEP_REQUEST_KEY_PATTERN,
} from '../constants/deep-admission.constants';
import {
  DEEP_JOB_MAX_QUESTIONS,
  DEEP_JOB_MINUTES_CEILING,
  DEEP_JOB_MINUTES_MIN,
  DEEP_JOB_PAGES_CEILING,
  DEEP_JOB_PAGES_MIN,
  DEEP_JOB_QUERIES_CEILING,
  DEEP_JOB_QUERIES_MIN,
  DEEP_JOB_QUESTION_MAX_CHARS,
  DEEP_JOB_QUESTION_MIN_CHARS,
  DEEP_JOB_TOPIC_MAX_CHARS,
  DEEP_JOB_TOPIC_MIN_CHARS,
} from '../constants/deep-research.constants';
import { isLanguageTag } from '../utilities/deep-language-tag.utility';

const threadIdSchema = z.string().min(1).max(RESEARCH_THREAD_ID_MAX_LENGTH);

/** A NUL byte cannot be stored in Postgres text, so text carrying one is refused here, before admission. */
const hasNoNul = (text: string): boolean => !text.includes(String.fromCharCode(0));

const topicSchema = z
  .string()
  .trim()
  .min(DEEP_JOB_TOPIC_MIN_CHARS)
  .max(DEEP_JOB_TOPIC_MAX_CHARS)
  .refine(hasNoNul);
const questionsSchema = z
  .array(
    z
      .string()
      .trim()
      .min(DEEP_JOB_QUESTION_MIN_CHARS)
      .max(DEEP_JOB_QUESTION_MAX_CHARS)
      .refine(hasNoNul),
  )
  .max(DEEP_JOB_MAX_QUESTIONS);
const focusSchema = z.string().trim().min(1).max(DEEP_FOCUS_MAX_CHARS).refine(hasNoNul);
const languageSchema = z
  .string()
  .trim()
  .max(DEEP_LANGUAGE_TAG_MAX_CHARS)
  .regex(/^[A-Za-z0-9-]+$/u)
  .refine((tag) => isLanguageTag(tag));
const priceSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
/** A bought budget, micro-USD. Only the shape is checked here; the range is an auth-service registry setting. */
const budgetSchema = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);

/**
 * The chat model that writes the report, as the picker produced it. The server checks the SHAPE here; whether
 * the model exists and the user may use it is checked by chat-service when it writes, through its own gate,
 * and a model it cannot use falls back to the router's fallback (rule 71 item 5).
 */
export const deepJobModelSchema = z
  .object({
    provider: z
      .string()
      .trim()
      .min(1)
      .max(40)
      .regex(/^[A-Za-z0-9_.-]+$/u),
    model: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .regex(/^[A-Za-z0-9_.:/@+-]+$/u),
  })
  .strict();

/** The key of one start. The page may send its own (a retried request is then the same job); else none. */
export const requestKeySchema = z
  .string()
  .min(8)
  .max(DEEP_REQUEST_KEY_MAX_CHARS)
  .regex(DEEP_REQUEST_KEY_PATTERN);

const optionsSchema = z
  .array(
    z.strictObject({
      key: z.enum(DeepResearchPriceLineKey).exclude([DeepResearchPriceLineKey.BASE]),
      priceMicroUsd: priceSchema,
      plannedUnits: z.number().int().min(0).max(DEEP_JOB_OPTION_UNITS_MAX),
    }),
  )
  .max(DEEP_JOB_OPTIONS_MAX);

/** The answer to the privacy warning: the revision the check returned, and the language it was read in. */
const disclosureConsentSchema = z.strictObject({
  revision: z.string().regex(/^[\da-f]{64}$/u),
  locale: languageSchema,
});

/** `POST /research/deep/disclosure-check`: the same text rules as a start, so both hash the same words. */
export const disclosureCheckSchema = z.strictObject({
  topic: topicSchema,
  questions: questionsSchema.optional(),
  focus: focusSchema.optional(),
});

export type DisclosureCheckDto = z.infer<typeof disclosureCheckSchema>;

/** Which languages to search and which publication dates; absent = automatic. One set for both start routes. */
const scopeFields = {
  /** Which languages to search; independent of `language`, which is what the report is written in. */
  languageScope: z.enum(DeepResearchLanguageScope).optional(),
  researchLanguages: z.array(languageSchema).min(1).max(DEEP_CHOSEN_LANGUAGES_MAX).optional(),
  dateScope: z.enum(DeepResearchDateScope).optional(),
  dateFrom: z.iso.date().optional(),
  dateTo: z.iso.date().optional(),
};

const languagesGoWithChosen = ({
  languageScope,
  researchLanguages,
}: {
  languageScope?: DeepResearchLanguageScope | undefined;
  researchLanguages?: string[] | undefined;
}): boolean =>
  (languageScope === DeepResearchLanguageScope.CHOSEN) === (researchLanguages !== undefined);
const LANGUAGES_ISSUE = {
  path: ['researchLanguages'],
  message: 'goes with the chosen languages, and only with them',
};

const datesGoWithCustom = ({
  dateScope,
  dateFrom,
  dateTo,
}: {
  dateScope?: DeepResearchDateScope | undefined;
  dateFrom?: string | undefined;
  dateTo?: string | undefined;
}): boolean =>
  dateScope === DeepResearchDateScope.CUSTOM
    ? (dateFrom !== undefined || dateTo !== undefined) &&
      (dateFrom === undefined || dateTo === undefined || dateFrom <= dateTo)
    : dateFrom === undefined && dateTo === undefined;
const DATES_ISSUE = {
  path: ['dateFrom'],
  message: 'custom dates need a start or an end, in order',
};

/** `POST /research/deep/jobs`. The caller may only lower its caps, and must accept the usage. */
export const startDeepJobSchema = z
  .object({
    topic: topicSchema,
    questions: questionsSchema.optional(),
    focus: focusSchema.optional(),
    language: languageSchema.optional(),
    ...scopeFields,
    /** Optional: without one chat-service writes the report with the user's default model, then the admin writer list. */
    model: deepJobModelSchema.optional(),
    requestKey: requestKeySchema.optional(),
    /** The person saw that this job costs a price from their credit, and agreed. */
    confirmedPaid: z.boolean().optional(),
    /** The price that was shown. `confirmedPaid` counts only for exactly this price. */
    confirmedPriceMicroUsd: priceSchema.optional(),
    /** Buy this job with a budget instead of the monthly count: held from credit, the unused part comes back. */
    budgetMicroUsd: budgetSchema.optional(),
    disclosureConsent: disclosureConsentSchema.optional(),
    /** Options added to a bought budget, at the price shown by the quote. */
    options: optionsSchema.optional(),
    /** What to do when the budget is used up; absent = ask. */
    budgetChoice: z.enum(DeepResearchBudgetChoice).optional(),
    /** The second whole budget the job may go on to by itself; only with that choice. */
    secondLimitMicroUsd: budgetSchema.optional(),
    maxQueries: z.number().int().min(DEEP_JOB_QUERIES_MIN).max(DEEP_JOB_QUERIES_CEILING).optional(),
    maxPages: z.number().int().min(DEEP_JOB_PAGES_MIN).max(DEEP_JOB_PAGES_CEILING).optional(),
    maxMinutes: z.number().int().min(DEEP_JOB_MINUTES_MIN).max(DEEP_JOB_MINUTES_CEILING).optional(),
    threadId: threadIdSchema.optional(),
    /** Retired (a job no longer spends the person's search and read allowance). Accepted and ignored. */
    acknowledgeUsage: z.boolean().optional(),
  })
  .strict()
  .refine(languagesGoWithChosen, LANGUAGES_ISSUE)
  .refine(datesGoWithCustom, DATES_ISSUE)
  .refine(
    ({ budgetChoice, budgetMicroUsd, secondLimitMicroUsd }) =>
      budgetChoice === DeepResearchBudgetChoice.CONTINUE_TO_SECOND_LIMIT
        ? budgetMicroUsd !== undefined &&
          secondLimitMicroUsd !== undefined &&
          secondLimitMicroUsd > budgetMicroUsd
        : secondLimitMicroUsd === undefined,
    {
      path: ['secondLimitMicroUsd'],
      message: 'must be above the budget, with the choice to continue',
    },
  );

export type StartDeepJobDto = z.infer<typeof startDeepJobSchema>;

/** `POST internal/research/deep/jobs` from chat-service (CONTRACTS section 4). */
export const internalStartDeepJobSchema = z
  .object({
    userId: z.string().min(1).max(64),
    threadId: threadIdSchema,
    userMessageId: z
      .string()
      .min(1)
      .max(64)
      .regex(/^[A-Za-z0-9_-]+$/u),
    assistantMessageId: z
      .string()
      .min(1)
      .max(64)
      .regex(/^[A-Za-z0-9_-]+$/u)
      .nullable()
      .optional(),
    /**
     * The request key chat-service builds (`chat:<userId>:<clientRequestId>`, or `chat:<userMessageId>`); it
     * also sends it as the Idempotency-Key header. When absent the key is `chat:<userMessageId>`.
     */
    idempotencyKey: requestKeySchema.regex(/^chat:/u).optional(),
    topic: topicSchema,
    /** Accepted for the planner; no column holds it yet, so it is not stored by admission. */
    contextSummary: z.string().max(DEEP_CONTEXT_SUMMARY_MAX_CHARS).optional(),
    language: languageSchema.optional(),
    model: deepJobModelSchema.optional(),
    confirmedPaid: z.boolean().default(false),
    confirmedPriceMicroUsd: priceSchema.optional(),
    budgetMicroUsd: budgetSchema.optional(),
    /** Options added to a bought budget, at the price shown by the quote. */
    options: optionsSchema.optional(),
    /** The optional focus box of a chat send: it steers the plan and is part of the text consent covers. */
    focus: focusSchema.optional(),
    disclosureConsent: disclosureConsentSchema.optional(),
    ...scopeFields,
  })
  .strict()
  .refine(languagesGoWithChosen, LANGUAGES_ISSUE)
  .refine(datesGoWithCustom, DATES_ISSUE);

/** chat-service cancels a job it started but could not store the messages of (CONTRACTS section 4). */
export const internalCancelDeepJobSchema = z
  .object({ userId: z.string().min(1).max(128) })
  .strict();
export type InternalCancelDeepJobDto = z.infer<typeof internalCancelDeepJobSchema>;

export type InternalStartDeepJobDto = z.infer<typeof internalStartDeepJobSchema>;

export const attachDeepJobSchema = z.object({ threadId: threadIdSchema }).strict();

export type AttachDeepJobDto = z.infer<typeof attachDeepJobSchema>;

/** The pause an answer belongs to, as the job view showed it. An answer to an older one is refused. */
const pauseIdSchema = z.uuid();
const pauseRevisionSchema = z.int32().min(0);

/** `POST /research/deep/jobs/:id/top-up`: the owner adds money to a job that used its accepted limit. */
export const topUpDeepJobSchema = z.strictObject({
  pauseId: pauseIdSchema,
  revision: pauseRevisionSchema,
  addMicroUsd: budgetSchema,
  /** The whole budget the person agreed to; a different sum is refused. */
  expectedTotalMicroUsd: budgetSchema,
});

export type TopUpDeepJobDto = z.infer<typeof topUpDeepJobSchema>;

/** `POST /research/deep/jobs/:id/finish`. A paused job names its pause; a job still searching has none. */
export const finishDeepJobSchema = z
  .strictObject({ pauseId: pauseIdSchema.optional(), revision: pauseRevisionSchema.optional() })
  .refine(({ pauseId, revision }) => (pauseId === undefined) === (revision === undefined))
  .default({});

export type FinishDeepJobDto = z.infer<typeof finishDeepJobSchema>;

/** `POST /research/deep/jobs/:id/resume`: the owner's own pause, as the job view showed it. */
export const resumeDeepJobSchema = z
  .strictObject({
    pauseId: pauseIdSchema,
    revision: pauseRevisionSchema,
    /** What the rest of the job should look at instead. Absent = goes on as planned. */
    focus: focusSchema.optional(),
    /** The answer to the privacy warning about the new focus. */
    disclosureConsent: disclosureConsentSchema.optional(),
  })
  .refine((dto) => dto.disclosureConsent === undefined || dto.focus !== undefined);

export type ResumeDeepJobDto = z.infer<typeof resumeDeepJobSchema>;

export const deepJobIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/u);
