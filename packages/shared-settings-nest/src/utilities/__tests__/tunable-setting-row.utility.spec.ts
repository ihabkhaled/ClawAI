import { SettingChangeAction } from '@claw/shared-settings';

import { toSettingChangeAction, toStoredRow } from '../tunable-setting-row.utility';

describe('tunable setting row utilities', () => {
  it('maps a stored action text back to the enum', () => {
    expect(toSettingChangeAction('update')).toBe(SettingChangeAction.Update);
    expect(toSettingChangeAction('reset')).toBe(SettingChangeAction.Reset);
  });

  it('reads an unknown stored action as an update, never as a crash', () => {
    expect(toSettingChangeAction('something-odd')).toBe(SettingChangeAction.Update);
  });

  it('maps a table row to what the shared reader and edit helpers see', () => {
    const updatedAt = new Date('2026-12-12T10:00:00.000Z');
    expect(
      toStoredRow({
        key: 'demo.limit',
        value: '8',
        version: 4,
        updatedAt,
        updatedByUserId: 'admin-1',
        defaultHash: 'abc',
      }),
    ).toEqual({
      key: 'demo.limit',
      value: '8',
      version: 4,
      updatedAt,
      updatedBy: 'admin-1',
      defaultHash: 'abc',
    });
  });
});
