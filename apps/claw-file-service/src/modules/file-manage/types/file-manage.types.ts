import { type File } from '../../../generated/prisma';
import { type FileManageKind } from '../enums/file-manage-kind.enum';
import {
  type FileManageDeleteStatus,
  type FileManageResultStatus,
} from '../enums/file-manage-status.enum';

/** A row as search reads it: never its bytes or text. */
export type FileManageRow = Pick<File, 'id' | 'filename' | 'mimeType' | 'sizeBytes' | 'createdAt'>;

export type FileManageCriteria = {
  userId: string;
  query?: string;
  kind?: FileManageKind;
  createdAfter?: Date;
  createdBefore?: Date;
};

export type FileManageItem = {
  fileId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
};

export type FileManageDeleteItem = FileManageItem & {
  /** Files extracted from this one (archives); they are deleted with it. */
  extractedFiles: number;
};

export type FileManageSearchResult = {
  items: FileManageItem[];
  /** More files match than are listed. */
  hasMore: boolean;
};

export type FileManageDeletePreview =
  | {
      status: FileManageDeleteStatus.NEEDS_CONFIRM;
      items: FileManageDeleteItem[];
      confirmationToken: string;
      expiresInSeconds: number;
    }
  | { status: FileManageDeleteStatus.CHOOSE; items: FileManageItem[]; hasMore: boolean }
  | { status: FileManageDeleteStatus.NOT_FOUND };

export type FileManageDeleteResult = {
  status: FileManageResultStatus;
  deleted: Array<{ fileId: string; filename: string }>;
  /** Listed but already gone when the user confirmed. */
  alreadyGone: string[];
  failed: Array<{ fileId: string; filename: string }>;
};

/** What a confirmation token stands for; kept in Redis, single use. */
export type PendingFileDelete = {
  userId: string;
  fileIds: string[];
};
