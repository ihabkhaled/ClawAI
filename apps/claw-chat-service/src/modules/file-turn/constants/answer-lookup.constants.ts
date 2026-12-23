import { answerText } from '../utilities/answer-text.utility';
import {
  ANSWER_VOCABULARY,
  FORMAT_FRAME_WORDS,
  ORDINAL_WORDS,
  SPOKEN_FORMATS,
} from './file-confirm.constants';

/** The word lists of file-confirm, spelled the way `answerText` leaves a message. */
export const ANSWER_LOOKUP = {
  vocabulary: new Map([...ANSWER_VOCABULARY].map(([word, value]) => [answerText(word), value])),
  formats: new Map([...SPOKEN_FORMATS].map(([word, value]) => [answerText(word), value])),
  ordinals: new Map([...ORDINAL_WORDS].map(([word, value]) => [answerText(word), value])),
  frame: new Set([...FORMAT_FRAME_WORDS].map((word) => answerText(word))),
};

export const LONGEST_ANSWER_WORD = Math.max(
  ...Object.values(ANSWER_LOOKUP).flatMap((words) => [...words.keys()].map((word) => word.length)),
);
