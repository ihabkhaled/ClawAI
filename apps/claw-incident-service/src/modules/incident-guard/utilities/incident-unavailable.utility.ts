import { HttpException, type Logger } from '@nestjs/common';
import type { CachedSettingsReader } from '@claw/shared-settings';

import { IncidentErrorCode } from '../../incidents/enums/incident-error-code.enum';
import { incidentException } from '../../incidents/utilities/incident-error.utility';
import { incidentSettingsRegistry } from '../../tunable-settings/settings/incident.settings';
import { jitteredRetryAfter } from './incident-retry-after.utility';

/** The 503 of a store that could not answer, with a bounded, jittered wait. */
export function unavailableException(settings: CachedSettingsReader): HttpException {
  const max = settings.get(incidentSettingsRegistry.settings.retryAfterMaxSeconds);
  return incidentException(IncidentErrorCode.UNAVAILABLE, jitteredRetryAfter(max, max));
}

/** The name only: a driver's message can quote the values of the query. */
export function failureName(error: unknown): string {
  return error instanceof Error ? error.name : 'unknown error';
}

/** Runs work that needs a store. A refusal passes through; any other failure becomes the 503, never an allow. */
export async function orUnavailable<T>(
  work: () => Promise<T>,
  settings: CachedSettingsReader,
  logger: Logger,
  what: string,
): Promise<T> {
  try {
    return await work();
  } catch (error: unknown) {
    if (error instanceof HttpException) throw error;
    logger.error(`${what} failed, refusing: ${failureName(error)}`);
    throw unavailableException(settings);
  }
}
