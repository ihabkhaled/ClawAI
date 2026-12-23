import { z } from 'zod';

/** The click on a delete card: true deletes what the card lists, false keeps it. */
export const answerFileDeleteSchema = z.object({ confirm: z.boolean() }).strict();

export type AnswerFileDeleteDto = z.infer<typeof answerFileDeleteSchema>;
