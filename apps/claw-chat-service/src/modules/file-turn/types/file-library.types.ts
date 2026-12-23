import type { ChatMessage } from '../../../generated/prisma';
import type { FileDeleteStatus } from '../enums/file-delete-status.enum';

export type StoredFileInfo = { filename: string; mimeType: string; sizeBytes: number };

export type FileLibraryItem = StoredFileInfo & { fileId: string; createdAt?: string };

export type FileLibrarySearch = {
  query?: string;
  kind?: string;
  createdAfter?: string;
  createdBefore?: string;
};

export type FileLibrarySearchResult = { items: FileLibraryItem[]; hasMore: boolean };

export type FileDeleteCardItem = {
  fileId: string;
  filename: string;
  sizeBytes: number;
  extractedFiles: number;
};

export type FileDeletePreview =
  | {
      status: 'NEEDS_CONFIRM';
      items: (FileLibraryItem & { extractedFiles: number })[];
      confirmationToken: string;
      expiresInSeconds: number;
    }
  | { status: 'CHOOSE'; items: FileLibraryItem[]; hasMore: boolean }
  | { status: 'NOT_FOUND' };

type NamedFile = { fileId: string; filename: string };

export type FileDeleteResult = {
  status: FileDeleteStatus.DELETED | FileDeleteStatus.PARTIAL | FileDeleteStatus.FAILED;
  deleted: NamedFile[];
  alreadyGone: string[];
  failed: NamedFile[];
};

/** `metadata.fileDelete`. Never holds the confirmation token. */
export type FileDeleteCard = {
  status: FileDeleteStatus;
  items: FileDeleteCardItem[];
  deleted?: NamedFile[];
  failed?: NamedFile[];
};

/** A file-service answer, or null when it could not be reached, or its error code. */
export type FileLibraryAnswer<T> = { ok: true; data: T } | { ok: false; code: string };

/** A delete that waits for a yes: its message, and the id its token is kept under. */
export type OpenDelete = { message: ChatMessage; requestId: string; card: FileDeleteCard };

/** A file of a list the user chooses from. */
export type ListedFile = Pick<StoredFileInfo, 'filename' | 'sizeBytes'> & { createdAt?: string };

/** One thing that may tell two files of one name apart; null when it is not known. */
export type FileDetail = (item: ListedFile) => string | null;
