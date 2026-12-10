import type { WatchdogResolution } from '@/enums/watchdog-resolution.enum';

import type { TranslateFunction } from './i18n.types';
import type { WatchdogLoadError } from './security-watchdog.types';

export type WatchdogNote = { id: string; text: string; authorId: string; at: string };

export type WatchdogResolutionRecord = {
  resolution: WatchdogResolution;
  reason: string;
  at: string;
  authorId: string;
};

/** `GET /admin/watchdog/alerts/:id/triage`. */
export type WatchdogTriageData = {
  notes: WatchdogNote[];
  snoozedUntil: string | null;
  resolution: WatchdogResolutionRecord | null;
};

export type WatchdogSuppression = {
  id: string;
  kind: string;
  source: string | null;
  pathPrefix: string | null;
  reason: string;
  authorId: string;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  hits: number;
};

export type WatchdogNewSuppression = {
  kind: string;
  source?: string;
  pathPrefix?: string;
  reason: string;
  days: number;
};

export type WatchdogFalsePositive = {
  kind: string;
  pattern: string | null;
  count: number;
  lastAt: string;
};

export type WatchdogQueryState = {
  isLoading: boolean;
  isError: boolean;
  error: WatchdogLoadError | null;
  retry: () => void;
};

export type WatchdogNoteController = {
  draft: string;
  setDraft: (value: string) => void;
  canSubmit: boolean;
  isPending: boolean;
  submit: () => void;
};

export type WatchdogSnoozeController = {
  isPending: boolean;
  snooze: (minutes: number) => void;
};

export type WatchdogResolveController = {
  reason: string;
  setReason: (value: string) => void;
  canSubmit: boolean;
  isPending: boolean;
  resolve: (resolution: WatchdogResolution) => void;
};

export type WatchdogAlertTriageController = WatchdogQueryState & {
  data: WatchdogTriageData | null;
  canTriage: boolean;
  note: WatchdogNoteController;
  snooze: WatchdogSnoozeController;
  resolve: WatchdogResolveController;
};

export type WatchdogBulkAckController = {
  selectedIds: readonly string[];
  selectableCount: number;
  allSelected: boolean;
  isPending: boolean;
  toggle: (id: string) => void;
  toggleAll: () => void;
  clear: () => void;
  acknowledgeSelected: () => void;
};

export type WatchdogSuppressionDraft = {
  kind: string;
  source: string;
  pathPrefix: string;
  reason: string;
  days: string;
};

export type WatchdogSuppressionFormController = {
  draft: WatchdogSuppressionDraft;
  setField: (field: keyof WatchdogSuppressionDraft, value: string) => void;
  canSubmit: boolean;
  isPending: boolean;
  submit: () => void;
};

export type WatchdogSuppressionRevokeController = {
  pending: WatchdogSuppression | null;
  isRevoking: boolean;
  ask: (rule: WatchdogSuppression) => void;
  cancel: () => void;
  confirm: () => void;
};

export type WatchdogSuppressionList = WatchdogQueryState & { items: WatchdogSuppression[] };

export type WatchdogFalsePositiveList = WatchdogQueryState & { items: WatchdogFalsePositive[] };

export type WatchdogSuppressionsPageController = {
  t: TranslateFunction;
  canManage: boolean;
  rules: WatchdogSuppressionList;
  falsePositives: WatchdogFalsePositiveList;
  form: WatchdogSuppressionFormController;
  revoke: WatchdogSuppressionRevokeController;
};

export type WatchdogAlertTriageProps = { alertId: string; t: TranslateFunction };

export type WatchdogTriageNotesProps = {
  notes: readonly WatchdogNote[];
  note: WatchdogNoteController;
  disabled: boolean;
  t: TranslateFunction;
};

export type WatchdogTriageSnoozeProps = {
  snoozedUntil: string | null;
  snooze: WatchdogSnoozeController;
  disabled: boolean;
  t: TranslateFunction;
};

export type WatchdogTriageResolveProps = {
  record: WatchdogResolutionRecord | null;
  resolve: WatchdogResolveController;
  disabled: boolean;
  t: TranslateFunction;
};

export type WatchdogBulkAckBarProps = {
  bulk: WatchdogBulkAckController;
  disabled: boolean;
  t: TranslateFunction;
};

export type WatchdogSuppressionFormProps = {
  form: WatchdogSuppressionFormController;
  disabled: boolean;
  t: TranslateFunction;
};

export type WatchdogSuppressionListProps = {
  rules: WatchdogSuppressionList;
  onRevoke: (rule: WatchdogSuppression) => void;
  disabled: boolean;
  t: TranslateFunction;
};

export type WatchdogSuppressionRowProps = {
  rule: WatchdogSuppression;
  onRevoke: (rule: WatchdogSuppression) => void;
  disabled: boolean;
  t: TranslateFunction;
};

export type WatchdogFalsePositivesProps = {
  report: WatchdogFalsePositiveList;
  t: TranslateFunction;
};

export type WatchdogQueryStateProps = {
  state: WatchdogQueryState;
  loadingLabel: string;
  failedLabel: string;
  t: TranslateFunction;
};
