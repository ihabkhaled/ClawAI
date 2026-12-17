import { z } from 'zod';
import {
  MESSAGE_CONTENT_MAX_CHARS,
  MESSAGE_CONTENT_MAX_ERROR,
} from '../constants/message-content.constants';
import { attachmentFields } from './attachment-fields.dto';
import { contextPackFields } from './context-pack-fields.dto';
import { pluginFields } from './plugin-fields.dto';
import { deepResearchFields } from './deep-research-fields.dto';
import { researchFields } from './research-fields.dto';
import { requireContentOrAttachments } from '../validators/content-or-attachments.validator';

const escalationStepSchema = z.object({
  provider: z.string().min(1).max(50),
  model: z.string().min(1).max(255),
  qualityThreshold: z.number().min(0).max(1).optional(),
  ...researchFields,
});

export const escalationChainMessageSchema = z
  .object({
    threadId: z.string().max(255).optional(),
    // Empty is allowed when files are attached — see requireContentOrAttachments.
    content: z.string().max(MESSAGE_CONTENT_MAX_CHARS, MESSAGE_CONTENT_MAX_ERROR),
    chain: z.array(escalationStepSchema).min(2).max(5),
    ...deepResearchFields,
    ...attachmentFields,
    ...contextPackFields,
    ...pluginFields,
  })
  .superRefine((data, ctx) => {
    requireContentOrAttachments()(data, ctx);
    const seen = new Set<string>();
    for (const [idx, step] of data.chain.entries()) {
      const key = `${step.provider}:${step.model}`;
      if (seen.has(key)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate step at index ${String(idx)}: ${key}`,
          path: ['chain', idx],
        });
      }
      seen.add(key);
    }
  });

export type EscalationChainMessageDto = z.infer<typeof escalationChainMessageSchema>;
