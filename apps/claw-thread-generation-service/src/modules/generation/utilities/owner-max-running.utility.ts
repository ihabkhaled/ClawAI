import type { CachedSettingsReader } from '@claw/shared-settings';

import { threadGenerationSettingsRegistry } from '../../tunable-settings/settings/thread-generation.settings';
import { GENERATION_OWNER_CAP_CEILING } from '../constants/generation.constants';

/**
 * Jobs one owner may have running at once: the registry setting `thread-generation.ownerMaxRunning`, never
 * above half a replica's job slots (`GENERATION_OWNER_CAP_CEILING`), so a setting can never exceed what the
 * replica prefetch supports. The dispatch query and the claim both call this once per statement, so they
 * read the same reader and agree. A lowered value defers new claims only; it never touches a running job.
 */
export function effectiveOwnerMaxRunning(reader: CachedSettingsReader): number {
  const configured = reader.get(threadGenerationSettingsRegistry.settings.ownerMaxRunning);
  return Math.min(configured, GENERATION_OWNER_CAP_CEILING);
}
