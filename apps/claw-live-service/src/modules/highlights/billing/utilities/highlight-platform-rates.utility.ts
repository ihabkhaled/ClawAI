import type { HighlightPlatformModelRef, HighlightPolicySettings } from '@claw/shared-types';

import type {
  HighlightModelRate,
  HighlightPlatformRates,
} from '../../contracts/types/highlight-pricing.types';
import type { HighlightRateLookup } from '../types/highlight-platform-estimate.types';

/**
 * The first model of each platform chain the platform lines use, priced. An absent chain, an
 * unreachable price list or a price that is not the model's own is `null`: the step is then priced at
 * the lead pick's rate, never as free. The estimate and the charge read the chains through this one
 * function, so the figure a user approves is the figure a charge is held to.
 */
export async function highlightPlatformRatesOf(
  chains: HighlightPolicySettings['platformModelChains'],
  rateFor: HighlightRateLookup,
): Promise<HighlightPlatformRates> {
  const { text, vision, speech, speechClip } = chains;
  const [textRate, visionRate, speechRate] = await Promise.all([
    firstRate(text, rateFor),
    firstRate(vision, rateFor),
    firstRate(speechClip ?? speech, rateFor),
  ]);
  return { text: textRate, vision: visionRate, speech: speechRate };
}

async function firstRate(
  chain: readonly HighlightPlatformModelRef[] | undefined,
  rateFor: HighlightRateLookup,
): Promise<HighlightModelRate | null> {
  const first = chain?.[0];
  if (first === undefined) return null;
  const rate = await rateFor(first.connector, first.model);
  return rate?.isPriced === true && !rate.isFallbackRate ? rate : null;
}
