import {
  FILE_GENERATION_PREPARING_LABEL_KEY,
  FILE_GENERATION_STATUS_LABEL_KEYS,
} from '@/constants/ui-text-label.constants';
import { FileGenerationStatus } from '@/enums';
import type { FileGeneration } from '@/types/file-generation.types';
import type { TranslateFunction } from '@/types/i18n.types';

export function getFileStatusLabel(
  status: FileGeneration['status'] | undefined,
  t: TranslateFunction,
): string {
  if (status === undefined || !Object.hasOwn(FILE_GENERATION_STATUS_LABEL_KEYS, status)) {
    return t(FILE_GENERATION_PREPARING_LABEL_KEY);
  }
  return t(FILE_GENERATION_STATUS_LABEL_KEYS[status]);
}

export function isTerminalFileStatus(status: FileGenerationStatus): boolean {
  return [
    FileGenerationStatus.COMPLETED,
    FileGenerationStatus.FAILED,
    FileGenerationStatus.TIMED_OUT,
    FileGenerationStatus.CANCELLED,
  ].includes(status);
}

export function formatFileSizeLabel(bytes: number): string {
  if (bytes < 1024) {
    return `${String(bytes)} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function isInProgressFileStatus(status: FileGenerationStatus): boolean {
  return [
    FileGenerationStatus.QUEUED,
    FileGenerationStatus.STARTING,
    FileGenerationStatus.GENERATING_CONTENT,
    FileGenerationStatus.CONVERTING,
    FileGenerationStatus.FINALIZING,
  ].includes(status);
}
