import type { z } from 'zod';

import { baseLanguage } from '../../../../common/utilities/language.utility';
import { HIGHLIGHT_BRIEF_MAX_TOPIC_CHARS } from '../../contracts/constants/highlight-schema.constants';
import {
  HIGHLIGHT_RESEARCH_MAX_QUERIES,
  HIGHLIGHT_RESEARCH_QUERY_CAPS,
} from '../constants/highlight-research.constants';
import type { highlightIdentifyReplySchema } from '../schemas/highlight-research-reply.schema';
import type {
  HighlightIdentifyResult,
  HighlightPlannedQuery,
} from '../types/highlight-research-stage.types';
import { sanitizeHighlightQuery } from './highlight-research-query.utility';
import { cleanHighlightText } from './highlight-untrusted-text.utility';

/** How many searches one job may run. */
export function highlightQueryCap(durationMs: number): number {
  const seconds = Math.ceil(durationMs / 1_000);
  const row = HIGHLIGHT_RESEARCH_QUERY_CAPS.find((cap) => seconds <= cap.maxSeconds);
  return row?.queries ?? HIGHLIGHT_RESEARCH_MAX_QUERIES;
}

/** The identify reply cleaned: sanitized, de-duplicated queries, capped by the source length. */
export function toHighlightIdentifyResult(
  reply: z.infer<typeof highlightIdentifyReplySchema>,
  durationMs: number,
): HighlightIdentifyResult {
  const seen = new Set<string>();
  const queries: HighlightPlannedQuery[] = [];
  for (const planned of reply.queries) {
    const query = sanitizeHighlightQuery(planned.text);
    if (query === null || seen.has(query.toLowerCase())) continue;
    seen.add(query.toLowerCase());
    queries.push({ query, language: baseLanguage(planned.language) });
    if (queries.length >= highlightQueryCap(durationMs)) break;
  }
  return {
    category: reply.category,
    topic: cleanHighlightText(reply.topic, HIGHLIGHT_BRIEF_MAX_TOPIC_CHARS),
    confidence: reply.confidence,
    sourceLanguage: baseLanguage(reply.sourceLanguage),
    eventLanguage: baseLanguage(reply.eventLanguage),
    queries,
  };
}
