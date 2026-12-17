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

const pipelineStageSchema = z.object({
  name: z.string().min(1).max(100),
  instruction: z.string().min(1).max(2000),
  model: z.string().min(1).max(255),
  ...researchFields,
});

export const pipelineMessageSchema = z
  .object({
    // Empty is allowed when files are attached — see requireContentOrAttachments.
    content: z.string().max(MESSAGE_CONTENT_MAX_CHARS, MESSAGE_CONTENT_MAX_ERROR),
    threadId: z.string().max(255).optional(),
    template: z
      .enum(['analyze-reason-format', 'code-debug-review', 'draft-critique-revise', 'custom'])
      .default('analyze-reason-format'),
    customStages: z.array(pipelineStageSchema).max(5).optional(),
    ...advancedModelSelectionFields,
    ...researchFields,

    ...deepResearchFields,
    ...attachmentFields,
    ...contextPackFields,
    ...pluginFields,
  })
  .superRefine(requireContentOrAttachments());

export type PipelineMessageDto = z.infer<typeof pipelineMessageSchema>;
