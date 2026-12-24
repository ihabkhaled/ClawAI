import { type ModelCostRates, PaygSurface } from '@claw/shared-types';

import { type TokenCallShape } from '../types/credit-token-call.types';

/** Surfaces that are priced by a counted artifact, never by tokens. */
const UNIT_SURFACES: ReadonlySet<string> = new Set([
  PaygSurface.IMAGE,
  PaygSurface.VIDEO,
  PaygSurface.TTS,
  PaygSurface.TRANSCRIPTION,
  PaygSurface.TRANSCRIPTION_READ,
]);

/**
 * True for a call that burns tokens against a rate card that has NO token price (a per-picture, per-second or
 * per-character row set only for those). `calculateCostMicroUsd` would price those tokens at 0, so such a call
 * is refused as unpriced instead: a model is never free because the admin filled in the wrong kind of price.
 */
export function usesTokensWithoutTokenPrice(call: TokenCallShape, rates: ModelCostRates): boolean {
  if (rates.inputPerMillionMicroUsd !== null && rates.outputPerMillionMicroUsd !== null) {
    return false;
  }
  if (call.tokens <= 0 || UNIT_SURFACES.has(call.surface ?? '')) {
    return false;
  }
  const units =
    (call.imageUnits ?? 0) +
    (call.audioSeconds ?? 0) +
    (call.ttsCharacters ?? 0) +
    (call.videoSeconds ?? 0);
  return units <= 0;
}

/**
 * True when the vendor ran code but the rate card carries no code-run price. A rate of 0 is a known zero (Gemini
 * runs code free) and is priced; only an absent or null rate is unknown, and an unknown price is never free.
 */
export function codeRunsWithoutRate(codeRuns: number, rates: ModelCostRates): boolean {
  return codeRuns > 0 && (rates.codeRunPerUnitMicroUsd ?? null) === null;
}
