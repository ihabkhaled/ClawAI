import {
  CLAIM_MODEL_DATA_CLOSE,
  CLAIM_MODEL_DATA_OPEN,
  CLAIM_MODEL_PROPOSE_SYSTEM,
  CLAIM_MODEL_QUESTION_MAX_CHARS,
  CLAIM_MODEL_STRIP_PATTERN,
  CLAIM_MODEL_VERIFY_SYSTEM,
} from '../constants/claim-model.constants';
import { TEXT_WHITESPACE_PATTERN } from '../constants/text.constants';
import type { ModelCheckPair, ModelPrompt, ModelSentence } from '../types/claim-model.types';

/** One line with no angle bracket or control character: it cannot imitate a marker or a new line. */
export function promptLine(text: string): string {
  return text
    .replaceAll(CLAIM_MODEL_STRIP_PATTERN, ' ')
    .replaceAll(TEXT_WHITESPACE_PATTERN, ' ')
    .trim();
}

/** Web text and the question go ONLY between these markers; the system text is fixed. */
export function dataBlock(lines: readonly string[], nonce: string): string {
  return [`${CLAIM_MODEL_DATA_OPEN}${nonce}`, ...lines, `${CLAIM_MODEL_DATA_CLOSE}${nonce}`].join(
    '\n',
  );
}

export function proposePrompt(
  question: string,
  sentences: readonly ModelSentence[],
  nonce: string,
): ModelPrompt {
  return {
    system: CLAIM_MODEL_PROPOSE_SYSTEM,
    user: dataBlock(
      [
        `Question: ${promptLine(question.slice(0, CLAIM_MODEL_QUESTION_MAX_CHARS))}`,
        ...sentences.map(
          (sentence) => `${sentence.id} (source ${sentence.source}): ${promptLine(sentence.text)}`,
        ),
      ],
      nonce,
    ),
  };
}

/**
 * The second look: only the two sentences of each pair, with no source, no
 * question and not the first answer, last pair first and each pair turned round.
 */
export function verifyPrompt(pairs: readonly ModelCheckPair[], nonce: string): ModelPrompt {
  return {
    system: CLAIM_MODEL_VERIFY_SYSTEM,
    user: dataBlock(
      [...pairs]
        .reverse()
        .flatMap((pair) => [
          `${pair.id}`,
          `  first: ${promptLine(pair.right.text)}`,
          `  second: ${promptLine(pair.left.text)}`,
        ]),
      nonce,
    ),
  };
}
