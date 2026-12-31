import { z } from 'zod';

import { LiveHighlightType } from '../../../generated/prisma';
import {
  TRANSCRIBE_MAX_FAILED_ATTEMPTS,
  TRANSCRIBE_MAX_WORDS,
  TRANSCRIBE_WORD_MAX_CHARS,
} from '../constants/processing.constants';

/** One provider call file-service was billed for whose answer it could not use. */
export const transcribeFailedAttemptSchema = z.object({
  provider: z.string().max(64),
  model: z.string().max(200).nullable(),
  reason: z.string().max(32),
  durationSeconds: z.number().min(0),
  inputTokens: z.number().int().min(0).nullable(),
  outputTokens: z.number().int().min(0).nullable(),
  costMicroUsd: z.number().int().min(0),
  costKnown: z.boolean(),
  /** The call never answered: the cost is a bound, not its usage. An older file-service sends none. */
  estimated: z.boolean().optional(),
});

/** Optional: an older file-service sends none. A list that cannot be read never loses the reply. */
export const transcribeFailedAttemptsSchema = z
  .array(transcribeFailedAttemptSchema)
  .max(TRANSCRIBE_MAX_FAILED_ATTEMPTS)
  .optional()
  .catch(undefined);

/** file-service's error body on `transcribe-chunk`. */
export const transcribeRefusalSchema = z.object({
  code: z.string().max(64).optional().catch(undefined),
  failedAttempts: transcribeFailedAttemptsSchema,
});

/**
 * One word with the time it is spoken, in milliseconds from the start of the chunk's audio. Only a
 * speech vendor that gives word times sends them (Highlights asks; Live Intelligence never does).
 */
export const transcribeWordSchema = z.object({
  startMs: z.number().int().min(0),
  endMs: z.number().int().min(0),
  text: z.string().max(TRANSCRIBE_WORD_MAX_CHARS),
});

/** file-service `POST /internal/files/transcribe-chunk` 200 body (TranscribeChunkResult). */
export const transcribeReplySchema = z.object({
  failedAttempts: transcribeFailedAttemptsSchema,
  text: z.string(),
  language: z.string().nullable(),
  provider: z.string(),
  model: z.string().nullable(),
  durationSeconds: z.number(),
  costMicroUsd: z.number().int().min(0),
  costKnown: z.boolean(),
  noSpeech: z.boolean(),
  /**
   * Optional: an older file-service, a vendor without word times and every Live Intelligence chunk
   * send none. A list that cannot be read is dropped, never the reply: the text is what matters.
   */
  words: z.array(transcribeWordSchema).max(TRANSCRIBE_MAX_WORDS).optional().catch(undefined),
});

const plainTitle = z.string().trim().min(1).max(120);
const plainText = z.string().trim().min(1).max(2000);

/** Strict summarizer reply (section 4). Anything else is rejected, never repaired. */
export const summaryReplySchema = z.object({
  topicShift: z.boolean(),
  current: z.object({
    title: plainTitle,
    summary: plainText,
    importance: z.number().int().min(1).max(3),
  }),
  highlights: z
    .array(
      z.object({
        type: z.enum(LiveHighlightType),
        title: plainTitle,
        summary: plainText,
        importance: z.number().int().min(1).max(3),
        quote: z.string().trim().max(300),
        confidence: z.number().min(0).max(1),
      }),
    )
    .max(5),
  /** A web search the model asks for to place what it hears; absent or empty when none. */
  researchQuery: z.string().trim().max(300).optional().default(''),
});

/** research-service `POST /internal/research/runs` (SEARCH_ONLY): only the fields read here. */
export const researchRunReplySchema = z.object({
  status: z.string(),
  bundle: z.object({
    items: z
      .array(
        z.object({
          title: z.string().nullable().optional(),
          url: z.string(),
          snippet: z.string().optional().default(''),
        }),
      )
      .default([]),
  }),
});

/** Final (ENDED) summary reply. */
export const finalReplySchema = z.object({
  title: plainTitle,
  summary: z.string().trim().min(1).max(3000),
});

/** Caption batch translation reply. */
export const captionTranslationReplySchema = z.object({
  items: z
    .array(z.object({ id: z.number().int(), text: z.string().trim().min(1).max(2000) }))
    .min(1),
});

/** Card translation reply. */
// The title may be empty: an "On screen" card has none. The manager refuses an empty title for a card
// that has one.
export const cardTranslationReplySchema = z.object({
  title: z.string().trim().max(120),
  text: plainText,
});

/** Vision reply: a frame description, or visible=false when nothing worth noting is shown. */
export const visionReplySchema = z.object({
  visible: z.boolean(),
  description: z.string().trim().max(700),
});

export const connectorConfigSchema = z.object({
  apiKey: z.string().min(1),
  baseUrl: z.string().nullish(),
});

export const openAiReplySchema = z.object({
  // No `content` key: Gemini spent the whole budget thinking.
  choices: z.array(z.object({ message: z.object({ content: z.string().nullish() }) })).min(1),
});

const usageCount = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional().catch(undefined);

/** The token counts of a reply, read on their own: a reply that cannot be used was still billed. */
export const openAiUsageSchema = z.object({
  usage: z.object({ prompt_tokens: usageCount, completion_tokens: usageCount }),
});

export const ollamaUsageSchema = z.object({
  prompt_eval_count: usageCount,
  eval_count: usageCount,
});

export const ollamaReplySchema = z.object({ message: z.object({ content: z.string() }) });

const reportClock = z.string().trim().max(12);

/** One part of the video report (REPORT_MOMENTS_SYSTEM_PROMPT). */
export const reportMomentsReplySchema = z.object({
  moments: z.array(z.object({ at: reportClock, text: z.string().trim().min(1).max(600) })).max(80),
  quotes: z
    .array(z.object({ at: reportClock, text: z.string().trim().min(1).max(300) }))
    .max(4)
    .optional()
    .default([]),
});

/** The overview of the video report (REPORT_OVERVIEW_SYSTEM_PROMPT). */
export const reportOverviewReplySchema = z.object({
  title: plainTitle,
  summary: z.string().trim().min(1).max(4000),
  chapters: z
    .array(z.object({ at: reportClock, title: plainTitle }))
    .max(40)
    .optional()
    .default([]),
});

export const contextKeywordsReplySchema = z.object({ keywords: z.array(z.string()).max(1_000) });

export const contextQueriesReplySchema = z.object({
  queries: z.array(z.string().trim().min(2)).min(1).max(40),
});

export const contextBriefReplySchema = z.object({
  title: z.string().trim().min(1).max(200),
  topic: z.string().trim().min(1).max(2_000),
  context: z.string().trim().max(8_000).default(''),
  explanation: z
    .array(
      z.object({
        term: z.string().trim().min(1).max(120),
        text: z.string().trim().min(1).max(800),
      }),
    )
    .max(80)
    .default([]),
  facts: z
    .array(
      z.object({
        text: z.string().trim().min(1).max(900),
        sources: z.array(z.number().int()).max(10).default([]),
      }),
    )
    .max(120)
    .default([]),
});
