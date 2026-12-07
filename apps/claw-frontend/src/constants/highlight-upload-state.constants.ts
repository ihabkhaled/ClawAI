import { HighlightUploadPhase } from '@/enums/highlight.enum';
import type { HighlightUploadState } from '@/types/highlight-upload.types';

export const HIGHLIGHT_UPLOAD_INITIAL_STATE: HighlightUploadState = {
  ownerUserId: null,
  phase: HighlightUploadPhase.IDLE,
  uploadId: null,
  fileName: null,
  fileBytes: null,
  progress: null,
  problem: null,
  canRetry: false,
  probe: null,
  maxSourceSeconds: null,
  maxUploadBytes: null,
  lengthUnchecked: false,
  expiresAt: null,
  percent: null,
  hasHandle: false,
  isResumePrompt: false,
  isPanelElsewhere: false,
};

/** Bytes are on their way: leaving the page would lose them. */
export const HIGHLIGHT_UPLOAD_SENDING_PHASES: ReadonlySet<HighlightUploadPhase> = new Set([
  HighlightUploadPhase.STARTING,
  HighlightUploadPhase.UPLOADING,
]);

export const HIGHLIGHT_UPLOAD_PAUSABLE_PHASES: ReadonlySet<HighlightUploadPhase> = new Set([
  HighlightUploadPhase.UPLOADING,
  HighlightUploadPhase.WAITING,
]);

/** Work is unfinished: the user may stop it (after a confirmation). */
export const HIGHLIGHT_UPLOAD_STOPPABLE_PHASES: ReadonlySet<HighlightUploadPhase> = new Set([
  HighlightUploadPhase.PREFLIGHT,
  HighlightUploadPhase.STARTING,
  HighlightUploadPhase.UPLOADING,
  HighlightUploadPhase.PAUSED,
  HighlightUploadPhase.WAITING,
  HighlightUploadPhase.NEEDS_FILE,
  HighlightUploadPhase.CHECKING,
]);

/** Unfinished and not moving: the user is told until when the server keeps it. */
export const HIGHLIGHT_UPLOAD_KEPT_PHASES: ReadonlySet<HighlightUploadPhase> = new Set([
  HighlightUploadPhase.PAUSED,
  HighlightUploadPhase.WAITING,
  HighlightUploadPhase.NEEDS_FILE,
]);
