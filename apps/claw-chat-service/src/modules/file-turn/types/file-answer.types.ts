import type { FileFormat } from '@claw/shared-types';

import type { AnswerWord } from '../enums/answer-word.enum';

/** A short answer read word by word. Every word of it was known. */
export type ShortAnswer = {
  words: ReadonlySet<AnswerWord>;
  /** The file types it names, in order. */
  formats: FileFormat[];
  /** The positions it names: "2", "the second one". 1-based. */
  positions: number[];
};
