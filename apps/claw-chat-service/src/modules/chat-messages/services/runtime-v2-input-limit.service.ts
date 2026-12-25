import { Injectable, Logger } from '@nestjs/common';

import { ChatExecutionManager } from '../managers/chat-execution.manager';
import type { AssembledContext } from '../types/context.types';
import type { ExecutionOptions } from '../types/execution-options.types';
import type { RuntimeV2BoundInput } from '../types/runtime-v2-store.types';
import { fitContextToInputLimit } from '../utilities/runtime-v2-input-limit.utility';
import { AccessControlService } from './access-control.service';

/**
 * The plan says how large one call may be and auth refuses a larger one. An
 * agent run grows with every step, so its prompt is fitted before the hold.
 */
@Injectable()
export class RuntimeV2InputLimitService {
  private readonly logger = new Logger(RuntimeV2InputLimitService.name);

  constructor(
    private readonly access: AccessControlService,
    private readonly execution: ChatExecutionManager,
  ) {}

  async fit(
    binding: RuntimeV2BoundInput,
    context: AssembledContext,
    options: ExecutionOptions,
  ): Promise<AssembledContext> {
    const limit = await this.access.agentInputTokenLimit(binding.ownerId, binding.provider);
    if (limit === null) return context;
    // The same figure the credit hold sends, so what passes here passes there.
    const measure = (candidate: AssembledContext): number =>
      this.execution.heldPromptTokens(binding.provider, candidate, options);
    const fitted = fitContextToInputLimit(context, limit, measure, binding.messageId);
    if (fitted !== context) {
      this.logger.log(
        `fit: run ${binding.runId} prompt shortened to ${String(measure(fitted))}/${String(limit)} input tokens`,
      );
    }
    return fitted;
  }
}
