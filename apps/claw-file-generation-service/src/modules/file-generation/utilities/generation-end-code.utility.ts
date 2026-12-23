import { FileGenerationStatus } from '../../../generated/prisma';

/**
 * How a finished job that was not delivered ended, for the hold it leaves behind: the error code it stored, else the
 * word for the status. auth-service decides from it whether the model tokens of the try are given back (ADR-319), and
 * keeps them for a code it does not know, so a job with no code costs the user what it always did.
 */
export function generationEndCode(generation: {
  status: FileGenerationStatus;
  errorCode: string | null;
}): string | undefined {
  if (generation.status === FileGenerationStatus.CANCELLED) {
    return 'CANCELLED';
  }
  if (generation.errorCode !== null) {
    return generation.errorCode;
  }
  return generation.status === FileGenerationStatus.TIMED_OUT ? 'TIMEOUT' : undefined;
}
