import { z } from 'zod';

import {
  HIGHLIGHT_BRIEF_CATEGORIES,
  HIGHLIGHT_BRIEF_ENTITY_KINDS,
  HIGHLIGHT_BRIEF_VOLATILITIES,
} from '../../contracts/constants/highlight-schema.constants';
import {
  HIGHLIGHT_BRIEF_DRAFT_MAX_ITEMS,
  HIGHLIGHT_BRIEF_MAX_SOURCE_REFS,
} from '../constants/highlight-research.constants';

// Shapes of what a model or research-service answers. Only the shape and a size bound are checked
// here; every string is cleaned and checked against its sources before it is stored.

const raw = z.string().max(4_000);
const optionalLanguage = z.string().max(40).nullable().optional();

export const highlightIdentifyReplySchema = z.object({
  category: z.enum(HIGHLIGHT_BRIEF_CATEGORIES),
  topic: raw,
  confidence: z.number().min(0).max(1),
  sourceLanguage: optionalLanguage,
  eventLanguage: optionalLanguage,
  queries: z
    .array(z.object({ text: raw, language: optionalLanguage }))
    .max(30)
    .default([]),
});

const draftList = z.array(z.unknown()).max(HIGHLIGHT_BRIEF_DRAFT_MAX_ITEMS).default([]);

export const highlightBriefReplySchema = z.object({
  glossary: draftList,
  entities: draftList,
  rules: draftList,
  greatPlays: draftList,
  facts: draftList,
});

const cited = {
  sources: z.array(z.string().max(8)).min(1).max(HIGHLIGHT_BRIEF_MAX_SOURCE_REFS),
  quote: raw,
};
const rawList = z.array(raw).max(20).default([]);

export const highlightGlossaryDraftSchema = z.object({
  term: raw,
  aliases: rawList,
  meaning: raw,
  ...cited,
});
export const highlightEntityDraftSchema = z.object({
  name: raw,
  aliases: rawList,
  kind: z.enum(HIGHLIGHT_BRIEF_ENTITY_KINDS),
  note: raw,
  ...cited,
});
export const highlightRuleDraftSchema = z.object({ text: raw, ...cited });
export const highlightGreatPlayDraftSchema = z.object({
  label: raw,
  why: raw,
  mood: rawList,
  ...cited,
});
export const highlightFactDraftSchema = z.object({
  claim: raw,
  volatility: z.enum(HIGHLIGHT_BRIEF_VOLATILITIES),
  ...cited,
});

/** research-service run reply: only the fields read here. */
export const highlightResearchRunReplySchema = z.object({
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

/** A query unit's input. */
export const highlightPlannedQuerySchema = z.object({
  query: z.string().min(1).max(200),
  language: z.string().max(16).nullable(),
});

/** The stored result of the identify unit, read again by planPhase and by the brief unit. */
export const highlightIdentifyResultSchema = z.object({
  category: z.enum(HIGHLIGHT_BRIEF_CATEGORIES),
  topic: z.string().max(200),
  confidence: z.number().min(0).max(1),
  sourceLanguage: z.string().max(16).nullable(),
  eventLanguage: z.string().max(16).nullable(),
  queries: z.array(highlightPlannedQuerySchema).max(30),
});

export const highlightStoredNoteSchema = z.object({
  query: z.string().max(200),
  title: z.string().max(400),
  snippet: z.string().max(1_000),
  host: z.string().max(300),
  url: z.string().max(2_048).nullable(),
});

export const highlightQueryResultSchema = z.object({
  query: z.string().min(1).max(200),
  notes: z.array(highlightStoredNoteSchema).max(30),
});

export const highlightBriefInputSchema = z.object({
  identify: highlightIdentifyResultSchema,
  partial: z.boolean(),
});
