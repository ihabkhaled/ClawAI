import { DIRECTION_MARKS, EMBEDDED_RUN } from '../constants/text.constants';

/**
 * `pdftotext` wraps a run against the line's direction (a number in an Arabic line) in invisible marks
 * and puts the space that follows the run in front of it: `رقم  4821مدفوعة`. The space goes back and
 * the marks go away, so the text can be read, searched and copied.
 */
export function readingOrder(text: string): string {
  return text.replaceAll(EMBEDDED_RUN, '$2$1').replaceAll(DIRECTION_MARKS, '');
}
