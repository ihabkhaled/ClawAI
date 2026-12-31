import { type FileCondition } from '../../files/types/file-columns.types';
import { FileManageKind } from '../enums/file-manage-kind.enum';

/** How each kind a user can name is recognised from the stored MIME type. */
export const FILE_MANAGE_KIND_WHERE: Record<FileManageKind, FileCondition> = {
  [FileManageKind.IMAGE]: (file) => file.mimeType.like('image/%'),
  [FileManageKind.AUDIO]: (file) => file.mimeType.like('audio/%'),
  [FileManageKind.VIDEO]: (file) => file.mimeType.like('video/%'),
  [FileManageKind.PDF]: (file) => file.mimeType.eq('application/pdf'),
  [FileManageKind.ARCHIVE]: (file) =>
    file.mimeType.in([
      'application/zip',
      'application/x-zip-compressed',
      'application/x-7z-compressed',
      'application/vnd.rar',
      'application/x-rar-compressed',
      'application/x-tar',
      'application/gzip',
      'application/x-bzip2',
      'application/x-xz',
    ]),
};
