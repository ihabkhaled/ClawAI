import { HttpStatus } from '@nestjs/common';

import { BusinessException } from '../../../../common/errors';
import { toSettingsException } from '../settings-exception.utility';

describe('toSettingsException', () => {
  it('builds the service BusinessException with the code, the status and the details', () => {
    const error = toSettingsException({
      message: 'Value is out of range',
      code: 'SETTING_OUT_OF_RANGE',
      status: 400,
      details: { min: 2, max: 10 },
    });

    expect(error).toBeInstanceOf(BusinessException);
    expect(error.code).toBe('SETTING_OUT_OF_RANGE');
    expect(error.getStatus()).toBe(HttpStatus.BAD_REQUEST);
    expect(error.details).toEqual({ min: 2, max: 10 });
    expect(error.getResponse()).toMatchObject({
      message: 'Value is out of range',
      details: { min: 2, max: 10 },
    });
  });

  it('keeps a stale-version conflict as a 409 with the current version', () => {
    const error = toSettingsException({
      message: 'Stale',
      code: 'SETTING_VERSION_CONFLICT',
      status: 409,
      details: { currentVersion: 7 },
    });

    expect(error.getStatus()).toBe(HttpStatus.CONFLICT);
    expect(error.details).toEqual({ currentVersion: 7 });
  });
});
