import type { ArchiveResultCode } from '@claw/shared-types';

/** The strings for an archive result and for a failed generated file, one set per locale. */
export type ArchiveLocaleTranslation = {
  results: Record<ArchiveResultCode, string>;
  encryptedNote: string;
  weakEncryptionNote: string;
  noPasswordNote: string;
  skippedNote: string;
  reasonNote: string;
  fileFailures: {
    STORAGE_TIMEOUT: string;
    STORAGE_FAILED: string;
    CONVERSION_FAILURE: string;
  };
};

/** `metadata.archiveResult` of an assistant message, with the files it delivered (ADR-312). */
export type ArchiveResultData = {
  code: ArchiveResultCode;
  reasonCode: string | null;
  sourceName: string;
  outputName: string;
  encrypted: boolean;
  weakEncryption: boolean;
  /** Made from a locked archive, and opens for everybody. */
  lostLock: boolean;
  fileCount: number;
  skippedCount: number;
  skippedPaths: string[];
  fileIds: string[];
};

export type ArchiveResultNoticeProps = {
  result: ArchiveResultData;
};
