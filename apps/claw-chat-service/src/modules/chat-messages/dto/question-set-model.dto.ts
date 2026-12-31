import { z } from 'zod';
import { stripNulBytes } from '../../../common/utilities/postgres-safe-text.utility';
import {
  QUESTION_BIDI_CONTROL_PATTERN,
  QUESTION_HEADER_MAX_CHARS,
  QUESTION_MIN_OPTIONS,
  QUESTION_OPTION_DESCRIPTION_MAX_CHARS,
  QUESTION_OPTION_LABEL_MAX_CHARS,
  QUESTION_TEXT_MAX_CHARS,
} from '../constants/question-set.constants';

/**
 * What the MODEL wrote inside the question block. Untrusted: strings are cut to their ceiling, NUL bytes and
 * direction overrides are removed, unknown keys are dropped, and no id is accepted from the model.
 */
const modelText = (maxChars: number): z.ZodType<string> =>
  z
    .string()
    .transform((value) =>
      stripNulBytes(value)
        .replaceAll(QUESTION_BIDI_CONTROL_PATTERN, '')
        .replaceAll(/\s+/gu, ' ')
        .trim()
        .slice(0, maxChars),
    )
    .pipe(z.string().min(1));

const optionSchema = z.union([
  modelText(QUESTION_OPTION_LABEL_MAX_CHARS).transform((label) => ({
    label,
    description: undefined,
    recommended: false,
  })),
  z.object({
    label: modelText(QUESTION_OPTION_LABEL_MAX_CHARS),
    description: modelText(QUESTION_OPTION_DESCRIPTION_MAX_CHARS).optional().catch(undefined),
    recommended: z.boolean().optional().catch(undefined),
  }),
]);

export const modelQuestionSetSchema = z.object({
  questions: z
    .array(
      z.object({
        header: modelText(QUESTION_HEADER_MAX_CHARS).optional().catch(undefined),
        question: modelText(QUESTION_TEXT_MAX_CHARS),
        options: z.array(optionSchema).min(QUESTION_MIN_OPTIONS),
        multi: z.boolean().optional().catch(undefined),
        allowOther: z.boolean().optional().catch(undefined),
      }),
    )
    .min(1),
});

export type ModelQuestionSet = z.infer<typeof modelQuestionSetSchema>;
