import { HttpStatus } from '@nestjs/common';
import { describe, expect, it } from 'vitest';

import {
  AccountSuspendedException,
  BusinessException,
  DuplicateEntityException,
  EntityNotFoundException,
  InvalidCredentialsException,
  InvalidRefreshTokenException,
} from '../business.exception';

describe('business exceptions', () => {
  it.each([
    [new BusinessException('m', 'C'), 'C', HttpStatus.BAD_REQUEST],
    [new EntityNotFoundException('Pack', 'p1'), 'ENTITY_NOT_FOUND', HttpStatus.NOT_FOUND],
    [new DuplicateEntityException('Pack', 'name'), 'DUPLICATE_ENTITY', HttpStatus.CONFLICT],
    [new InvalidCredentialsException(), 'INVALID_CREDENTIALS', HttpStatus.UNAUTHORIZED],
    [new AccountSuspendedException(), 'ACCOUNT_SUSPENDED', HttpStatus.FORBIDDEN],
    [new InvalidRefreshTokenException(), 'INVALID_REFRESH_TOKEN', HttpStatus.UNAUTHORIZED],
  ])('%s carries its code and status', (error, code, status) => {
    expect(error.code).toBe(code);
    expect(error.getStatus()).toBe(status);
    expect(error.getResponse()).toMatchObject({ code, statusCode: status });
  });
});
