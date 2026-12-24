import { geminiThinkingSetting, unreportedOutputTokens } from '@claw/shared-utilities';

import { PROVIDER_BASE_URLS } from '../../../common/constants';
import { recordGet } from '../../../common/utilities/record-lookup.utility';
import { trimTrailingSlashes } from '../../../common/utilities/trim-trailing-slashes.utility';
import {
  RESEARCH_GATE_GEMINI_CATALOG_PREFIX,
  RESEARCH_GATE_GEMINI_COMPATIBLE_SUFFIX,
  RESEARCH_GATE_GEMINI_CONNECTOR,
  RESEARCH_GATE_GEMINI_PROVIDER,
} from '../constants/research-gate-gemini.constants';
import type { GeminiGateReply, GeminiGateRequestBody } from '../types/research-gate-gemini.types';
import type { ResearchGateCandidate } from '../types/research-gate.types';
import { geminiGateReplySchema } from '../validators/research-gate-gemini-reply.validator';

/** The model name as Gemini's wire spells it. */
export function geminiGateModel(modelAlias: string): string {
  return modelAlias.startsWith(RESEARCH_GATE_GEMINI_CATALOG_PREFIX)
    ? modelAlias.slice(RESEARCH_GATE_GEMINI_CATALOG_PREFIX.length)
    : modelAlias;
}

/**
 * The base the request hangs off. The connector may keep nothing, the plain API base or the compatible one;
 * every spelling reaches the compatible surface, because that is the one wire shape (and the one thinking table)
 * the other Gemini callers share.
 */
export function resolveGeminiGateBaseUrl(stored: string | null | undefined): string {
  const trimmed = trimTrailingSlashes((stored ?? '').trim());
  if (trimmed.length === 0) {
    return recordGet(PROVIDER_BASE_URLS, RESEARCH_GATE_GEMINI_CONNECTOR) ?? '';
  }
  return trimmed.endsWith(RESEARCH_GATE_GEMINI_COMPATIBLE_SUFFIX)
    ? trimmed
    : `${trimmed}${RESEARCH_GATE_GEMINI_COMPATIBLE_SUFFIX}`;
}

/**
 * One JSON-only question. Thinking is turned off (or to the lowest level the model takes) from the table every
 * Gemini caller shares: Gemini 3 and 2.5 are thinking models and hidden thinking is paid out of the same output
 * ceiling as the answer, so a small ceiling can return nothing at all. A model that cannot turn it off is given the
 * room the table names.
 */
export function buildGeminiGateRequestBody(
  candidate: ResearchGateCandidate,
  prompt: string,
  minOutputTokens: number,
): GeminiGateRequestBody {
  const model = geminiGateModel(candidate.modelAlias);
  const thinking = geminiThinkingSetting(RESEARCH_GATE_GEMINI_PROVIDER, model);
  return {
    model,
    messages: [{ role: 'user', content: prompt }],
    stream: false,
    temperature: 0,
    max_tokens: Math.max(candidate.maxTokens, minOutputTokens) + thinking.extraOutputTokens,
    response_format: { type: 'json_object' },
    ...(thinking.reasoningEffort === undefined
      ? {}
      : { reasoning_effort: thinking.reasoningEffort }),
  };
}

/** What a successful Gemini reply says; an unreadable body reads as no text and no tokens. */
export function readGeminiGateReply(data: unknown): GeminiGateReply {
  const parsed = geminiGateReplySchema.safeParse(data);
  if (!parsed.success) {
    return { text: null, promptTokens: 0, billedOutputTokens: 0 };
  }
  const choice = parsed.data.choices?.[0];
  const text = choice?.message?.content?.trim() ?? '';
  const completion = parsed.data.usage?.completion_tokens ?? 0;
  return {
    text: text.length > 0 ? text : null,
    promptTokens: parsed.data.usage?.prompt_tokens ?? 0,
    // Gemini reports hidden thinking only in the total, and bills it as output.
    billedOutputTokens: completion + unreportedOutputTokens(data),
  };
}
