import { type ModelCostSeedEntry } from '../types/model-cost-seed.types';
import { type ModelCostSeedToolRateFill } from '../types/model-cost-seed-tool-rates.types';
import { MODEL_COST_SEED_ENTRIES } from './model-cost-seed.constants';

/**
 * Seed v22: the price of one provider-run web search and of one provider-run code execution, as per-call rates on
 * each chat model's row. Public list prices, read 2026-12-24 from the provider-tools research
 * (.clawai-lab/research/provider-tools):
 * - ANTHROPIC `web_search`: $10 per 1,000 searches, a failed search is not billed (vendor-anthropic.md 2.1).
 * - OPENAI `web_search`: $10 per 1,000 calls plus content tokens at the model rate (vendor-openai.md).
 * - GROK `web_search`: $5 per 1,000 calls (vendor-xai-groq.md).
 * - GEMINI Google Search grounding on Gemini 3 and later: $14 per 1,000 requests after 5,000 free a month shared
 *   across those models (vendor-google.md). The free allowance is ignored, so a user is never under-charged.
 *   Gemini 2.x grounding is billed per prompt at another price and is left unpriced, which means it is not sent.
 * Code execution has its own column (`codeRunPerUnitMicroUsd`), apart from plugin tool turns and from search:
 * - ANTHROPIC: free when a 20260209-or-later web search or fetch is in the same request (the chat service then charges
 *   nothing), otherwise $0.05 per container hour with a 5-minute minimum = 50,000 / 12 = 4,166.67, rounded up to 4,167
 *   micro-USD per use; the monthly free hours are ignored (vendor-anthropic.md 2.3 and 11).
 * - OPENAI: the 1 GB container, $0.03 per 20-minute session = 30,000 micro-USD per container session. The notes
 *   conflict on a 5-minute minimum, so the full session is held and settled (vendor-openai.md 7).
 * - GROK: code_execution $5 per 1,000 calls = 5,000 micro-USD (vendor-xai-groq.md, server-side tools).
 * - GEMINI: a tool with no runtime fee, billed at token rates = a KNOWN zero, stored as 0 (vendor-google.md 11). Zero
 *   is a price; a row with no code rate at all is unpriced and the tool is not sent.
 * An unpriced tool is never sent.
 */
const SEARCH_CALL_MICRO_USD: Readonly<Record<string, number>> = {
  ANTHROPIC: 10_000,
  OPENAI: 10_000,
  GROK: 5_000,
  GEMINI: 14_000,
};

// invariant(wire): a name that marks a model which does not answer chat turns, so it gets no search price.
const NOT_A_CHAT_MODEL_PATTERN =
  /image|imagine|tts|transcribe|whisper|audio|realtime|embed|veo|lyria|omni|banana|dall-e|moderation|computer-use/iu;

const CODE_RUN_MICRO_USD: Readonly<Record<string, number>> = {
  ANTHROPIC: 4_167,
  OPENAI: 30_000,
  GROK: 5_000,
  GEMINI: 0,
};

const OPENAI_SEARCH_MODEL_PATTERN = /^(gpt-[56]|o3|o4)/iu;

// invariant(provider-limit): Google bills search per query from this model generation
const GEMINI_SEARCH_MIN_MAJOR_VERSION = 3;

function hasPerUnitRate(entry: ModelCostSeedEntry): boolean {
  return (
    (entry.imagePerUnitMicroUsd ?? null) !== null ||
    (entry.audioPerUnitMicroUsd ?? null) !== null ||
    (entry.ttsPerCharacterMicroUsd ?? null) !== null ||
    (entry.videoPerUnitMicroUsd ?? null) !== null
  );
}

function searchesWithThisModel(entry: ModelCostSeedEntry): boolean {
  const key = entry.modelKey;
  if (hasPerUnitRate(entry) || NOT_A_CHAT_MODEL_PATTERN.test(key)) return false;
  switch (entry.provider) {
    case 'ANTHROPIC':
      return key.startsWith('claude-');
    case 'OPENAI':
      return OPENAI_SEARCH_MODEL_PATTERN.test(key);
    case 'GROK':
      return key.startsWith('grok-');
    case 'GEMINI':
      return (
        Number.parseInt(/^gemini-(\d+)/u.exec(key)?.[1] ?? '0', 10) >=
        GEMINI_SEARCH_MIN_MAJOR_VERSION
      );
    default:
      return false;
  }
}

/** One search-rate and code-rate fill for every seeded chat model of the four vendors that run their own search. */
export function buildToolRateFills(
  entries: readonly ModelCostSeedEntry[],
): readonly ModelCostSeedToolRateFill[] {
  return entries.filter(searchesWithThisModel).map((entry) => ({
    provider: entry.provider,
    modelKey: entry.modelKey,
    searchCallPerUnitMicroUsd: SEARCH_CALL_MICRO_USD[entry.provider] ?? 0,
    codeRunPerUnitMicroUsd: CODE_RUN_MICRO_USD[entry.provider] ?? 0,
  }));
}

export const MODEL_COST_TOOL_RATE_FILLS_V22: readonly ModelCostSeedToolRateFill[] = Object.freeze(
  buildToolRateFills(MODEL_COST_SEED_ENTRIES),
);
