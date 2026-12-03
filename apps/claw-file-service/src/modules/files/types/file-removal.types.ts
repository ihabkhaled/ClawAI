import { type File } from '../../../generated/prisma';

/** What removing a file needs to know: never its bytes or text. */
export type RemovableFile = Pick<
  File,
  'id' | 'userId' | 'filename' | 'storagePath' | 'sizeBytes' | 'retentionExpiresAt'
>;
