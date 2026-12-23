import { FileOrigin } from '@claw/shared-types';
import { z } from 'zod';

// invariant(security): longest platform name and address hash a row keeps
const MAX_TEXT_LENGTH = 128;

export const fileProvenanceSchema = z.strictObject({
  origin: z.enum(FileOrigin),
  platform: z.string().min(1).max(MAX_TEXT_LENGTH).optional(),
  sourceHash: z.string().min(1).max(MAX_TEXT_LENGTH).optional(),
});
