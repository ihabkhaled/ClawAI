import { InstallationKeyStatus } from '../../incidents/enums/incident-stored.enum';

/** Statuses that may still sign (ROTATED only inside its grace period), so what a revocation must end. */
export const REVOCABLE_KEY_STATUSES = [InstallationKeyStatus.ACTIVE, InstallationKeyStatus.ROTATED];

/** Prisma's code for a unique-key refusal. */
export const PRISMA_UNIQUE_VIOLATION = 'P2002';
