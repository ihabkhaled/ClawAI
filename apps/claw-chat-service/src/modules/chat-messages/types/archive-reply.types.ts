import type { ArchiveResultCode } from '@claw/shared-types';

/**
 * The sentences of one language for what an archive request came to (ADR-312). A language that has no
 * different wording for one file, an archive and many files uses `results.DELIVERED` for all three.
 * Placeholders: {source} {names} {count} {files} {reason}.
 */
export type ArchiveReplyTemplates = {
  results: Readonly<Record<ArchiveResultCode, string>>;
  deliveredMany?: string;
  deliveredArchive?: string;
  deliveredFile?: string;
  /** "1 file" and "{count} files": only for a language whose sentences above carry {files}. */
  fileOne?: string;
  fileMany?: string;
  encryptedNote: string;
  weakEncryptionNote: string;
  noPasswordNote: string;
  skippedNote: string;
  /** Our own trouble: the account's permissions could not be read, so the answer is no. */
  permissionsUnread: string;
};
