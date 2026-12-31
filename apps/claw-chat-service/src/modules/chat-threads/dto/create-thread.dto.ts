import { z } from 'zod';
import { RoutingMode, ThreadOrigin } from '../../../generated/prisma';
import { repositoryRefSchema } from './repository-ref.dto';

export const createThreadSchema = z.object({
  // A blank title is no title: the thread names itself from its first message.
  title: z
    .string()
    .trim()
    .max(255, 'Title must be at most 255 characters')
    .transform((title) => (title.length === 0 ? undefined : title))
    .optional(),
  routingMode: z.nativeEnum(RoutingMode).optional(),
  systemPrompt: z.string().max(10000, 'System prompt must be at most 10000 characters').optional(),
  temperature: z.number().min(0).max(2).optional(),
  maxTokens: z.number().int().min(1).max(32000).optional(),
  preferredProvider: z
    .string()
    .max(50, 'Preferred provider must be at most 50 characters')
    .optional(),
  preferredModel: z.string().max(255, 'Preferred model must be at most 255 characters').optional(),
  contextPackIds: z.array(z.string().max(255)).max(10, 'Maximum 10 context packs').optional(),
  // Where this conversation is being started from. Omitted means WEB, so every
  // existing caller keeps creating web threads without being changed.
  origin: z.nativeEnum(ThreadOrigin).optional(),
  // ADR-087 — "use relevant previous chats". Omitted means false: a new thread
  // never reads a user's other conversations unless it is asked to.
  useCrossThreadContext: z.boolean().optional(),
  // Integration V2 — per-thread memory + context toggles, same semantics as the
  // update DTO. Omitted keeps the column default (on), so old callers are unchanged.
  useMemory: z.boolean().optional(),
  useContext: z.boolean().optional(),
  // F095 — the repository this conversation belongs to, so a later session can
  // tell whether its workspace is the same project. Omitted means none.
  repositoryRef: repositoryRefSchema.optional(),
});

export type CreateThreadDto = z.infer<typeof createThreadSchema>;
