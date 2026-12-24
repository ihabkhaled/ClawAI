import { Injectable } from '@nestjs/common';
import { modelMatchKey } from '@claw/shared-utilities';

import { ModelCapabilityClient } from '../clients/model-capability.client';
import type { ToolDefinitionDto } from '../dto/runtime-v2.dto';
import type { ExecutionOptions } from '../types/execution-options.types';
import { runtimeV2TurnExecutionOptions } from '../utilities/runtime-v2-native-tools.utility';

/**
 * How an agent run's tools reach one model: natively when the provider or the model's catalog row proves it takes
 * them, written in the prompt otherwise. A model whose vendor refused them is remembered for the life of this
 * process, so a wrong catalog row costs one unpaid request and not one per turn.
 */
@Injectable()
export class RuntimeV2ToolLaneService {
  private readonly refused = new Set<string>();

  constructor(private readonly capabilities: ModelCapabilityClient) {}

  async executionOptions(
    provider: string,
    model: string,
    definitions: readonly ToolDefinitionDto[],
  ): Promise<ExecutionOptions> {
    const options = runtimeV2TurnExecutionOptions(definitions);
    if (definitions.length === 0) return options;
    if (this.refused.has(modelMatchKey(provider, model))) {
      return { ...options, nativeToolsOff: true };
    }
    return (await this.capabilities.resolveSupportsTools(provider, model))
      ? { ...options, nativeToolsProven: true }
      : options;
  }

  recordRefusal(provider: string, model: string): void {
    this.refused.add(modelMatchKey(provider, model));
  }
}
