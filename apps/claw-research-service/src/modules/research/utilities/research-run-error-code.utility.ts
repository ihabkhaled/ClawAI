import {
  RESEARCH_RUN_ERROR_MESSAGE_KEY_PREFIX,
  RESEARCH_RUN_ERROR_RULES,
} from '../constants/research-run-error.constants';
import { ResearchRunErrorCode } from '../enums/research-run-error-code.enum';

/** The stable code of a run's SAFE error text (never pass stored text here: pass what `safeFailureText` returned). */
export function researchRunErrorCodeOf(safeMessage: string): ResearchRunErrorCode {
  return (
    RESEARCH_RUN_ERROR_RULES.find(([pattern]) => pattern.test(safeMessage))?.[1] ??
    ResearchRunErrorCode.UNKNOWN
  );
}

/** `research.runError.<CODE>`: the key a client translates in the user's language. */
export function researchRunErrorMessageKeyOf(code: ResearchRunErrorCode): string {
  return `${RESEARCH_RUN_ERROR_MESSAGE_KEY_PREFIX}${code}`;
}
