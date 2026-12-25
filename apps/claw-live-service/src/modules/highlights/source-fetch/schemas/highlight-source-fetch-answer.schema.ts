import { z } from 'zod';

import {
  HIGHLIGHT_SOURCE_FETCH_FILENAME_MAX_CHARS,
  HIGHLIGHT_SOURCE_FETCH_ID_MAX_CHARS,
  HIGHLIGHT_SOURCE_FETCH_LINK_MAX_CHARS,
  HIGHLIGHT_SOURCE_FETCH_PLAN_MAX_CHARS,
  HIGHLIGHT_SOURCE_FETCH_TITLE_RAW_MAX_CHARS,
} from '../constants/highlight-source-fetch-vendor.constants';

// What is read from the vendor's answers. Unknown keys are ignored (the vendor's answers also hold
// secrets we never read); a field we read has the exact type or the whole item is refused. The one
// exception is the optional format list: a wrong entry there only means no size is known.

const optionalNumber = z.number().finite().nullish().catch(null);

const formatSchema = z.object({
  height: optionalNumber,
  width: optionalNumber,
  contentLength: z
    .union([z.string().max(32), z.number().finite()])
    .nullish()
    .catch(null),
  mimeType: z.string().max(200).nullish().catch(null),
});

const formatListSchema = z.array(formatSchema.catch({ height: null, width: null })).catch([]);

/** One item of the facts actor's dataset. */
export const highlightSourceFetchFactsItemSchema = z.object({
  id: z.string().min(1).max(HIGHLIGHT_SOURCE_FETCH_ID_MAX_CHARS),
  title: z.string().max(HIGHLIGHT_SOURCE_FETCH_TITLE_RAW_MAX_CHARS).nullish().catch(null),
  // A live or private video may carry no length; the utility requires one for every other video.
  duration: z.number().finite().nullish(),
  isLive: z.boolean().optional(),
  isPrivate: z.boolean().optional(),
  streamingData: z
    .object({ formats: formatListSchema.optional(), adaptiveFormats: formatListSchema.optional() })
    .nullish()
    .catch(null),
});

/** One item of the download actor's dataset: a success or a refusal. */
export const highlightSourceFetchLinkItemSchema = z.object({
  ok: z.boolean(),
  video_id: z.string().min(1).max(HIGHLIGHT_SOURCE_FETCH_ID_MAX_CHARS).nullish(),
  filename: z.string().max(HIGHLIGHT_SOURCE_FETCH_FILENAME_MAX_CHARS).nullish(),
  download_url: z.string().max(HIGHLIGHT_SOURCE_FETCH_LINK_MAX_CHARS).nullish(),
});

const planText = z.string().min(1).max(HIGHLIGHT_SOURCE_FETCH_PLAN_MAX_CHARS).nullish().catch(null);

/** The account answer: only the plan's name and id. The rest of the body is never kept. */
export const highlightSourceFetchAccountSchema = z.object({
  data: z.object({
    plan: z.object({ id: planText, name: planText }).nullish().catch(null),
  }),
});

/** The limits answer: only the monthly cap and the monthly usage, in USD. */
export const highlightSourceFetchLimitsSchema = z.object({
  data: z.object({
    limits: z.object({ maxMonthlyUsageUsd: optionalNumber }).nullish().catch(null),
    current: z.object({ monthlyUsageUsd: optionalNumber }).nullish().catch(null),
  }),
});

/** An actor run: only its status text is read. */
export const highlightSourceFetchRunSchema = z.object({
  data: z.object({ statusMessage: z.string().max(2000).nullish().catch(null) }),
});
