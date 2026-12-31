import { type FileFormat as ContractFormat, type FileErrorParams } from '@claw/shared-types';

import {
  type FileFormat,
  type FileGenerationKind,
  type FileGenerationStatus,
} from '../../../generated/prisma';
import { type FileAllowanceFeature } from './file-generation-queue.types';
import { type RenderOptions } from './file-render-job.types';
import type { JsonValue } from '../../../common/types/database-json.types';

export type FileGenerationRecord = {
  id: string;
  userId: string;
  threadId: string | null;
  userMessageId: string | null;
  assistantMessageId: string | null;
  prompt: string;
  content: string | null;
  format: FileFormat;
  kind: FileGenerationKind;
  /** `RenderOptions`; never sent to a user. */
  renderOptions: JsonValue;
  filename: string | null;
  title: string | null;
  description: string | null;
  provider: string;
  model: string;
  status: FileGenerationStatus;
  errorCode: string | null;
  errorMessage: string | null;
  errorParams: JsonValue;
  lossNotes: readonly string[];
  /** `RenderInfo`: notes, skipped rows, the project report or the issues of a refused project. */
  resultInfo: JsonValue;
  startedAt: Date | null;
  completedAt: Date | null;
  latencyMs: number | null;
  createdAt: Date;
  updatedAt: Date;
  assets: FileGenerationAssetRecord[];
};

export type FileGenerationAssetRecord = {
  id: string;
  generationId: string;
  storageKey: string;
  url: string;
  downloadUrl: string;
  mimeType: string;
  sizeBytes: number | null;
  expiresAt: Date | null;
  expiredAt: Date | null;
  createdAt: Date;
};

/** What a download needs to send: the bytes and how to name them. */
export type FileAssetDownload = {
  stream: NodeJS.ReadableStream;
  mimeType: string;
  /** ASCII-only, for the plain `filename=` parameter. */
  filename: string;
  /** The real name in any script, for `filename*=` (RFC 5987). */
  unicodeFilename: string;
  sizeBytes: number | null;
};

export type AssetExpiryFields = Pick<FileGenerationAssetRecord, 'expiresAt' | 'expiredAt'>;

export type GenerateFileParams = {
  prompt: string;
  content: string;
  format: FileFormat;
  /** Which renderer; without it the format decides. */
  kind?: FileGenerationKind;
  contentFormat?: ContractFormat;
  sourceFileId?: string;
  targetLanguage?: string;
  project?: RenderOptions['project'];
  provider: string;
  model: string;
  userId: string;
  threadId?: string;
  userMessageId?: string;
  assistantMessageId?: string;
  filename?: string;
  /** The allowance held by the caller; settled here once the file is made or has failed. */
  reservationId?: string;
  reservationFeature?: FileAllowanceFeature;
};

export type StoreFileResponse = {
  fileId: string;
};

export type FileGenerationEventPayload = {
  generationId: string;
  status: string;
  provider?: string;
  model?: string;
  format?: string;
  errorCode?: string | null;
  errorMessage?: string | null;
  errorParams?: FileErrorParams;
  lossNotes?: readonly string[];
  assets?: Array<{
    id: string;
    url: string;
    downloadUrl: string;
    mimeType: string;
    sizeBytes: number | null;
  }>;
};

export type RenderRequestFields = Pick<
  GenerateFileParams,
  'format' | 'kind' | 'contentFormat' | 'sourceFileId' | 'targetLanguage' | 'project'
> & { content: string };

export const TERMINAL_STATUSES = ['COMPLETED', 'FAILED', 'TIMED_OUT', 'CANCELLED'] as const;

/** A row of a user's list: without what the file was made from. */
export type FileGenerationListRow = Omit<FileGenerationRecord, 'content' | 'renderOptions'>;

/** The columns a list never reads. */
export type FileGenerationUnlistedColumn = Exclude<
  keyof FileGenerationRecord,
  keyof FileGenerationListRow
>;

/** What the queue needs to start a job. */
export type QueuedJob = { id: string; kind: FileGenerationKind };

/** An asset as a user sees it: no storage key, so no file-service id leaks. */
export type FileGenerationAssetView = Omit<FileGenerationAssetRecord, 'storageKey'>;

/** A generation as a user sees it. */
export type FileGenerationView = Omit<FileGenerationListRow, 'assets'> & {
  assets: FileGenerationAssetView[];
};

/** What a generated file is called and what it holds (F3c, ADR-109). */
export type FileIdentity = { title: string; description: string | null; filenameBase: string };
