import { HttpException } from '@nestjs/common';

import { toSettingsHttpException } from '../threads-settings-failure.utility';

describe('toSettingsHttpException', () => {
  it('keeps the bounds of an out-of-range value in the coded body', () => {
    const error = toSettingsHttpException({
      message: 'Value out of bounds',
      code: 'SETTING_OUT_OF_BOUNDS',
      status: 400,
      details: { min: 3, max: 10, key: 'threads.formatAttemptsPerDay' },
    });

    expect(error).toBeInstanceOf(HttpException);
    expect(error.getStatus()).toBe(400);
    expect(error.getResponse()).toEqual({
      min: 3,
      max: 10,
      message: 'Value out of bounds',
      code: 'SETTING_OUT_OF_BOUNDS',
      statusCode: 400,
    });
  });

  it('keeps the current version of a stale write and nothing else', () => {
    const error = toSettingsHttpException({
      message: 'Stale',
      code: 'SETTING_VERSION_CONFLICT',
      status: 409,
      details: { currentVersion: 4, previousValue: '5', min: 'not a number' },
    });

    expect(error.getResponse()).toEqual({
      currentVersion: 4,
      message: 'Stale',
      code: 'SETTING_VERSION_CONFLICT',
      statusCode: 409,
    });
  });
});
