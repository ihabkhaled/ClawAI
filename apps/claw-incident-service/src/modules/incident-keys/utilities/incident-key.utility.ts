import { InstallationKeyStatus } from '../../incidents/enums/incident-stored.enum';
import type { IncidentKeyView } from '../../incidents/types/incident-key.types';
import { PRISMA_UNIQUE_VIOLATION } from '../constants/incident-keys.constants';
import { IncidentKeyWriteOutcome } from '../enums/incident-key-write-outcome.enum';
import type { IncidentKeyRow, IncidentKeyWriteResult } from '../types/incident-keys.types';

/** Read by shape: the generated client's error class can exist twice in one process. */
export function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === PRISMA_UNIQUE_VIOLATION
  );
}

/** A write that loses a race on a unique column is a CONFLICT answer; any other failure goes on to the caller. */
export async function conflictOnUniqueViolation(
  write: () => Promise<IncidentKeyWriteResult>,
): Promise<IncidentKeyWriteResult> {
  try {
    return await write();
  } catch (error: unknown) {
    if (isUniqueViolation(error)) return { outcome: IncidentKeyWriteOutcome.CONFLICT };
    throw error;
  }
}

/** ACTIVE, or ROTATED while its grace lasts. A rotated key with no grace end never signs. */
export function canSign(key: IncidentKeyRow, now: number): boolean {
  return (
    key.status === InstallationKeyStatus.ACTIVE ||
    (key.status === InstallationKeyStatus.ROTATED &&
      key.graceEndsAt !== null &&
      key.graceEndsAt.getTime() > now)
  );
}

/** No public key and no account id: the owner needs neither to recognise an installation. */
export function toKeyView(key: IncidentKeyRow): IncidentKeyView {
  return {
    id: key.id,
    installationId: key.installationId,
    status: key.status,
    createdAt: key.createdAt.toISOString(),
    revokedAt: key.revokedAt?.toISOString() ?? null,
  };
}
