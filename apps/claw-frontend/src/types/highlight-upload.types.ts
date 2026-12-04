import type { HighlightProbeResponse, HighlightUploadView } from '@claw/shared-types';

import type { HighlightUploadPhase } from '@/enums/highlight.enum';
import type { TranslateFunction } from '@/types';
import type { UploadProgressSnapshot } from '@/types/upload-progress.types';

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
  /** The longest video of the plan in seconds and the largest file in bytes, once known. */
  maxSourceSeconds: number | null;
  maxUploadBytes: number | null;
  choose: (file: File) => void;
  /** Takes over a checked upload a failed job kept. This page never cancels it. */
  adopt: (view: HighlightUploadView) => void;
  /** Sends the file again, from the first part the server does not hold. */
  retry: () => void;
  cancel: () => void;
  /** Drops a finished or failed upload so another file can be chosen. */
  reset: () => void;
  /** A job was made from the source with this token: if it is this upload, it is no longer ours to cancel. */
  markUsed: (probeToken: string) => void;
};

export type UseHighlightUploadInput = {
  /** The size cap from the config, shown and checked before the server is asked. */
  configuredMaxBytes: number | null;
  configuredMaxSeconds: number | null;
  t: TranslateFunction;
};

export type HighlightUploadPanelProps = {
  upload: UseHighlightUploadResult;
  t: TranslateFunction;
  /** The plan's longest video in seconds, from the config. */
  maxSeconds: number | null;
  maxBytes: number | null;
};

/** What the server said about the plan when the upload was made. */
export type HighlightUploadLimits = { maxSeconds: number | null; maxBytes: number | null };
