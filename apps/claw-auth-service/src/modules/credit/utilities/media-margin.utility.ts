import { type ModelCostRates, PaygSurface } from '@claw/shared-types';

import { MEDIA_MARGIN_BPS_DENOMINATOR } from '../constants/credit-media-margin.constants';
import { type MediaMarginCall } from '../types/credit-media-margin.types';

/**
 * The media margin, in ONE place (setting `auth.mediaMarginBps`, owner decision 2026-12-24).
 *
 * Nobody else adds a margin to a picture, a song or a second of video: not image-service, not
 * chat-service, not a price form. Every service sends counted units and auth prices them here. The
 * hold is sized with `ratesWithMediaMargin`, the settlement and every quote with
 * `chargeWithMediaMargin`; both round UP, so a hold is never smaller than the charge it covers.
 *
 * Whole micro-dollars only: bigint arithmetic, no float.
 */

/**
 * Pictures (IMAGE), filmed video (VIDEO) and music, which image-service meters as one `imageUnits` item on
 * the speech surface. Chat text, voice, transcription and tool calls carry no margin.
 */
export function isMediaMarginCall(call: MediaMarginCall): boolean {
  return (
    call.surface === PaygSurface.IMAGE ||
    call.surface === PaygSurface.VIDEO ||
    (call.imageUnits ?? 0) > 0 ||
    (call.videoSeconds ?? 0) > 0
  );
}

/** The vendor cost plus the margin, rounded up to a whole micro-dollar. A bad margin adds nothing. */
export function chargeWithMediaMargin(vendorMicroUsd: bigint, marginBps: number): bigint {
  const vendor = vendorMicroUsd < 0n ? 0n : vendorMicroUsd;
  if (!Number.isSafeInteger(marginBps) || marginBps <= 0) {
    return vendor;
  }
  const scaled = vendor * (MEDIA_MARGIN_BPS_DENOMINATOR + BigInt(marginBps));
  return (scaled + MEDIA_MARGIN_BPS_DENOMINATOR - 1n) / MEDIA_MARGIN_BPS_DENOMINATOR;
}

function scaleRate(rate: number | null | undefined, marginBps: number): number | null | undefined {
  return rate === null || rate === undefined
    ? rate
    : Number(chargeWithMediaMargin(BigInt(rate), marginBps));
}

/**
 * The same rate card with every money field raised by the margin (rounded up). Used to SIZE the hold, so
 * the hold covers what `chargeWithMediaMargin` will charge. Token thresholds and versions are not money
 * and are left alone.
 */
export function ratesWithMediaMargin(rates: ModelCostRates, marginBps: number): ModelCostRates {
  if (!Number.isSafeInteger(marginBps) || marginBps <= 0) {
    return rates;
  }
  return {
    ...rates,
    inputPerMillionMicroUsd: scaleRate(rates.inputPerMillionMicroUsd, marginBps) ?? null,
    outputPerMillionMicroUsd: scaleRate(rates.outputPerMillionMicroUsd, marginBps) ?? null,
    cachedInputPerMillionMicroUsd:
      scaleRate(rates.cachedInputPerMillionMicroUsd, marginBps) ?? null,
    audioInputPerMillionMicroUsd: scaleRate(rates.audioInputPerMillionMicroUsd, marginBps),
    cachedAudioInputPerMillionMicroUsd: scaleRate(
      rates.cachedAudioInputPerMillionMicroUsd,
      marginBps,
    ),
    cacheWritePerMillionMicroUsd: scaleRate(rates.cacheWritePerMillionMicroUsd, marginBps) ?? null,
    reasoningPerMillionMicroUsd: scaleRate(rates.reasoningPerMillionMicroUsd, marginBps) ?? null,
    imagePerUnitMicroUsd: scaleRate(rates.imagePerUnitMicroUsd, marginBps) ?? null,
    audioPerUnitMicroUsd: scaleRate(rates.audioPerUnitMicroUsd, marginBps) ?? null,
    videoPerUnitMicroUsd: scaleRate(rates.videoPerUnitMicroUsd, marginBps) ?? null,
    toolCallPerUnitMicroUsd: scaleRate(rates.toolCallPerUnitMicroUsd, marginBps) ?? null,
    searchCallPerUnitMicroUsd: scaleRate(rates.searchCallPerUnitMicroUsd, marginBps) ?? null,
    ttsPerCharacterMicroUsd: scaleRate(rates.ttsPerCharacterMicroUsd, marginBps) ?? null,
    longContextInputPerMillionMicroUsd: scaleRate(
      rates.longContextInputPerMillionMicroUsd,
      marginBps,
    ),
    longContextCachedInputPerMillionMicroUsd: scaleRate(
      rates.longContextCachedInputPerMillionMicroUsd,
      marginBps,
    ),
    longContextOutputPerMillionMicroUsd: scaleRate(
      rates.longContextOutputPerMillionMicroUsd,
      marginBps,
    ),
  };
}
