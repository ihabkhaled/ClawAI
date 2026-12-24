import { type Prisma } from '../../../generated/prisma';
import { FileManageKind } from '../enums/file-manage-kind.enum';

/** How each kind a user can name is recognised from the stored MIME type. */
export const FILE_MANAGE_KIND_WHERE: Record<FileManageKind, Prisma.FileWhereInput> = {
  [FileManageKind.IMAGE]: { mimeType: { startsWith: 'image/' } },
  [FileManageKind.AUDIO]: { mimeType: { startsWith: 'audio/' } },
  [FileManageKind.VIDEO]: { mimeType: { startsWith: 'video/' } },
  [FileManageKind.PDF]: { mimeType: 'application/pdf' },
  [FileManageKind.ARCHIVE]: {
    mimeType: {
      in: [
        'application/zip',
        'application/x-zip-compressed',
        'application/x-7z-compressed',
        'application/vnd.rar',
        'application/x-rar-compressed',
        'application/x-tar',
        'application/gzip',
        'application/x-bzip2',
        'application/x-xz',
      ],
    },
  },
};
