import type {
  FileAction,
  FileEngineId,
  FileErrorCode,
  FileFormat,
  FileLossNote,
  FileOcrReport,
  FileOp,
} from '@claw/shared-types';

/** Body of file-service `POST internal/files/transform`. */
export type FileTransformRequest = {
  userId: string;
  reservation: {
    userMessageId: string;
    operationIndex: number;
    regenerateCounter: number;
    /**
     * A slot taken before this call, for one output format. file-service counts or gives back that
     * one; null: the user is not metered. Absent: file-service takes a slot itself.
     */
    holdId?: string | null;
  };
  action: FileAction;
  engine?: FileEngineId;
  sources: { fileId: string }[];
  texts?: { format: string; content: string; name?: string }[];
  outputFormats: FileFormat[];
  ops: FileOp[];
  outputName?: string;
  locale?: string;
  /** Password values by reference. Never logged. */
  secrets?: Record<string, string>;
};

export type FileTransformOutput = {
  fileId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  format: FileFormat;
};

export type FileTransformMiss = {
  name: string;
  errorCode: FileErrorCode;
  errorParams?: Record<string, string | number>;
};

/** One entry per asked format. Stored unchanged as `metadata.fileTransform.results`. */
export type FileTransformResult =
  | {
      format: FileFormat;
      ok: true;
      outputs: FileTransformOutput[];
      lossNotes: FileLossNote[];
      missed: FileTransformMiss[];
      info?: Record<string, unknown> & { ocr?: Partial<FileOcrReport> };
    }
  | {
      format: FileFormat;
      ok: false;
      errorCode: FileErrorCode;
      errorParams?: Record<string, string | number>;
    };

export type FileTransformCapabilities = {
  engines: FileEngineId[];
  maxFormats: number;
  maxWaitMsPerFormat: number;
};
