import { z } from 'zod';

import {
  HIGHLIGHT_BRIEF_CORROBORATIONS,
  HIGHLIGHT_BRIEF_VOLATILITIES,
} from '../../contracts/constants/highlight-schema.constants';
import { highlightPlainText } from '../../contracts/schemas/highlight-plain-text.schema';
import { HIGHLIGHT_BRIEF_MAX_SOURCE_REFS } from '../../research/constants/highlight-research.constants';
import {
  HIGHLIGHT_CLIP_REPLY_FACT_DRAFTS,
  HIGHLIGHT_CLIP_REPLY_KEYWORD_DRAFTS,
  HIGHLIGHT_CLIP_REPLY_TEXT_CHARS,
  HIGHLIGHT_CLIP_SHEET_CLAIM_CHARS,
  HIGHLIGHT_CLIP_SHEET_FACTS,
  HIGHLIGHT_CLIP_SHEET_KEYWORD_CHARS,
  HIGHLIGHT_CLIP_SHEET_KEYWORDS,
} from '../constants/highlight-clip-research.constants';

const raw = z.string().max(HIGHLIGHT_CLIP_REPLY_TEXT_CHARS);

/**
 * The platform model's reply: only the shape and a size bound are checked here. Every fact is
 * checked against its sources and every keyword against the text it must occur in before anything
 * is stored. No transform: a stored reply is validated again on a replay.
 */
export const highlightClipResearchReplySchema = z.object({
  facts: z.array(z.unknown()).max(HIGHLIGHT_CLIP_REPLY_FACT_DRAFTS).default([]),
  keywords: z.array(raw).max(HIGHLIGHT_CLIP_REPLY_KEYWORD_DRAFTS).default([]),
});

export const highlightClipFactDraftSchema = z.object({
  claim: raw,
  volatility: z.enum(HIGHLIGHT_BRIEF_VOLATILITIES),
  sources: z.array(z.string().max(8)).min(1).max(HIGHLIGHT_BRIEF_MAX_SOURCE_REFS),
  quote: raw,
});

/** What is stored and what the copy prompt reads: plain text only, bounded. */
export const highlightClipSheetSchema = z.object({
  facts: z
    .array(
      z.object({
        claim: highlightPlainText(HIGHLIGHT_CLIP_SHEET_CLAIM_CHARS, 1),
        corroboration: z.enum(HIGHLIGHT_BRIEF_CORROBORATIONS),
      }),
    )
    .max(HIGHLIGHT_CLIP_SHEET_FACTS),
  keywords: z
    .array(highlightPlainText(HIGHLIGHT_CLIP_SHEET_KEYWORD_CHARS, 1))
    .max(HIGHLIGHT_CLIP_SHEET_KEYWORDS),
});

/** The stored result of a `research:R` unit. `sheet` is null when the clip has none. */
export const highlightClipResearchResultSchema = z.object({
  clipId: z.string().min(1).max(128),
  sheet: highlightClipSheetSchema.nullable(),
});

export const highlightClipResearchInputSchema = z.object({ clipId: z.string().min(1).max(128) });
