import { HttpException } from '@nestjs/common';

import { createSettingsException } from '../create-settings-exception.utility';

describe('createSettingsException', () => {
  it('carries the status, the message, the code and the three allowed details', () => {
    const error = createSettingsException({
      message: 'Value is above the maximum',
      code: 'SETTING_OUT_OF_BOUNDS',
      status: 400,
      details: { min: 1, max: 3, currentVersion: 4 },
    });

    expect(error).toBeInstanceOf(HttpException);
    expect(error.getStatus()).toBe(400);
    expect(error.getResponse()).toEqual({
      statusCode: 400,
      message: 'Value is above the maximum',
      code: 'SETTING_OUT_OF_BOUNDS',
      min: 1,
      max: 3,
      currentVersion: 4,
    });
  });

  it('keeps a null or text bound (a big-integer setting) and drops every other detail', () => {
    const error = createSettingsException({
      message: 'Stale',
      code: 'SETTING_VERSION_CONFLICT',
      status: 409,
      details: { min: null, max: '9007199254740993', userId: 'u1', secretRatio: 12 },
    });

    expect(error.getResponse()).toEqual({
      statusCode: 409,
      message: 'Stale',
      code: 'SETTING_VERSION_CONFLICT',
      min: null,
      max: '9007199254740993',
    });
  });

  it('sends no detail field at all when there is none', () => {
    const error = createSettingsException({
      message: 'Not found',
      code: 'SETTING_NOT_FOUND',
      status: 404,
      details: {},
    });

    expect(error.getResponse()).toEqual({
      statusCode: 404,
      message: 'Not found',
      code: 'SETTING_NOT_FOUND',
    });
  });

  it('ignores a currentVersion that is not a number', () => {
    const error = createSettingsException({
      message: 'x',
      code: 'X',
      status: 409,
      details: { currentVersion: '4' },
    });

    expect(error.getResponse()).not.toHaveProperty('currentVersion');
  });
});
