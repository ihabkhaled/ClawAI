import type { FileDeleteStatus } from '@/enums/file-delete-status.enum';
import type { FileSendChannel } from '@/enums/file-send-channel.enum';
import type { FileSendState } from '@/enums/file-send-state.enum';
import type { FileSendStep } from '@/enums/file-send-step.enum';
import type { FileErrorParams } from '@/types/file-card.types';

/** A file by its id, with its name when the reply carried one. */
export type DeliveredFile = {
  fileId: string;
  filename: string | null;
};

/** One output that was not made: an asked format, or one file of a batch. */
export type FileTransformFailure = {
  label: string;
  errorCode: string;
  errorParams: FileErrorParams | null;
};

/** `metadata.fileTransform`: what file-service answered for each asked format, merged for one card. */
export type FileTransformView = {
  files: DeliveredFile[];
  /** Asked formats that gave no file at all. */
  failures: FileTransformFailure[];
  /** Files of a batch that are not in the result. */
  missed: FileTransformFailure[];
  lossNotes: string[];
  /** The `info` of each result, read through `fileResultNotes`. */
  infos: unknown[];
};

export type FileTransformNoticeProps = {
  view: FileTransformView;
  messageId: string;
};

export type FileResultNotesProps = {
  lossNotes?: readonly string[] | null;
  notes?: readonly string[];
};

export type DeliveredFileFrameProps = {
  fileId: string;
  filename: string;
  /** False for a file the user attached: only the children are shown. */
  isDelivered: boolean;
  /** For a preview that does not name the file itself. */
  showsName?: boolean;
  children: React.ReactNode;
};

export type DeliveredFilesProps = {
  files: readonly DeliveredFile[];
};

export type UseDownloadAllFilesReturn = {
  isRunning: boolean;
  done: number;
  failedNames: string[];
  start: () => void;
  stop: () => void;
};

export type FileDeleteItem = {
  fileId: string;
  filename: string;
  sizeBytes: number;
  /** Files extracted from this archive, deleted with it. */
  extractedFiles: number;
};

/** `metadata.fileDelete`: the exact files chat-service listed. The confirmation token stays on the server. */
export type FileDeleteRequestView = {
  status: FileDeleteStatus;
  items: FileDeleteItem[];
  deleted: string[];
  failed: string[];
};

export type FileDeleteCardProps = {
  request: FileDeleteRequestView;
  messageId: string;
  threadId: string;
};

export type UseFileDeleteCardReturn = {
  confirm: () => void;
  keep: () => void;
  isPending: boolean;
  /** The user pressed a button of this card: its outcome takes the focus the button had. */
  isAnswered: boolean;
  failed: boolean;
};

/** `metadata.fileSend`: a file the user asked to send to themselves. Sending starts on their click only. */
export type FileSendRequest = {
  fileId: string;
  channel: FileSendChannel;
  /** Shown before the first click; the server reads the real name itself. */
  filename?: string;
  connectorId?: string;
  /** The message that asked: the server sends the file once for it. */
  requestId?: string;
};

export type FileSendPreview = {
  deliveryId: string;
  channel: FileSendChannel;
  filename: string;
  sizeBytes: number;
  /** The user's own address, or the name of their own Drive connection. */
  destination: string;
  /** The file came from a media platform: the copy is for the user's own use. */
  platformMedia?: boolean;
  expiresInSeconds: number;
};

/** Where a file went. */
export type FileSendResult = {
  destination: string;
  url: string | null;
};

export type FileSendOutcome = FileSendResult & {
  delivered: true;
  channel: FileSendChannel;
  filename: string;
};

/** What became of the send after a reload. `state` is null when nothing was sent. */
export type FileSendReceipt = {
  state: FileSendState | null;
  destination: string | null;
  url: string | null;
};

export type FileSendCardProps = {
  request: FileSendRequest;
};

export type UseFileSendCardReturn = {
  step: FileSendStep;
  preview: FileSendPreview | null;
  outcome: FileSendResult | null;
  /** Sent by the click just made: the result takes the focus its button had. */
  isJustSent: boolean;
  errorText: string | null;
  isPending: boolean;
  check: () => void;
  confirm: () => void;
  cancel: () => void;
};
