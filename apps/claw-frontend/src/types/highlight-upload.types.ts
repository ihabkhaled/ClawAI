import type { HighlightProbeResponse, HighlightUploadView } from '@claw/shared-types';
import type { RefObject } from 'react';

import type { HighlightUploadPhase, HighlightUploadProblemKind } from '@/enums/highlight.enum';
import type { TranslateFunction } from '@/types';
import type { UploadProgressSnapshot } from '@/types/upload-progress.types';

/** Why an upload stopped, kept in the store without a language. */
export type HighlightUploadProblem = {
  kind: HighlightUploadProblemKind;
  /** The server's code (SERVER_CODE). */
  code?: string | null;
  /** The file's own value and the limit, for the refusals that name both. */
  value?: number;
  limit?: number;
  width?: number;
  height?: number;
};

/** What pre-flight could read from a file; null means "could not be read" and never blocks. */
export type HighlightMediaFacts = {
  durationMs: number | null;
  width: number | null;
  height: number | null;
  hasVideo: boolean | null;
};

export type HighlightPreflightLimits = {
  maxSeconds: number | null;
  maxBytes: number | null;
  /** The largest smaller side of the picture. */
  maxHeight: number | null;
  maxPixels: number | null;
};

export type HighlightPreflightResult = {
  problem: HighlightUploadProblem | null;
  /** True when the length could not be read: the server checks it after the upload. */
  lengthUnchecked: boolean;
};

/** An MP4 box or a Matroska element: where its payload starts and ends in the file. */
export type HighlightContainerElement = { start: number; end: number };
export type HighlightMkvElement = HighlightContainerElement & { id: number };
export type HighlightMp4Box = HighlightContainerElement & { type: string };

/** One walk over a container: what is left of its budget and what was found. */
export type HighlightContainerWalk = {
  blob: Blob;
  budget: number;
  facts: HighlightMediaFacts;
};

export type HighlightMp4Track = {
  isVideo: boolean | null;
  width: number | null;
  height: number | null;
};

/** The part of the File System Access API used here (Chromium). */
export type HighlightFileHandle = {
  getFile: () => Promise<File>;
  queryPermission?: (descriptor: { mode: 'read' }) => Promise<PermissionState>;
  requestPermission?: (descriptor: { mode: 'read' }) => Promise<PermissionState>;
};

export type HighlightFilePickerWindow = {
  showOpenFilePicker?: (options: {
    types: Array<{ accept: Record<string, string[]> }>;
    multiple: boolean;
  }) => Promise<HighlightFileHandle[]>;
};

export type HighlightDropItem = {
  kind: string;
  getAsFileSystemHandle?: () => Promise<(HighlightFileHandle & { kind: string }) | null>;
};

export type HighlightPickedFile = { file: File; handle: HighlightFileHandle | null };

/** What is kept in the browser so a reload can continue an upload. */
export type HighlightUploadRecord = {
  uploadId: string;
  ownerUserId: string;
  sizeBytes: number;
  extension: string;
  lastModified: number;
  name: string;
  maxSourceSeconds: number | null;
};

/** The upload engine's state. The File and the AbortController live in the manager, not here. */
export type HighlightUploadState = {
  ownerUserId: string | null;
  phase: HighlightUploadPhase;
  uploadId: string | null;
  fileName: string | null;
  fileBytes: number | null;
  progress: UploadProgressSnapshot | null;
  problem: HighlightUploadProblem | null;
  canRetry: boolean;
  probe: HighlightProbeResponse | null;
  maxSourceSeconds: number | null;
  maxUploadBytes: number | null;
  lengthUnchecked: boolean;
  /** When the server drops the unfinished upload, as the server says. */
  expiresAt: string | null;
  /** After a reload: how much the server already holds. */
  percent: number | null;
  /** After a reload: a stored file handle can continue without picking the file again. */
  hasHandle: boolean;
  /** After a reload: the "Continue uploading?" question is open. */
  isResumePrompt: boolean;
  /** The new-highlight panel is showing another (kept) upload, so the widget must stay visible there. */
  isPanelElsewhere: boolean;
};

export type HighlightUploadStore = HighlightUploadState & {
  patch: (change: Partial<HighlightUploadState>) => void;
  clear: () => void;
};

export type HighlightUploadChoice = {
  userId: string;
  limits: HighlightPreflightLimits;
};

/** What the transfer needs while it sends. */
export type HighlightUploadTransfer = {
  uploadId: string;
  file: File;
  view: HighlightUploadView;
  signal: AbortSignal;
  onProgress: (progress: UploadProgressSnapshot, expiresAt: string) => void;
};

export type HighlightUploadBubbleProps = {
  phase: HighlightUploadPhase;
  percent: number | null;
  label: string;
  onExpand: () => void;
};

export type HighlightUploadWidgetModel = {
  isVisible: boolean;
  state: HighlightUploadState;
  message: string | null;
  statusText: string;
  keptText: string | null;
  isConfirming: boolean;
  confirmTitle: string;
  confirmBody: string;
  confirmLabel: string;
  canPause: boolean;
  canResume: boolean;
  canContinue: boolean;
  canStartAgain: boolean;
  canStop: boolean;
  canDispose: boolean;
  pause: () => void;
  resume: () => void;
  askContinue: () => void;
  startAgain: () => void;
  askStop: () => void;
  dispose: () => void;
  setConfirming: (isOpen: boolean) => void;
  confirm: () => void;
};

export type UseHighlightResumePromptResult = {
  isOpen: boolean;
  title: string;
  keptText: string | null;
  inputRef: RefObject<HTMLInputElement | null>;
  onContinue: () => void;
  onLater: () => void;
  onDiscard: () => void;
  onPicked: (files: FileList | null) => void;
};

export type UseHighlightUploadPanelResult = {
  inputRef: RefObject<HTMLInputElement | null>;
  isOver: boolean;
  setIsOver: (isOver: boolean) => void;
  openPicker: () => void;
  pick: (files: FileList | null) => void;
  drop: (data: DataTransfer) => void;
  isConfirming: boolean;
  setConfirming: (isOpen: boolean) => void;
  confirmStop: () => void;
};

/** The kept upload of a failed job, held by the page for its Retry. */
export type UseKeptHighlightUploadResult = {
  phase: HighlightUploadPhase;
  probe: HighlightProbeResponse | null;
  error: (t: TranslateFunction) => string | null;
};

/** What the upload hook shows and does. */
export type UseHighlightUploadResult = {
  phase: HighlightUploadPhase;
  /** The checked video, in the shape of a link check: the estimate and the job read it unchanged. */
  probe: HighlightProbeResponse | null;
  /** The chosen file's name is shown to its owner in the browser only; it is never sent. */
  fileName: string | null;
  fileBytes: number | null;
  progress: UploadProgressSnapshot | null;
  /** The translated reason of the last failure. */
  error: string | null;
  /** True after a failure that sending again can fix (a lost connection), false after a refusal. */
  canRetry: boolean;
  lengthUnchecked: boolean;
  /** While unfinished and not sending: until when the server keeps it. */
  keptUntil: string | null;
  /** After a reload: a stored handle can continue without picking the file. */
  hasHandle: boolean;
  continueUpload: () => void;
  /** The longest video of the plan in seconds and the largest file in bytes, once known. */
  maxSourceSeconds: number | null;
  maxUploadBytes: number | null;
  choose: (file: File, handle?: HighlightFileHandle | null) => void;
  /** Takes over a checked upload a failed job kept. This page never cancels it. */
  adopt: (view: HighlightUploadView) => void;
  /** Sends the file again, from the first part the server does not hold. */
  retry: () => void;
  pause: () => void;
  resume: () => void;
  /** Stops or disposes the upload (the server drops its copy) so another file can be chosen. */
  reset: () => void;
  /** A job was made from the source with this token: if it is this upload, it is no longer ours to cancel. */
  markUsed: (probeToken: string) => void;
};

export type UseHighlightUploadInput = {
  /** The size cap from the config, shown and checked before the server is asked. */
  configuredMaxBytes: number | null;
  configuredMaxSeconds: number | null;
  configuredMaxHeight?: number | null;
  configuredMaxPixels?: number | null;
  t: TranslateFunction;
};

export type HighlightUploadPanelProps = {
  upload: UseHighlightUploadResult;
  t: TranslateFunction;
  /** The plan's longest video in seconds, from the config. */
  maxSeconds: number | null;
  maxBytes: number | null;
};
