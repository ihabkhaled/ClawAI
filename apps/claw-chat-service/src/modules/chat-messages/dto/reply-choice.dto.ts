import { z } from 'zod';

export const replyChoiceSchema = z.object({ messageId: z.string().min(1).max(64) }).strict();

export type ReplyChoiceDto = z.infer<typeof replyChoiceSchema>;
