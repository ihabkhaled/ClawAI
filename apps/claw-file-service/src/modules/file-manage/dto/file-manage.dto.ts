import { z } from 'zod';
import {
  FILE_MANAGE_ID_MAX_CHARS,
  FILE_MANAGE_IDS_HARD_MAX,
  FILE_MANAGE_QUERY_MAX_CHARS,
  FILE_MANAGE_TOKEN_MAX_CHARS,
} from '../constants/file-manage.constants';
import { FileManageKind } from '../enums/file-manage-kind.enum';
import { cleanFileQuery } from '../utilities/file-manage-query.utility';

// Internal, service token only (chat-service). `userId` is the authenticated turn's, never a model's.
const userId = z.string().min(1).max(FILE_MANAGE_ID_MAX_CHARS);
const query = z
  .string()
  .max(FILE_MANAGE_QUERY_MAX_CHARS)
  .transform(cleanFileQuery)
  .pipe(z.string().min(1));

export const fileManageSearchSchema = z.strictObject({
  userId,
  query: query.optional(),
  kind: z.enum(FileManageKind).optional(),
  createdAfter: z.coerce.date().optional(),
  createdBefore: z.coerce.date().optional(),
});

/** Exactly one target: the ids the user picked, or one name. Never "everything" or a kind. */
export const fileManageDeletePreviewSchema = z
  .strictObject({
    userId,
    fileIds: z
      .array(z.string().min(1).max(FILE_MANAGE_ID_MAX_CHARS))
      .min(1)
      .max(FILE_MANAGE_IDS_HARD_MAX)
      .optional(),
    query: query.optional(),
  })
  .refine((body) => (body.fileIds === undefined) !== (body.query === undefined), {
    message: 'Name the files by fileIds or by query, exactly one of the two',
  });

export const fileManageDeleteConfirmSchema = z.strictObject({
  userId,
  confirmationToken: z.string().min(1).max(FILE_MANAGE_TOKEN_MAX_CHARS),
});

export type FileManageSearchDto = z.infer<typeof fileManageSearchSchema>;
export type FileManageDeletePreviewDto = z.infer<typeof fileManageDeletePreviewSchema>;
export type FileManageDeleteConfirmDto = z.infer<typeof fileManageDeleteConfirmSchema>;
