import { z } from 'zod';

import { HIGHLIGHT_PATH_ID_PATTERN } from '../../contracts/constants/highlight-storage.constants';
import { HIGHLIGHT_ADMIN_NOTE_MAX_CHARS } from '../constants/highlight-admin.constants';

export const highlightAdminUserIdSchema = z.string().regex(HIGHLIGHT_PATH_ID_PATTERN);

export const highlightPolicyUpdateBodySchema = z.strictObject({
  /** The version the editor started from. A stale value is a 409. */
  baseVersion: z.number().int().min(1),
  /** Validated against highlightPolicySchema by the service, so the errors name the fields. */
  config: z.record(z.string(), z.unknown()),
  note: z.string().trim().min(1).max(HIGHLIGHT_ADMIN_NOTE_MAX_CHARS).optional(),
});

export const highlightPolicyRollbackBodySchema = z.strictObject({
  version: z.number().int().min(1),
});
