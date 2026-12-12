import type { SettingChangeAction } from '@claw/shared-settings';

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

/** Where the process-local counters of the reader are kept (no metrics endpoint carries them yet). */
export type TunableSettingsMetricSnapshot = {
  counters: Readonly<Record<string, number>>;
  gauges: Readonly<Record<string, number>>;
};
