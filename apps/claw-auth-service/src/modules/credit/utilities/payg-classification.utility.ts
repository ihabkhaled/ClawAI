import { PAYG_EXEMPT_PROVIDERS } from '@claw/shared-constants';
import { type ModelCostRates } from '@claw/shared-types';
import {
  hasUsablePricing,
  isMediaAdapterProvider,
  mediaPriceConnector,
} from '@claw/shared-utilities';

import { PRICE_LIST_PROVIDERS } from '../constants/credit.constants';

import { type PaygRateSnapshot } from '../types/credit.types';

/**
 * One spelling per provider. Ollama cloud reaches this service under two names: `OLLAMA` from chat and `OLLAMA_CLOUD`
 * from the router. Both are the one connector, so every rule below reads the connector's name.
 */
function connectorNameOf(provider: string): string {
  const name = provider.trim().toUpperCase();
  const connector = [...PRICE_LIST_PROVIDERS].find(([, listed]) => listed === name);
  return connector === undefined ? name : connector[0];
}

/**
 * Providers that take no credit hold: the operator's or the user's own hardware, and Ollama cloud.
 *
 * Compared case-insensitively because a provider reaches this function as free
 * text from an HTTP body; `ollama` and `OLLAMA` must not classify differently.
 */
export function isExemptProvider(provider: string): boolean {
  const normalized = connectorNameOf(provider);
  return PAYG_EXEMPT_PROVIDERS.some((exempt) => exempt.toUpperCase() === normalized);
}

/**
 * The provider name the price registry lists this provider's prices under. `OLLAMA` at this service is the Ollama
 * connector (hosted; a local runtime reports `local-ollama` and is never priced), and its published prices live
 * under `OLLAMA_CLOUD`, so the local `OLLAMA` rows of routing stay free.
 */
export function priceListProvider(provider: string): string {
  const name = connectorNameOf(provider);
  const listed = PRICE_LIST_PROVIDERS.get(name);
  if (listed !== undefined) return listed;
  return isMediaAdapterProvider(name) ? mediaPriceConnector(name) : provider;
}

/** True for a provider priced from a published list: a model the list does not name has an unknown cost, never a stand-in. */
export function hasPublishedPriceList(provider: string): boolean {
  return PRICE_LIST_PROVIDERS.has(connectorNameOf(provider));
}

/**
 * True when a call costs the platform nothing, so the plan's monthly money limit never applies to it. An exempt
 * provider with a published price list (Ollama cloud) takes no credit hold but does count toward the limit.
 */
export function isCostFreeProvider(provider: string): boolean {
  return isExemptProvider(provider) && !hasPublishedPriceList(provider);
}

/**
 * The single, load-bearing assertion of this whole feature.
 *
 * `ModelCostService.unpricedSnapshot` answers a LOCAL provider with
 * `isPriced: true` at a rate of zero, because a model on the user's own GPU
 * genuinely costs the platform nothing. If a metered provider ever resolved
 * through that path it would come back priced, at zero, and every request to it
 * would be free — an unbounded liability that looks exactly like a healthy
 * lookup in the logs.
 *
 * So a PAYG provider that answers from the local-compute fallback is treated as
 * UNPRICED (blocked), never as free. This is asserted here rather than trusted
 * of routing-service, because the two services deploy independently and the day
 * someone adds a provider to LOCAL_COST_PROVIDERS is not the day anyone
 * re-reads this file.
 */
export function isUsablePaygRate(rate: PaygRateSnapshot): boolean {
  return rate.isLocalComputeFallback ? false : rate.isPriced && hasUsablePricing(rate.rates);
}

/**
 * `provider ∉ EXEMPT  AND  connectorPolicy(provider) is PAYG`.
 *
 * The rate check is deliberately NOT folded in: an unpriced model on a metered
 * provider must be refused with `PAYG_MODEL_UNPRICED`, which is a different
 * outcome from "this provider is free" and produces different UI. Merging them
 * would turn a launch-blocking pricing gap into a silent giveaway.
 *
 * A provider ABSENT from the policy map falls back to `defaultIsPayg`, which
 * the caller derives from `PAYG_DEFAULT_PROVIDERS`. Absent means connector
 * -service has no row for it — a provider nobody has classified — and for a
 * known paid cloud provider the conservative answer is "metered".
 */
export function isMeteredProvider(
  provider: string,
  policy: Readonly<Record<string, boolean>>,
  defaultIsPayg: boolean,
): boolean {
  if (isExemptProvider(provider)) {
    return false;
  }
  const normalized = connectorNameOf(provider);
  const declared = Object.entries(policy).find(([key]) => key.trim().toUpperCase() === normalized);
  return declared === undefined ? defaultIsPayg : declared[1];
}

/** True when the price row charges per second, image or character, which a token count cannot price. */
export function isPricedPerUnit(rates: ModelCostRates): boolean {
  return [
    rates.imagePerUnitMicroUsd,
    rates.audioPerUnitMicroUsd,
    rates.videoPerUnitMicroUsd,
    rates.ttsPerCharacterMicroUsd,
  ].some((price) => (price ?? 0) > 0);
}
