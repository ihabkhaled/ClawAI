import { FileGenerationKind, FileGenerationStatus } from '../../../generated/prisma';

/** Statuses of a job a worker is holding. */
export const RUNNING_STATUSES: FileGenerationStatus[] = [
  FileGenerationStatus.STARTING,
  FileGenerationStatus.GENERATING_CONTENT,
  FileGenerationStatus.CONVERTING,
  FileGenerationStatus.FINALIZING,
];

export const RETRYABLE_STATUSES: FileGenerationStatus[] = [
  FileGenerationStatus.FAILED,
  FileGenerationStatus.TIMED_OUT,
  FileGenerationStatus.CANCELLED,
];

export const FINISHED_STATUSES: FileGenerationStatus[] = [
  FileGenerationStatus.COMPLETED,
  ...RETRYABLE_STATUSES,
];

/**
 * Jobs that wait on a model for minutes have their own slots, so two long translations never hold up
 * everybody's files.
 */
export const RENDER_KINDS: FileGenerationKind[] = [
  FileGenerationKind.DOCUMENT,
  FileGenerationKind.NICHE,
  FileGenerationKind.VISUAL,
  FileGenerationKind.PROJECT,
];
export const TRANSLATION_KINDS: FileGenerationKind[] = [FileGenerationKind.TRANSLATION];

/** The allowance counted for a generated file (auth-service PlanFeatureKey) when the caller named none. */
export const FILE_ALLOWANCE_FEATURE = 'FILE_GENERATION';

/** What a caller may hold a file under: written by AI, or only laid out or converted. */
export const FILE_ALLOWANCE_FEATURES = [FILE_ALLOWANCE_FEATURE, 'FILE_TRANSFORM'] as const;

/** Injection token of the output check run before a file is reported as done. */
export const FILE_OUTPUT_VERIFIER = 'FILE_OUTPUT_VERIFIER';
