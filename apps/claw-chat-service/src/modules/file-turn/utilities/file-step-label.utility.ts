import type { ConfirmationLocale } from '../../chat-messages/types/save-to-context.types';
import { FILE_STEP_LABELS } from '../constants/file-step-labels.constants';
import type { FileStepName } from '../enums/file-step-name.enum';

export function fileStepLabel(step: FileStepName, locale: ConfirmationLocale): string {
  const labels: Record<FileStepName, string> = Reflect.get(FILE_STEP_LABELS, locale);
  return Reflect.get(labels, step);
}
