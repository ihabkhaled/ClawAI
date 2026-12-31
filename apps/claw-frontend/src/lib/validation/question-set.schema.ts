import { z } from 'zod';

import { MessageBlockKind } from '@/enums/message-block-kind.enum';

const questionOptionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  description: z.string().optional(),
  recommended: z.boolean().optional(),
});

/** The `questions` block chat-service stores in `metadata.blocks`. */
export const questionsBlockSchema = z.object({
  kind: z.literal(MessageBlockKind.QUESTIONS),
  setId: z.string().min(1),
  items: z
    .array(
      z.object({
        id: z.string().min(1),
        header: z.string().optional(),
        question: z.string().min(1),
        options: z.array(questionOptionSchema).min(1),
        allowOther: z.boolean(),
        multi: z.boolean(),
      }),
    )
    .min(1),
  limits: z.object({ otherMaxChars: z.number().int().positive() }),
});

export const textBlockSchema = z.object({
  kind: z.literal(MessageBlockKind.TEXT),
  markdown: z.string(),
});

export const messageBlocksSchema = z.object({
  blocks: z.object({ items: z.array(z.unknown()) }),
});
