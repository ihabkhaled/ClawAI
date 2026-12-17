import { HttpStatus } from '@nestjs/common';

import { ResearchErrorCode } from '../../../common/enums/research-error-code.enum';
import { BusinessException } from '../../../common/errors/business.exception';

const UNIQUE_VIOLATION = 'P2002';

export const nameTaken = (name: string): BusinessException =>
  new BusinessException(
    'research.search_provider.name_taken',
    ResearchErrorCode.NAME_TAKEN,
    HttpStatus.CONFLICT,
    { name },
  );

export const configInvalid = (message: string): BusinessException =>
  new BusinessException(
    'research.search_provider.config_invalid',
    ResearchErrorCode.CONFIG_INVALID,
    HttpStatus.BAD_REQUEST,
    { message },
  );

/** True for the database's unique-name violation, so a race for one name is a 409 and not a 500. */
export const isUniqueViolation = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  (error as { code?: unknown }).code === UNIQUE_VIOLATION;
