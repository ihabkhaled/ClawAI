import { HttpStatus } from '@nestjs/common';

import { BusinessException } from './business.exception';
import {
  RUNTIME_V2_RUN_STOPPED_CODE,
  RUNTIME_V2_RUN_STOPPED_MESSAGE,
} from '../../modules/chat-messages/constants/runtime-v2-stop.constants';
import type { LlmResponse } from '../../modules/chat-messages/types/execution.types';

/**
 * The owner stopped the agent run, or the run had already ended, so the paid
 * call was aborted or never started. Not a failure: nothing retries it, no
 * provider is blamed for it and the run gets no second terminal event.
 *
 * `billed` is present only when a request that had reached the provider was
 * aborted and settled: it is what the user was charged for.
 */
export class RuntimeRunStoppedException extends BusinessException {
  constructor(readonly billed?: LlmResponse) {
    super(RUNTIME_V2_RUN_STOPPED_MESSAGE, RUNTIME_V2_RUN_STOPPED_CODE, HttpStatus.CONFLICT);
  }
}
