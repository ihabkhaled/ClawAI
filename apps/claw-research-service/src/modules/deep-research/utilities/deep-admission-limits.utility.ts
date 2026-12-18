import type { CachedSettingsReader } from '@claw/shared-settings';

import { readResearchSetting } from '../../tunable-settings/utilities/research-tunables.utility';
import { researchSettingsRegistry } from '../../tunable-settings/settings/research.settings';
import type { DeepAdmissionLimits } from '../types/deep-admission.types';

const { settings } = researchSettingsRegistry;

/** One reading of every admission key. A missing reader or a failing one serves the registry default. */
export function readDeepAdmissionLimits(
  reader: CachedSettingsReader | undefined,
): DeepAdmissionLimits {
  return {
    standard: {
      maxQueries: readResearchSetting(reader, settings.standardMaxQueries),
      maxPages: readResearchSetting(reader, settings.discoveryStandardMaxPages),
      maxMinutes: readResearchSetting(reader, settings.standardMaxMinutes),
    },
    large: {
      maxQueries: readResearchSetting(reader, settings.largeMaxQueries),
      maxPages: readResearchSetting(reader, settings.discoveryLargeMaxPages),
      maxMinutes: readResearchSetting(reader, settings.largeMaxMinutes),
    },
    defaults: {
      maxQueries: readResearchSetting(reader, settings.defaultMaxQueries),
      maxPages: readResearchSetting(reader, settings.defaultMaxPages),
      maxMinutes: readResearchSetting(reader, settings.defaultMaxMinutes),
    },
    startsPerUserPerDay: readResearchSetting(reader, settings.startsPerUserPerDay),
    queuePlacesReservedForPaid: readResearchSetting(reader, settings.queuePlacesReservedForPaid),
    freeJobPriorityAfterMinutes: readResearchSetting(reader, settings.freeJobPriorityAfterMinutes),
    retentionDays: readResearchSetting(reader, settings.retentionDays),
    allowanceTimeoutMs: readResearchSetting(reader, settings.allowanceTimeoutMs),
    settlementRetrySeconds: readResearchSetting(reader, settings.settlementRetrySeconds),
    settlementBatch: readResearchSetting(reader, settings.settlementBatch),
    admissionStaleSeconds: readResearchSetting(reader, settings.admissionStaleSeconds),
    pendingWaitMs: readResearchSetting(reader, settings.pendingWaitMs),
  };
}

/** The registry defaults, read from the definitions (never copied): used when no registry is wired. */
export const DEFAULT_DEEP_ADMISSION_LIMITS: Readonly<DeepAdmissionLimits> =
  readDeepAdmissionLimits(undefined);
