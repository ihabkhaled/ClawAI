import { isCodingAgentOrigin } from '../../chat-threads/utilities/thread-origin.utility';
import type { ThreadOrigin } from '../../../generated/prisma';
import { QUESTION_FENCE_LANGUAGE } from '../constants/question-set.constants';
import type { QuestionOffer } from '../types/question-set.types';
import { isGenerationProvider, isMediaProvider } from './generation-provider.utility';

/**
 * Whether this turn may ask questions: a normal web chat answered by a text model. Coding-agent threads have
 * their own question tool; a picture, sound, video or file turn has no words to ask with; the fan-out modes
 * never call this.
 */
export function mayOfferQuestions(turn: {
  enabled: boolean;
  origin: ThreadOrigin | undefined;
  provider: string;
  isFileWork: boolean;
}): boolean {
  return (
    turn.enabled &&
    turn.origin !== undefined &&
    !isCodingAgentOrigin(turn.origin) &&
    !turn.isFileWork &&
    !isGenerationProvider(turn.provider) &&
    !isMediaProvider(turn.provider)
  );
}

/** The hidden note that tells the model the format. Constant for a setting value, so it stays cacheable. */
export function buildQuestionsInstruction(offer: QuestionOffer): string {
  const example = JSON.stringify({
    questions: [
      {
        header: 'Language',
        question: 'Which language should I use?',
        options: [
          {
            label: 'TypeScript',
            description: 'Matches the rest of the project',
            recommended: true,
          },
          { label: 'Python' },
        ],
        multi: false,
      },
    ],
  });
  return [
    'ASKING THE USER TO CHOOSE:',
    'Only when a choice really changes the result and you cannot go on without it, end your reply with one block in exactly this form. Otherwise just answer.',
    `\`\`\`${QUESTION_FENCE_LANGUAGE}\n${example}\n\`\`\``,
    `At most ${String(offer.maxQuestions)} questions, 2 to ${String(offer.maxOptions)} options each, at most one option marked recommended.`,
    'Write one short sentence before the block and nothing after it. Use the language of the user. The user can also type their own answer.',
  ].join('\n');
}

/** The hidden note as system-prompt parts: none when the turn was not offered the format. */
export function questionNotes(offer: QuestionOffer | undefined, prefix = ''): string[] {
  return offer === undefined ? [] : [`${prefix}${buildQuestionsInstruction(offer)}`];
}
