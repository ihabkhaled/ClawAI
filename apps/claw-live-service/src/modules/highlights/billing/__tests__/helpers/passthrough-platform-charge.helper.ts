import { HighlightChargeOutcomeKind } from '../../../contracts/enums/highlight-charge-outcome-kind.enum';
import type { HighlightPlatformChargePort } from '../../../contracts/ports/highlight-platform-charge.port';

/** A platform charge port that runs the work and charges nothing: for a spec that is not about money. */
export function passthroughPlatformCharge(): HighlightPlatformChargePort {
  return {
    run: async (_call, work) => {
      const done = await work();
      return {
        kind: HighlightChargeOutcomeKind.COMPLETED,
        value: done.value,
        chargedMicroUsd: 0n,
      } as never;
    },
  };
}
