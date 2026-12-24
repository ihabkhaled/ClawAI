import { HttpStatus } from '@nestjs/common';

import { AudioFailureCode } from '../../../common/enums';
import { BusinessException } from '../../../common/errors';
import { readProviderHttpStatus } from '../../image-generation/adapter.utilities/provider-error.utility';
import { toAudioProviderException } from './audio-provider-error.utility';

/** 402 is the OpenRouter account out of credit, 429 a rate limit; anything else uses the shared rules. */
export function toOpenRouterSpeechException(error: unknown): BusinessException {
  if (error instanceof BusinessException) {
    return error;
  }
  const status = readProviderHttpStatus(error);
  const mapped = toAudioProviderException(error, 'OpenRouter');
  if (status === Number(HttpStatus.PAYMENT_REQUIRED)) {
    return new BusinessException(
      mapped.message,
      AudioFailureCode.PROVIDER_CREDITS_DEPLETED,
      HttpStatus.BAD_GATEWAY,
    );
  }
  if (status === Number(HttpStatus.TOO_MANY_REQUESTS)) {
    return new BusinessException(
      mapped.message,
      AudioFailureCode.PROVIDER_QUOTA_EXCEEDED,
      HttpStatus.BAD_GATEWAY,
    );
  }
  return mapped;
}
