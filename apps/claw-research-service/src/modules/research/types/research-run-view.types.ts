import type { ResearchRun } from '../../../generated/prisma';
import type { ResearchRunErrorCode } from '../enums/research-run-error-code.enum';

/**
 * A run as the browser reads it: `errorMessage` is always fixed text, and a failed run also carries the
 * stable `errorCode` and the `errorMessageKey` to translate. Both are absent on a run with no error.
 */
export type ResearchRunView = ResearchRun & {
  errorCode?: ResearchRunErrorCode;
  errorMessageKey?: string;
};
