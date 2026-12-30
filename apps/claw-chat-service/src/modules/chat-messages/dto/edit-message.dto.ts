import { z } from 'zod';
import {
  MESSAGE_CONTENT_MAX_CHARS,
  MESSAGE_CONTENT_MAX_ERROR,
} from '../constants/message-content.constants';

import { stripNulBytes } from '../../../common/utilities/postgres-safe-text.utility';
import { contextSaveFields } from './context-save-fields.dto';
import { disclosureConsentField } from './deep-research-fields.dto';

/**
 * The replacement text for a user message that is being edited and re-run.
 *
 * Same shape and same limits as the create path on purpose: an edited prompt is
 * a prompt, and a message that could be sent must remain editable to anything
 * that could equally have been sent.
 */
export const editMessageSchema = z.object({
  // Stripped BEFORE the length checks, so a payload of nothing but NUL bytes is
  // rejected as empty rather than reaching Postgres.
  content: z
    .string()
    .transform(stripNulBytes)
    .pipe(
      z
        .string()
        .min(1, 'Content must not be empty')
        .max(MESSAGE_CONTENT_MAX_CHARS, MESSAGE_CONTENT_MAX_ERROR),
    ),
  // The re-run honours the save mode the user picks now (ADR-168).
  ...contextSaveFields,
  // Editing a Deep research question starts a new job, so its new text needs its own consent.
  disclosureConsent: disclosureConsentField,
});

export type EditMessageDto = z.infer<typeof editMessageSchema>;
