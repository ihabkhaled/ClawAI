import { SettingChangeAction, type StoredSettingRow } from '@claw/shared-settings';

import type { TunableSettingRecord } from '../types/tunable-settings-prisma.types';

/** A stored action text back to the enum; anything unknown reads as an update, never as a crash. */
export function toSettingChangeAction(text: string): SettingChangeAction {
  return (
    Object.values(SettingChangeAction).find((action) => action === text) ??
    SettingChangeAction.Update
  );
}

/** One table row as the shared package's reader and edit helpers see it. */
export function toStoredRow(row: TunableSettingRecord): StoredSettingRow {
  return {
    key: row.key,
    value: row.value,
    version: row.version,
    updatedAt: row.updatedAt,
    updatedBy: row.updatedByUserId,
    defaultHash: row.defaultHash,
  };
}
