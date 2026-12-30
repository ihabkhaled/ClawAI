import { randomUUID } from 'node:crypto';
import {
  MESSAGE_BLOCKS_VERSION,
  QUESTION_BLOCK_MAX_CHARS,
  QUESTION_OPTION_LETTERS,
  QUESTION_RECOMMENDED_MARK,
  QUESTIONS_BLOCK_KIND,
  TEXT_BLOCK_KIND,
} from '../constants/question-set.constants';
import { type ModelQuestionSet, modelQuestionSetSchema } from '../dto/question-set-model.dto';
import type {
  MessageBlocks,
  Question,
  QuestionFence,
  QuestionOffer,
  QuestionsBlock,
} from '../types/question-set.types';
import { splitQuestionFence } from './question-fence.utility';

function readModelSet(body: string): ModelQuestionSet | null {
  if (body.length > QUESTION_BLOCK_MAX_CHARS) return null;
  try {
    const parsed = modelQuestionSetSchema.safeParse(JSON.parse(body));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Server ids, the live caps, and at most one recommended option per question. */
function toQuestions(set: ModelQuestionSet, offer: QuestionOffer): Question[] {
  return set.questions.slice(0, offer.maxQuestions).map((question, questionIndex) => {
    const id = `q${String(questionIndex + 1)}`;
    const options = question.options.slice(0, offer.maxOptions);
    const recommended = options.findIndex((option) => option.recommended === true);
    return {
      id,
      ...(question.header === undefined ? {} : { header: question.header }),
      question: question.question,
      options: options.map((option, optionIndex) => ({
        id: `${id}o${String(optionIndex + 1)}`,
        label: option.label,
        ...(option.description === undefined ? {} : { description: option.description }),
        ...(optionIndex === recommended ? { recommended: true } : {}),
      })),
      allowOther: question.allowOther !== false,
      multi: question.multi === true,
    };
  });
}

/** The questions as readable Markdown: what copy, export, read aloud, history and an old tab see. */
export function questionsToPlainText(questions: readonly Question[]): string {
  return questions
    .map((question, index) => {
      const header = question.header === undefined ? '' : `${question.header}: `;
      const options = question.options.map((option, optionIndex) => {
        const mark = option.recommended === true ? ` ${QUESTION_RECOMMENDED_MARK}` : '';
        const detail = option.description === undefined ? '' : ` - ${option.description}`;
        return `   - ${QUESTION_OPTION_LETTERS.charAt(optionIndex)}) ${option.label}${mark}${detail}`;
      });
      return [`${String(index + 1)}. ${header}${question.question}`, ...options].join('\n');
    })
    .join('\n');
}

function toBlocks(intro: string, block: QuestionsBlock): MessageBlocks {
  return {
    v: MESSAGE_BLOCKS_VERSION,
    items: [
      ...(intro === '' ? [] : [{ id: 'b1', kind: TEXT_BLOCK_KIND, markdown: intro } as const]),
      block,
    ],
  };
}

function introOf(fence: QuestionFence): string {
  return [fence.before, fence.after].filter((part) => part !== '').join('\n\n');
}

/**
 * An answer that ends with a question block, turned into readable text plus the `metadata.blocks` part. Null
 * when there is no block or it cannot be read: the answer then stays exactly as the model wrote it.
 */
export function shapeQuestionAnswer(
  content: string,
  offer: QuestionOffer,
): { content: string; blocks: MessageBlocks } | null {
  const fence = splitQuestionFence(content);
  const set = fence === null ? null : readModelSet(fence.body);
  if (fence === null || set === null) return null;
  const items = toQuestions(set, offer);
  const intro = introOf(fence);
  const block: QuestionsBlock = {
    id: 'b2',
    kind: QUESTIONS_BLOCK_KIND,
    setId: `qs_${randomUUID()}`,
    status: 'open',
    items,
    limits: { otherMaxChars: offer.otherMaxChars },
  };
  const text = [intro, questionsToPlainText(items)].filter((part) => part !== '').join('\n\n');
  return { content: text, blocks: toBlocks(intro, block) };
}
