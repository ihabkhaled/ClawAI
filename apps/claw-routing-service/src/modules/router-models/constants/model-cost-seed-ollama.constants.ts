import { type AggregatorCostRow } from '../types/model-cost-seed.types';

/**
 * Ollama cloud's own published prices, seed v24 (REQ-QUOTA-001: cloud use counts toward a plan's monthly money
 * limit). Read 2026-12-24 from https://ollama.com/pricing (price table) and https://ollama.com/api/tags (model
 * names). Micro-USD per million tokens. `deepseek-v4.1-flash` and `deepseek-v4-pro` are cheaper off peak; the
 * registry has no time of day, so the PEAK price is listed. A tag variant carries its family's price.
 *
 * Listed under `OLLAMA_CLOUD`, never `OLLAMA` (a local runtime, which stays free). A cloud model that is not
 * here stays unpriced: its cost is recorded as unknown and it is never charged a stand-in rate. That includes
 * `clef` and `clef-2`, whose published row has no output price.
 *
 * [provider, modelKey, input, output, cachedInput, cacheWrite]
 */
export const OLLAMA_CLOUD_COST_ROWS: readonly AggregatorCostRow[] = [
  ['OLLAMA_CLOUD', 'beam', 125_000, 400_000, 15_000, null],
  ['OLLAMA_CLOUD', 'deepseek-v4.1-flash', 300_000, 1_200_000, 6_000, null],
  ['OLLAMA_CLOUD', 'deepseek-v4.1-flash:1017', 300_000, 1_200_000, 6_000, null],
  ['OLLAMA_CLOUD', 'deepseek-v4.1-flash:1214', 300_000, 1_200_000, 6_000, null],
  ['OLLAMA_CLOUD', 'deepseek-v4-pro', 1_320_000, 3_960_000, 44_000, null],
  ['OLLAMA_CLOUD', 'deepseek-v4-pro:0813', 1_320_000, 3_960_000, 44_000, null],
  ['OLLAMA_CLOUD', 'ergo', 1_100_000, 3_300_000, 33_000, null],
  ['OLLAMA_CLOUD', 'gemma4', 140_000, 400_000, 50_000, null],
  ['OLLAMA_CLOUD', 'gemma4:31b', 140_000, 400_000, 50_000, null],
  ['OLLAMA_CLOUD', 'glm-5.4', 1_400_000, 4_400_000, 260_000, null],
  ['OLLAMA_CLOUD', 'glm-5.3', 1_400_000, 4_400_000, 260_000, null],
  ['OLLAMA_CLOUD', 'glm-5.3-flash', 150_000, 500_000, 30_000, null],
  ['OLLAMA_CLOUD', 'glm-5.2', 1_400_000, 4_400_000, 260_000, null],
  ['OLLAMA_CLOUD', 'gpt-oss:120b', 150_000, 600_000, 14_000, null],
  ['OLLAMA_CLOUD', 'gpt-oss:20b', 70_000, 300_000, 35_000, null],
  ['OLLAMA_CLOUD', 'hy4', 834_000, 2_501_000, 42_000, null],
  ['OLLAMA_CLOUD', 'inkling-2-small', 300_000, 1_000_000, 30_000, null],
  ['OLLAMA_CLOUD', 'kimi-k3.1-pro', 2_000_000, 10_000_000, 200_000, null],
  ['OLLAMA_CLOUD', 'kimi-k3', 3_000_000, 15_000_000, 300_000, null],
  ['OLLAMA_CLOUD', 'kimi-k2.7-code', 950_000, 4_000_000, 190_000, null],
  ['OLLAMA_CLOUD', 'kimi-k2.6', 950_000, 4_000_000, 160_000, null],
  ['OLLAMA_CLOUD', 'mimo-v2.6-flash', 140_000, 280_000, 2_800, null],
  ['OLLAMA_CLOUD', 'mimo-v2.6-pro', 435_000, 870_000, 3_600, null],
  ['OLLAMA_CLOUD', 'minimax-m3.1-flash', 150_000, 600_000, 15_000, null],
  ['OLLAMA_CLOUD', 'minimax-m3', 600_000, 2_400_000, 120_000, null],
  ['OLLAMA_CLOUD', 'mistral-large-4', 700_000, 2_100_000, 70_000, null],
  ['OLLAMA_CLOUD', 'muse-spark-open', 1_250_000, 4_250_000, 150_000, null],
  ['OLLAMA_CLOUD', 'nemotron-3.5-super', 190_000, 630_000, 25_000, null],
  ['OLLAMA_CLOUD', 'nemotron-3-super', 15_000, 600_000, 15_000, null],
  ['OLLAMA_CLOUD', 'nemotron-3-ultra', 100_000, 3_000_000, 100_000, null],
];
