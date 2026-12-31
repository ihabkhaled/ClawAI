import type { File } from '../../../generated/prisma';
import { columnsWithout } from '../../../infrastructure/database/prisma/columns-without.utility';

/** A row without its stored bytes. */
export const FILE_ROW_COLUMNS = columnsWithout<File, 'content'>('File', ['content']);

/** Metadata alone: neither the stored bytes nor the text. */
export const FILE_METADATA_COLUMNS = columnsWithout<File, 'content' | 'extractedText'>('File', [
  'content',
  'extractedText',
]);
