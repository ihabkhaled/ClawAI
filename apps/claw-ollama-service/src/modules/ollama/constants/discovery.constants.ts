import type { LibraryBlockKind } from '../types/discovery.types';

export const DISCOVERY_DEFAULT_MAX_RESULTS = 50;
export const DISCOVERY_DEFAULT_TIMEOUT_MS = 15_000;
export const DISCOVERY_DEFAULT_CONCURRENCY = 4;
export const DISCOVERY_STALE_AFTER_DAYS = 30;
export const DISCOVERY_MIN_CONFIDENCE = 0.3;
export const DISCOVERY_AUTO_APPROVE_CONFIDENCE = 0.85;
export const DISCOVERY_RANK_SCORE_WEIGHT_RECENCY = 0.3;
export const DISCOVERY_RANK_SCORE_WEIGHT_FAMILY = 0.4;
export const DISCOVERY_RANK_SCORE_WEIGHT_SIZE = 0.2;
export const DISCOVERY_RANK_SCORE_WEIGHT_CAPABILITY = 0.1;
export const DISCOVERY_SEED_FAMILIES = [
  'qwen3.6',
  'gemma4',
  'qwen3.5',
  'glm-5.1',
  'minimax-m2.7',
  'medgemma1.5',
  'llama3.3',
  'qwen3-coder-next',
  'nemotron-cascade-2',
  'olmo-3.1',
  'lfm2.5-thinking',
  'translategemma',
  'qwen3',
  'qwen2.5-coder',
  'llama3.1',
  'llama3.2',
  'gemma3',
  'phi4',
  'phi4-mini',
  'deepseek-r1',
  'deepseek-coder-v2',
  'mistral',
  'mixtral',
  'devstral',
  'codestral',
  'granite3',
  'smollm2',
  'command-r-plus',
  'qwq',
  'starcoder2',
  'llava',
  'moondream',
  'nomic-embed-text',
  'mxbai-embed-large',
  'meditron',
  'nous-hermes',
  'solar',
  'yi-coder',
];

export const DISCOVERY_DEFAULT_SOURCES = [
  {
    name: 'Ollama Public Library',
    type: 'OLLAMA_LIBRARY' as const,
    baseUrl: 'https://registry.ollama.com',
  },
  {
    name: 'Ollama Registry',
    type: 'OLLAMA_REGISTRY' as const,
    baseUrl: 'https://registry.ollama.com',
  },
];

/**
 * The parts of an ollama.com search-result card that `scanLibraryItems` reads:
 * an anchor whose `href` is `/library/<slug>`, then the first `<h2 …>name</h2>` and
 * the first `<p …>summary</p>` after it. Read by index searches in one pass; the
 * single regular expression this replaced re-scanned the page from every `<a` with
 * nested lazy groups (431 ms on 64,000 characters of `<a `, measured 2026-11-29).
 */
export const LIBRARY_ANCHOR_OPEN = '<a';
export const LIBRARY_HREF_PREFIX = 'href="/library/';
/** A slug ends at the first of these; it must end at the quote. */
export const LIBRARY_SLUG_STOP_CHARACTERS = '":/';
export const LIBRARY_SLUG_QUOTE = '"';
/** What closes an opening tag, and what opens the next tag (the text between has no `<`). */
export const LIBRARY_TAG_END = '>';
export const LIBRARY_TAG_START = '<';
export const LIBRARY_TITLE_OPEN = '<h2';
export const LIBRARY_TITLE_CLOSE = '</h2>';
export const LIBRARY_SUMMARY_OPEN = '<p';
export const LIBRARY_SUMMARY_CLOSE = '</p>';
/** An anchor tag needs one character between `<a` and its `href`. */
export const LIBRARY_ANCHOR_MIN_ATTRIBUTE_GAP = LIBRARY_ANCHOR_OPEN.length + 1;

/** A title needs at least one character of text, a summary may have none. */
export const LIBRARY_TITLE_BLOCK: LibraryBlockKind = {
  open: LIBRARY_TITLE_OPEN,
  close: LIBRARY_TITLE_CLOSE,
  minTextLength: 1,
};
export const LIBRARY_SUMMARY_BLOCK: LibraryBlockKind = {
  open: LIBRARY_SUMMARY_OPEN,
  close: LIBRARY_SUMMARY_CLOSE,
  minTextLength: 0,
};

export const LIBRARY_SIMPLE_HREF_REGEX = /href="\/library\/([^":/]+)"/g;

export const LIBRARY_TAG_REGEX = /\/library\/[^/]+:([a-z0-9][a-z0-9._-]*)/gi;

/** The unit letters a size tag ends in (`7b`, `135m`), either case. */
export const PARAMETER_TAG_UNITS = 'bBmM';

export const LIBRARY_TOP_LISTINGS = 20;
export const LIBRARY_MAX_TAGS_PER_MODEL = 8;
export const ENRICHMENT_CONCURRENCY = 4;

export const PACK_RECOMMENDED_LIMIT = 8;

export const CONFIDENCE_FAMILY_MATCH = 0.7;
export const CONFIDENCE_KEYWORD_BOOST = 0.1;
export const CONFIDENCE_CAPABILITY_BOOST = 0.05;
export const CONFIDENCE_DEFAULT = 0.2;
export const CONFIDENCE_MAX = 1.0;

export const BYTES_PER_PARAM_4BIT = 0.75;

export const PARAM_SIZE_REGEX = /^(\d+(?:\.\d+)?)\s*([bm])$/i;

export const RANK_SCORE_FAMILY_BONUS = 40;
export const RANK_SCORE_CAPABILITY_WEIGHT = 5;
export const RANK_SCORE_SIZE_PENALTY = 15;
export const RANK_SCORE_SIZE_SWEETSPOT_BONUS = 10;
export const RANK_PENALTY_SIZE_THRESHOLD_BYTES = 100_000_000_000n;
export const RANK_SIZE_SWEETSPOT_MIN_BYTES = 3_000_000_000n;
export const RANK_SIZE_SWEETSPOT_MAX_BYTES = 20_000_000_000n;
