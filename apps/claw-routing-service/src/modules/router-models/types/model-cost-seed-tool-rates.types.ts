/**
 * Per-call vendor-tool rates to add where the active price has none, whoever wrote that price (administrator
 * overrides included), in micro-USD: the price of ONE web search a provider runs for the model, and the price of
 * ONE code execution (Gemini's is a known zero: tokens only). A rate the row already names (zero included) is left alone.
 */
export type ModelCostSeedToolRateFill = {
  provider: string;
  modelKey: string;
  searchCallPerUnitMicroUsd: number;
  codeRunPerUnitMicroUsd: number;
};
