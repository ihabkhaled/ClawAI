import { HttpStatus } from '@nestjs/common';
import { BusinessException } from './business.exception';
import {
  GENERATION_CONCURRENCY_EXCEEDED_CODE,
  GENERATION_CONCURRENCY_EXCEEDED_MESSAGE,
  GENERATION_CONCURRENCY_EXCEEDED_MESSAGE_KEY,
} from '../../modules/chat-messages/constants/generation-concurrency.constants';

/**
 * The caller already has the maximum generations in flight
 * (docs/11-runbooks/pentest-findings-2026-12-05-local-dos-resilience.md §3). 429, not 503: the caller's own
 * concurrency, not an outage, is why this one is refused — the next request, once a slot frees up, succeeds.
 */
export class GenerationConcurrencyExceededException extends BusinessException {
  constructor() {
    super(
      GENERATION_CONCURRENCY_EXCEEDED_MESSAGE,
      GENERATION_CONCURRENCY_EXCEEDED_CODE,
      HttpStatus.TOO_MANY_REQUESTS,
      GENERATION_CONCURRENCY_EXCEEDED_MESSAGE_KEY,
    );
  }
}
