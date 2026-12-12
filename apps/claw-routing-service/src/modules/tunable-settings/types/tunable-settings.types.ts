import type { SettingChangeAction, SettingDanger } from '@claw/shared-settings';

import type { UserRole } from '../../../common/enums';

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

/** The two facts about the signed-in account the settings helpers use (taken from the verified token). */
export type SettingsCallerIdentity = {
  id: string;
  role: UserRole;
};
