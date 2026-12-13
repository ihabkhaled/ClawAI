import { platformModelApiStyleFor } from '@claw/shared-types';

import type { PlatformModelChain, PlatformModelChange } from '../types/platform-model-choice.types';

/** Fields whose request style is not the one the connector takes. */
export function platformStyleMismatches(chains: readonly PlatformModelChain[]): string[] {
  return chains.flatMap((chain) =>
    chain.next.flatMap((entry, index) => {
      const style = platformModelApiStyleFor(entry.connector);
      // A connector with no style cannot be dialled: that is the catalog check's refusal.
      return style === null || String(style) === entry.style
        ? []
        : [`${chain.path}.${String(index)}.style`];
    }),
  );
}

/**
 * The entries that are new or changed. The model is the identity (connector and id, per chain), so a
 * reorder is no change, and neither is a corrected style.
 */
export function platformModelChanges(chains: readonly PlatformModelChain[]): PlatformModelChange[] {
  return chains.flatMap((chain) =>
    chain.next.flatMap((entry, index) =>
      chain.saved.some(
        (saved) => saved.connector === entry.connector && saved.model === entry.model,
      )
        ? []
        : [
            {
              field: `${chain.path}.${String(index)}`,
              needsVision: chain.needsVision,
              ...(chain.needsAudio === true ? { needsAudio: true } : {}),
              entry,
            },
          ],
    ),
  );
}
