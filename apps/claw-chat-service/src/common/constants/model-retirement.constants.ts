import type { ModelRetirement } from '../types/model-retirement.types';

/**
 * Models Ollama Cloud retired, or has announced it will retire, and the model a
 * stored or requested choice moves to. Dates are Ollama's own `retirement_on`
 * (POST https://ollama.com/api/show) or its lifecycle page
 * (docs.ollama.com/cloud/model-lifecycle), read 2026-12-30. From that moment a
 * request naming the old model is answered by the successor; before it, the old
 * model is still dialled as picked. A successor is never a dearer cost class.
 *
 * A new retirement is one row here plus the data migrations listed in
 * docs/11-runbooks/vendor-shutdowns.md.
 */
const OLLAMA_2027_01 = '2027-01-07T00:00:00-08:00';
const OLLAMA_2026_09 = '2026-09-25T00:00:00-07:00';

const retirement = (model: string, successor: string, retiresAt: string): ModelRetirement => ({
  model,
  successor,
  retiresAtMs: Date.parse(retiresAt),
});

export const OLLAMA_MODEL_RETIREMENTS: ReadonlyArray<ModelRetirement> = [
  retirement('glm-5.2', 'glm-5.4', OLLAMA_2027_01),
  retirement('kimi-k2.7-code', 'glm-5.4', OLLAMA_2027_01),
  retirement('kimi-k2.6', 'glm-5.4', OLLAMA_2027_01),
  retirement('muse-spark-open', 'glm-5.4', OLLAMA_2027_01),
  retirement('deepseek-v4-pro', 'deepseek-v4.1-flash', OLLAMA_2027_01),
  retirement('deepseek-v4-pro:0813', 'deepseek-v4.1-flash', OLLAMA_2027_01),
  retirement('deepseek-v4-pro:preview', 'deepseek-v4.1-flash', OLLAMA_2027_01),
  retirement('deepseek-v4-flash', 'deepseek-v4.1-flash', OLLAMA_2026_09),
  retirement('deepseek-v4-flash:0731', 'deepseek-v4.1-flash', OLLAMA_2026_09),
  retirement('deepseek-v4-flash:preview', 'deepseek-v4.1-flash', OLLAMA_2026_09),
  retirement('qwen3.5:397b', 'glm-5.3', OLLAMA_2026_09),
  retirement('glm-5.1', 'glm-5.4', OLLAMA_2026_09),
  // Gone from Ollama's model list before this table existed (not on the lifecycle page).
  retirement('minimax-m2.7', 'minimax-m3', OLLAMA_2026_09),
  retirement('mistral-large-3:675b', 'mistral-large-4', OLLAMA_2026_09),
  retirement('nemotron-3-nano:30b', 'nemotron-3.5-super', OLLAMA_2026_09),
];

/** The names the hosted Ollama connector goes by. A local runtime is `local-ollama` and is never moved. */
export const RETIREMENT_PROVIDERS: ReadonlySet<string> = new Set(['OLLAMA', 'OLLAMA_CLOUD']);

/** `glm-5.2:cloud` and `glm-5.2-cloud` are the same hosted model as `glm-5.2`. */
export const RETIREMENT_CLOUD_SUFFIXES: ReadonlyArray<string> = [':cloud', '-cloud'];

/** Request fields that name a model together with its provider. */
export const RETIREMENT_PAIR_FIELDS: ReadonlyArray<readonly [string, string]> = [
  ['provider', 'model'],
  ['preferredProvider', 'preferredModel'],
  ['requestedProvider', 'requestedModel'],
  ['targetProvider', 'targetModel'],
];

/**
 * Fields carried exactly as sent: a tool's output is hashed by its receipt, so
 * changing one byte inside it would refuse the result.
 */
export const RETIREMENT_OPAQUE_FIELDS: ReadonlySet<string> = new Set(['structured']);

/** Request fields that hold `PROVIDER:model`, alone or in a list. */
export const RETIREMENT_JOINED_FIELDS: ReadonlySet<string> = new Set([
  'judgeModel',
  'criticModel',
  'models',
]);

// invariant(wire): deeper than any request DTO that names a model.
export const RETIREMENT_MAX_DEPTH = 6;
