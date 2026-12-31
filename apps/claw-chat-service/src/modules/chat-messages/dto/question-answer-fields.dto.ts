import { z } from 'zod';
import { stripNulBytes } from '../../../common/utilities/postgres-safe-text.utility';
import {
  QUESTION_HARD_MAX,
  QUESTION_ID_MAX_CHARS,
  QUESTION_OPTION_HARD_MAX,
  QUESTION_OTHER_HARD_MAX,
} from '../constants/question-set.constants';

/**
 * The user's answers to a `questions` block. Ids only for choices: the labels the model reads are taken from
 * the stored set, so a client cannot put other words behind an option.
 */
const freeText = z
  .string()
  .transform((value) => stripNulBytes(value).trim())
  .pipe(z.string().max(QUESTION_OTHER_HARD_MAX));

const questionId = z.string().min(1).max(QUESTION_ID_MAX_CHARS);

export const questionAnswersSchema = z
  .object({
    sourceMessageId: z.string().min(1).max(255),
    answers: z
      .array(
        z
          .object({
            questionId,
            optionIds: z.array(questionId).max(QUESTION_OPTION_HARD_MAX).default([]),
            otherText: freeText.optional(),
          })
          .strict(),
      )
      .max(QUESTION_HARD_MAX)
      .default([]),
    /** One typed or spoken note for all the questions together. */
    note: freeText.optional(),
  })
  .strict();

export const questionAnswerFields = {
  questionAnswers: questionAnswersSchema.optional(),
};

export type QuestionAnswersInput = z.infer<typeof questionAnswersSchema>;
