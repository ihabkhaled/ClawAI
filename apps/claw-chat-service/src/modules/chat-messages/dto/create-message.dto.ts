import { z } from 'zod';
import {
  deepResearchOptionsField,
  deepResearchScopeFields,
  disclosureConsentField,
} from './deep-research-fields.dto';
import {
  MESSAGE_CONTENT_MAX_CHARS,
  MESSAGE_CONTENT_MAX_ERROR,
} from '../constants/message-content.constants';
import { RoutingMode } from '../../../generated/prisma';
import { ResearchMode } from '../../../common/enums/research-mode.enum';
import { DEEP_RESEARCH_FOCUS_MAX_CHARS } from '../constants/deep-research.constants';
import { stripNulBytes } from '../../../common/utilities/postgres-safe-text.utility';
import { attachmentFields } from './attachment-fields.dto';
import { contextSaveFields } from './context-save-fields.dto';
import { pluginFields } from './plugin-fields.dto';
import { quoteFields } from './quote-fields.dto';
import { questionAnswerFields } from './question-answer-fields.dto';
import { requireContentOrAttachments } from '../validators/content-or-attachments.validator';

// Canonical research-mode schema for every chat DTO. Replaces the inline
// OFF/SEARCH_ONLY/SEARCH_THEN_FETCH/SEARCH_FETCH_EXTRACT string union that
// previously coexisted with the NONE/SEARCH/SEARCH_FETCH/SEARCH_EXTRACT
// enum used by the compare DTO — chat-messages.service.ts was comparing
// against BOTH dialects which silently mismatched. ResearchMode (single
// source of truth) is exported from src/common/enums and re-used here.
export const researchModeSchema = z.nativeEnum(ResearchMode);

export const createMessageSchema = z
  .object({
    threadId: z.string().max(255, 'Thread ID must be at most 255 characters'),
    // Stripped BEFORE the length checks so a payload of nothing but NUL bytes is
    // rejected as empty rather than reaching Postgres and 500ing the thread.
    // Empty is allowed when files are attached — see requireContentOrAttachments.
    content: z
      .string()
      .transform(stripNulBytes)
      .pipe(z.string().max(MESSAGE_CONTENT_MAX_CHARS, MESSAGE_CONTENT_MAX_ERROR)),
    clientIntent: z
      .string()
      .max(20000, 'Client intent must be at most 20000 characters')
      .optional(),
    routingMode: z.nativeEnum(RoutingMode).optional(),
    provider: z.string().max(50, 'Provider must be at most 50 characters').optional(),
    model: z.string().max(255, 'Model must be at most 255 characters').optional(),
    modelDisplayName: z
      .string()
      .max(255, 'Model display name must be at most 255 characters')
      .optional(),
    ...attachmentFields,
    ...quoteFields,
    ...questionAnswerFields,
    ...contextSaveFields,
    ...pluginFields,
    // File id of a drawn PNG mask for an image edit; needs an attached image.
    maskFileId: z
      .string()
      .min(1)
      .max(255, 'Mask file ID must be at most 255 characters')
      .optional(),
    researchMode: researchModeSchema.optional(),
    researchProviderId: z.string().max(64, 'Research provider id too long').optional(),
    // The user saw the price of one Deep research job above their monthly count and agreed (ADR-307).
    confirmedPaid: z.boolean().optional(),
    // Believed only together with confirmedPaid, and only when it equals the price research-service served.
    // A UUID the page makes once per send: a network retry carries the same one and gets the same job and messages.
    clientRequestId: z.string().uuid().optional(),
    confirmedPriceMicroUsd: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
    // Buy this one job with a budget instead of the monthly count (ADR-311); shape only, auth-service checks the range.
    budgetMicroUsd: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
    deepResearchOptions: deepResearchOptionsField,
    ...deepResearchScopeFields,
    // The smaller report the user chose, before the job started, when the full one did not fit their allowance (N1).
    smallerReport: z.boolean().optional(),
    // What the user wants the study to concentrate on (the optional focus box); steers the plan, never the rules.
    focus: z.string().trim().min(1).max(DEEP_RESEARCH_FOCUS_MAX_CHARS).optional(),
    disclosureConsent: disclosureConsentField,
  })
  .superRefine(requireContentOrAttachments());

export type CreateMessageDto = z.infer<typeof createMessageSchema>;
// Re-export the enum value-type for downstream consumers. Phase 2 will
// migrate every `import { ResearchMode } from '.../dto/create-message.dto'`
// to import directly from `src/common/enums/research-mode.enum` so the
// type-vs-value distinction collapses too.
export { ResearchMode };
