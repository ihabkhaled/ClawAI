import { DeepResearchAvailability } from '../enums/deep-research-availability.enum';
import type { DeepJobSettings } from '../types/deep-research.types';

/** The three-state reading of the two stored flags: `enabled` = everyone, else `adminPreview` = admins only. */
export function availabilityOf(
  settings: Pick<DeepJobSettings, 'enabled' | 'adminPreview'>,
): DeepResearchAvailability {
  if (settings.enabled) {
    return DeepResearchAvailability.EVERYONE;
  }
  return settings.adminPreview ? DeepResearchAvailability.ADMINS : DeepResearchAvailability.OFF;
}

/** The two stored flags for a chosen state. `enabled` stays true only for "Everyone", so an old reader fails closed. */
export function flagsOf(availability: DeepResearchAvailability): {
  enabled: boolean;
  adminPreview: boolean;
} {
  return {
    enabled: availability === DeepResearchAvailability.EVERYONE,
    adminPreview: availability === DeepResearchAvailability.ADMINS,
  };
}

/** True when this person may use the feature under the current state. `isAdmin` is what auth-service said. */
export function mayUseWhileSwitch(
  settings: Pick<DeepJobSettings, 'enabled' | 'adminPreview'>,
  isAdmin: boolean,
): boolean {
  return settings.enabled || (settings.adminPreview && isAdmin);
}

/**
 * True when a worker last reported in no longer ago than `toleranceMs`. A worker that never reported is not alive.
 */
export function workerAliveOf(seenAt: Date | null, now: Date, toleranceMs: number): boolean {
  return seenAt !== null && now.getTime() - seenAt.getTime() <= toleranceMs;
}
