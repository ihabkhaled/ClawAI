import { z } from 'zod';
import {
  ARCHIVE_OPERATION_MAX_PASSWORDS,
  ArchiveOperationAction,
  ArchiveOutputFormat,
  ArchiveOutputProtection,
} from '@claw/shared-types';
import { ARCHIVE_PASSWORD_INPUT_MAX_CHARS } from '../constants/archive-operation.constants';

// Internal, service token only (chat-service). Passwords are never logged: the request logger logs
// method and path, and Zod's messages never echo a value.
export const archiveOperationSchema = z.object({
  userId: z.string().min(1).max(100),
  action: z.enum(ArchiveOperationAction),
  passwords: z
    .array(z.string().min(1).max(ARCHIVE_PASSWORD_INPUT_MAX_CHARS))
    .max(ARCHIVE_OPERATION_MAX_PASSWORDS),
  protection: z.enum(ArchiveOutputProtection),
  outputPassword: z.string().min(1).max(ARCHIVE_PASSWORD_INPUT_MAX_CHARS).optional(),
  format: z.enum(ArchiveOutputFormat).optional(),
  windowsCompatible: z.boolean().optional(),
});

export type ArchiveOperationDto = z.infer<typeof archiveOperationSchema>;
