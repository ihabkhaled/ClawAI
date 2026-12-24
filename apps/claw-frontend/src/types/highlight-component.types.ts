import type {
  HighlightClipView,
  HighlightConfigResponse,
  HighlightEstimateResponse,
  HighlightJobDetail,
  HighlightJobStatus,
  HighlightJobSummary,
  HighlightMaybeView,
  HighlightPublicationView,
  HighlightResearchNoteView,
  HighlightStageView,
  HighlightVisibility,
} from '@claw/shared-types';

import type { HighlightDeclarationAnswer, HighlightPublishBlocker } from '@/enums/highlight.enum';
import type { TranslateFunction } from '@/types';
import type { FeatureAccessView } from '@/types/feature-access.types';
import type { UseHighlightPublishScheduleResult } from '@/types/highlight-schedule.types';
import type {
  HighlightPublishDialogInput,
  HighlightPublishForm,
  HighlightRecutDraft,
  UseHighlightClipEditResult,
  UseHighlightClipRecutResult,
  UseHighlightJobPageResult,
  UseHighlightNewPageResult,
  UseHighlightRetryResult,
  UseHighlightsPageResult,
} from '@/types/highlight.types';

export type HighlightGateNoticeProps = {
  config: HighlightConfigResponse;
  t: TranslateFunction;
};

export type HighlightAccessNoticeProps = {
  access: FeatureAccessView;
  config: HighlightConfigResponse | null;
  hasContent: boolean;
  t: TranslateFunction;
};

export type HighlightJobRowProps = {
  job: HighlightJobSummary;
  t: TranslateFunction;
  locale: string;
  /** False when the user may not start new work. */
  canRetry: boolean;
  onDelete: (jobId: string) => void;
};

export type HighlightRetryNoticeProps = {
  retry: UseHighlightRetryResult;
  t: TranslateFunction;
};

export type HighlightRetryButtonProps = {
  jobId: string;
  title: string;
  /** A FAILED job is continued in place; any other unsuccessful job opens the wizard. */
  status?: HighlightJobStatus;
  t: TranslateFunction;
};

export type HighlightWizardStepProps = { wizard: UseHighlightNewPageResult };

export type HighlightFieldErrorProps = { id: string; message: string | null };

export type HighlightDeclarationFieldProps = {
  id: string;
  label: string;
  value: HighlightDeclarationAnswer | null;
  onChange: (value: HighlightDeclarationAnswer) => void;
  t: TranslateFunction;
};

export type HighlightUploadFieldsProps = {
  idPrefix: string;
  /** The choices of a job's auto-upload: a public one carries a warning. */
  isAutomatic: boolean;
  form: HighlightPublishForm;
  patch: (patch: Partial<HighlightPublishForm>) => void;
  accounts: ReadonlyArray<{ id: string; channelTitle: string }>;
  t: TranslateFunction;
  /** Set when the visibility cannot be chosen: the id of the sentence that says why. */
  visibilityLockNoteId?: string;
};

export type HighlightScheduleFieldsProps = {
  schedule: UseHighlightPublishScheduleResult;
  t: TranslateFunction;
};

export type HighlightSchedulePreviewProps = {
  schedule: {
    slots: UseHighlightPublishScheduleResult['slots'];
    setTime: UseHighlightPublishScheduleResult['setTime'];
  };
  t: TranslateFunction;
  /** Another platform's wording; the YouTube one by default. */
  titleKey?: string;
  hintKey?: string;
  timeLabelKey?: string;
  /** A line under one clip's time, or null for none. */
  noteFor?: (clipId: string) => string | null;
};

export type HighlightRightsFieldProps = {
  id: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  t: TranslateFunction;
};

export type HighlightBlockerNoticeProps = {
  blocker: HighlightPublishBlocker | null;
  t: TranslateFunction;
};

export type HighlightTermsNoticeProps = { t: TranslateFunction };

export type HighlightProgressProps = { page: UseHighlightJobPageResult; job: HighlightJobDetail };

export type HighlightStageListProps = { stages: HighlightStageView[]; t: TranslateFunction };

export type HighlightJobListProps = { page: UseHighlightsPageResult };

export type HighlightPreviousJobsPanelProps = { page: UseHighlightsPageResult };

export type HighlightPreviousJobsPagerProps = {
  previousJobs: UseHighlightsPageResult['previousJobs'];
  t: TranslateFunction;
};

export type HighlightResearchListProps = {
  notes: HighlightResearchNoteView[];
  t: TranslateFunction;
};

export type HighlightClipGridProps = { page: UseHighlightJobPageResult; job: HighlightJobDetail };

export type HighlightClipCardProps = {
  clip: HighlightClipView;
  canUpload: boolean;
  /** False hides retry and the visibility choice (ADR-242). */
  allowNewWork: boolean;
  isPlaying: boolean;
  onPlay: (clipId: string | null) => void;
  onUpload: (clipId: string) => void;
  /** Absent when this job cannot be posted to TikTok. */
  onPostTiktok?: (clipId: string) => void;
};

export type HighlightMaybeSectionProps = {
  job: HighlightJobDetail;
  /** False hides the pick buttons: picking is new work (the same gate as a re-cut). */
  allowNewWork: boolean;
};

export type HighlightMaybeRowProps = {
  item: HighlightMaybeView;
  canPick: boolean;
  isBusy: boolean;
  priceText: string;
  t: TranslateFunction;
  onPick: (item: HighlightMaybeView) => void;
};

export type HighlightClipSectionProps = { clip: HighlightClipView; t: TranslateFunction };

export type HighlightClipRecutDialogProps = {
  clipId: string;
  draft: HighlightRecutDraft;
  recut: UseHighlightClipRecutResult;
  t: TranslateFunction;
};

export type HighlightClipPlayerProps = { clip: HighlightClipView };

export type HighlightCopyFieldProps = {
  label: string;
  copyLabel: string;
  value: string;
  language: string;
  t: TranslateFunction;
};

export type HighlightCopyButtonProps = { text: string; label: string; copiedLabel: string };

export type HighlightPublicationRowProps = {
  allowNewWork: boolean;
  publication: HighlightPublicationView;
};

export type HighlightPublishDialogProps = HighlightPublishDialogInput;

export type HighlightClipEditFormProps = {
  clip: HighlightClipView;
  edit: UseHighlightClipEditResult;
  t: TranslateFunction;
};

export type HighlightNarratedNoteProps = { t: TranslateFunction };

export type HighlightRetentionNoticeProps = {
  hours: number;
  t: TranslateFunction;
  locale: string;
};

export type HighlightResultsExpiredProps = {
  /** ISO time the results were due to be deleted. */
  deadline: string;
  t: TranslateFunction;
  locale: string;
};

export type HighlightResultsCountdownProps = HighlightResultsExpiredProps & {
  remainingMs: number;
  /** A YouTube upload is still waiting or sending: it stops at the deadline. */
  hasOpenUpload: boolean;
};

export type HighlightResultsPanelProps = {
  job: HighlightJobDetail;
  clips: HighlightClipView[];
  t: TranslateFunction;
  locale: string;
  /** Reads the job again: called when the reader's clock reaches the deadline. */
  onDeadline: () => void;
};

export type HighlightApprovalFieldProps = {
  estimate: HighlightEstimateResponse;
  start: HighlightWizardStepProps['wizard']['start'];
  t: TranslateFunction;
  locale: string;
};

export type HighlightPublicationVisibilityProps = {
  canChange: boolean;
  publication: HighlightPublicationView;
  onChange: (visibility: HighlightVisibility) => void;
  t: TranslateFunction;
};

export type HighlightFramesNoticeProps = {
  message: string;
  /** Set only while automatic upload is on. */
  uploadNote: string | null;
};
