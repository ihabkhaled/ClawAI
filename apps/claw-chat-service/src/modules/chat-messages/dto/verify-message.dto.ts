import { z } from 'zod';
import {
  MESSAGE_CONTENT_MAX_CHARS,
  MESSAGE_CONTENT_MAX_ERROR,
} from '../constants/message-content.constants';
import { advancedModelSelectionFields } from './advanced-model-selection-fields.dto';
import { attachmentFields } from './attachment-fields.dto';
import { contextPackFields } from './context-pack-fields.dto';
import { pluginFields } from './plugin-fields.dto';
import { deepResearchFields } from './deep-research-fields.dto';
import { researchFields } from './research-fields.dto';
import { requireContentOrAttachments } from '../validators/content-or-attachments.validator';

export const verifyMessageSchema = z
  .object({
    // Empty is allowed when files are attached — see requireContentOrAttachments.
    content: z.string().max(MESSAGE_CONTENT_MAX_CHARS, MESSAGE_CONTENT_MAX_ERROR),
    threadId: z.string().max(255).optional(),
    maxRevisions: z.number().int().min(0).max(3).default(1),
    ...advancedModelSelectionFields,
    ...researchFields,

    ...deepResearchFields,
    ...contextPackFields,
    ...pluginFields,
    ...attachmentFields,
  })
  .superRefine(requireContentOrAttachments());

export type VerifyMessageDto = z.infer<typeof verifyMessageSchema>;
