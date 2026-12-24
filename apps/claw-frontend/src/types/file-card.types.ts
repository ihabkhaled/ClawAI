import type { FileWatchProblem } from '@/enums/file-watch-problem.enum';
import type {
  FileGeneration,
  FileGenerationEventPayload,
  UseFileDownloadResult,
  UseFileGenerationBubbleResult,
} from '@/types/file-generation.types';

/** The values beside an error code: a reason, a limit, the file it is about. */
export type FileErrorParams = Readonly<Record<string, string | number>>;

/** What a file generation may also carry once the new engines report it. */
export type FileCardGeneration = FileGeneration & {
  errorParams?: FileErrorParams | null;
  lossNotes?: readonly string[] | null;
  /** Notes and checks the renderer reported; read through `fileResultNotes`, never as it is. */
  resultInfo?: unknown;
};

export type FileWatchHandlers = {
  onGeneration: (generation: FileCardGeneration) => void;
  onEvent: (payload: FileGenerationEventPayload) => void;
  onProblem: (problem: FileWatchProblem) => void;
};

export type FileGenerationListenerResult = {
  generation: FileCardGeneration | null;
  problem: FileWatchProblem | null;
};

export type UseFileDownloadStateResult = UseFileDownloadResult & {
  /** The path the server answered 410 Gone for; a rebuild makes a new one. */
  expiredPath: string | null;
};

export type UseFileCardResult = UseFileGenerationBubbleResult & {
  generation: FileCardGeneration | null;
  problem: FileWatchProblem | null;
  isRetrying: boolean;
  /** `errorCode` of the last retry or rebuild that the server refused; '' when it gave none. */
  actionErrorCode: string | null;
  /** The numbers behind that refusal: how much of an allowance is used. */
  actionErrorParams: FileErrorParams | null;
  retry: () => void;
  checkAgain: () => void;
};

export type FileErrorCardProps = {
  status: string;
  detail: string;
  isRetrying: boolean;
  /** What a check found, as finished sentences. */
  notes?: readonly string[];
  /** Absent for a refusal that would only be refused again. */
  onRetry?: () => void;
};

export type FileStalledStateProps = {
  message: string;
  onCheckAgain?: () => void;
};

export type FileCompletedCardExtras = {
  mimeType?: string;
  lossNotes?: readonly string[] | null;
  /** Finished sentences to show under the file. */
  notes?: readonly string[];
};

export type FileExpiredCardExtras = {
  errorText?: string | null;
  canRebuild?: boolean;
};

/** All six forms in every locale, so the dictionaries keep the same keys. */
export type FilePluralForms = Record<Intl.LDMLPluralRule, string>;
