import { HttpStatus } from '@nestjs/common';

import { BusinessException } from '../business.exception';

describe('BusinessException', () => {
  it('keeps its response body exactly as before when no details are given', () => {
    const error = new BusinessException('too many', 'LIMIT', HttpStatus.CONFLICT, 'chat.key');
    expect(error.getResponse()).toEqual({
      message: 'too many',
      code: 'LIMIT',
      statusCode: 409,
      messageKey: 'chat.key',
    });
  });

  it('carries details on the response body when given (the bounds of a refused setting write)', () => {
    const error = new BusinessException('too high', 'SETTING_OUT_OF_BOUNDS', 400, undefined, {
      min: 1,
      max: 50,
    });
    expect(error.getResponse()).toEqual({
      message: 'too high',
      code: 'SETTING_OUT_OF_BOUNDS',
      statusCode: 400,
      details: { min: 1, max: 50 },
    });
  });
});
