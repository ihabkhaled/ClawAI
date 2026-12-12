import { BusinessException } from '../../../../common/errors/business.exception';
import { createSettingsException } from '../create-settings-exception.utility';

describe('createSettingsException', () => {
  it('builds the service BusinessException with the message, code, status and details', () => {
    const error = createSettingsException({
      message: 'Value is below the minimum',
      code: 'SETTING_OUT_OF_BOUNDS',
      status: 400,
      details: { min: 30, max: 90 },
    });

    expect(error).toBeInstanceOf(BusinessException);
    expect(error.getStatus()).toBe(400);
    expect(error.messageKey).toBe('Value is below the minimum');
    expect(error.code).toBe('SETTING_OUT_OF_BOUNDS');
    expect(error.details).toEqual({ min: 30, max: 90 });
  });

  it('keeps the stale-version status and its currentVersion', () => {
    const error = createSettingsException({
      message: 'Stale',
      code: 'SETTING_VERSION_CONFLICT',
      status: 409,
      details: { currentVersion: 4 },
    });

    expect(error.getStatus()).toBe(409);
    expect(error.details).toEqual({ currentVersion: 4 });
  });
});
