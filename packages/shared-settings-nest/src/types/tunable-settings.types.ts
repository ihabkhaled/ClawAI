import type { SettingChangeAction, SettingDanger } from '@claw/shared-settings';

/** What the audit line says about one change; values only for a key that is not secret-like. */
export type TunableSettingsAuditInput = {
  actorUserId: string;
  key: string;
  action: SettingChangeAction;
  version: number;
  reason: string;
  oldValue: string | null;
  newValue: string | null;
};

/** The process-local counters of the reader, for tests and a health read; `/metrics` carries them too. */
export type TunableSettingsMetricSnapshot = {
  counters: Readonly<Record<string, number>>;
  gauges: Readonly<Record<string, number>>;
};

/** Changes of one registry key on this replica, with the key's danger level. */
export type TunableSettingsChangeCount = {
  key: string;
  danger: SettingDanger;
  count: number;
};

/** One Prometheus sample: optional labels and a value. */
export type TunableSettingsMetricSample = {
  labels?: Record<string, string>;
  value: number;
};

export type TunableSettingsMetricKind = 'counter' | 'gauge';

/** The series names one service writes, built from its prefix. */
export type TunableSettingsMetricNames = {
  invalid: string;
  invalidKeys: string;
  loadFailures: string;
  staleSeconds: string;
  changes: string;
  loadedInfo: string;
  loadedRows: string;
  loadedMaxVersion: string;
  loadedTimestamp: string;
};

/** A refused change in the shape every service's own exception class can be built from. */
export type TunableSettingsFailure = {
  message: string;
  code: string;
  status: number;
  details: Record<string, unknown>;
};

/** The two facts about the signed-in account every resolver may read (taken from the verified token). */
export type TunableSettingsCaller = {
  readonly id: string;
  readonly role?: string;
};
