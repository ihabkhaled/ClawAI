import { z } from 'zod';
import {
  ARCHIVE_OPERATION_MAX_PASSWORDS,
  ArchiveOperationAction,
  ArchiveOutputFormat,
  ArchiveOutputProtection,
} from '@claw/shared-types';
import { ARCHIVE_PASSWORD_INPUT_MAX_CHARS } from '../constants/archive-operation.constants';
import { fileSlotSchema } from './file-slot.dto';

// invariant(security): the most ids one request may name; `file.archive.looseMaxFiles` cannot exceed it.
const MAX_NAMED_FILES = 50;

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
  /** UNLOCK also says which files are inside. */
  withFiles: z.boolean().optional(),
  /** EXTRACT hands back only these files of the archive. */
  only: z.array(z.string().min(1).max(100)).min(1).max(MAX_NAMED_FILES).optional(),
  /** The daily slot of EXTRACT and REPACKAGE. Null: an input of a later counted step. */
  reservation: fileSlotSchema.nullable().optional(),
});

export type ArchiveOperationDto = z.infer<typeof archiveOperationSchema>;
