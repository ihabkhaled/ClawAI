import { SettingErrorCode } from '@claw/shared-settings';

import { toTunableSettingsFailure } from '../tunable-settings-failure.utility';

describe('toTunableSettingsFailure', () => {
  it('carries the code, the status and the three detail fields the generic page reads', () => {
    expect(
      toTunableSettingsFailure(
        {
          code: SettingErrorCode.OutOfBounds,
          message: 'demo.limit must be between 1 and 100',
          min: 1,
          max: 100,
        },
        400,
      ),
    ).toEqual({
      message: 'demo.limit must be between 1 and 100',
      code: 'SETTING_OUT_OF_BOUNDS',
      status: 400,
      details: { min: 1, max: 100 },
    });
  });

  it('carries the current version of a conflict and nothing it was not given', () => {
    const failure = toTunableSettingsFailure(
      { code: SettingErrorCode.VersionConflict, message: 'changed', currentVersion: 7 },
      409,
    );
    expect(failure.details).toEqual({ currentVersion: 7 });
    expect(failure.status).toBe(409);
  });

  it('has empty details for a refusal with no bound', () => {
    expect(
      toTunableSettingsFailure({ code: SettingErrorCode.NotPermitted, message: 'no' }, 403).details,
    ).toEqual({});
  });
});
