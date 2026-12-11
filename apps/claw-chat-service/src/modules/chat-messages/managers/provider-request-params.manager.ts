import { type Logger } from '@nestjs/common';
import type { ResolvedEffort, ResolvedSpeed } from '@claw/shared-types';
import { withObservedSpeed } from '@claw/shared-utilities';
import type { ThreadSettings } from '../types/execution.types';
import {
  buildObservedSpeed,
  isEffortDowngraded,
  isSpeedUnavailable,
  resolveExecutionEffort,
  resolveExecutionSpeed,
} from '../utilities/provider-effort.utility';
import { type ProviderToolDialect } from '../../../common/enums';
import { modelRejectsSamplingParams } from '../utilities/anthropic-sampling.utility';
import { SAMPLING_PARAMETER_TEMPERATURE } from '../constants/sampling-parameter.constants';
import { modelRejectsCustomTemperature } from '../utilities/openai-request-shape.utility';
import type { StreamExecutionInput, StreamExecutionResult } from '../types/stream-execution.types';
import type { ExecutionOptions } from '../types/execution-options.types';
import { type SamplingParameterSupportManager } from './sampling-parameter-support.manager';
import { speedPathForProtocol } from '../utilities/provider-request-shape.utility';

/**
 * The three request parameters a provider may refuse (effort, speed, temperature),
 * resolved the same way for every body shape.
 */
export class ProviderRequestParamsManager {
  constructor(
    private readonly logger: Logger,
    private readonly samplingSupport: SamplingParameterSupportManager,
  ) {}

  // Resolves the requested effort against what this exact model accepts and
  // writes the provider parameter, if any. A downgrade is logged at WARN
  // rather than applied silently: asking for MAX and quietly receiving `low`
  // is indistinguishable from a model that simply reasoned less, and the user
  // paid for the former.
  resolveEffortForDialect(
    executionOptions: ExecutionOptions | undefined,
    dialect: ProviderToolDialect,
  ): ResolvedEffort | undefined {
    const resolved = resolveExecutionEffort(executionOptions, dialect);
    if (resolved === undefined) {
      return undefined;
    }
    if (isEffortDowngraded(resolved)) {
      this.logger.warn(
        `resolveEffortForDialect: requested ${resolved.requested} resolved to ${resolved.resolvedProfile} (${resolved.resolutionKind}) — ${resolved.warning ?? 'no detail'}`,
      );
    } else if (resolved.warning !== undefined) {
      this.logger.debug(`resolveEffortForDialect: ${resolved.warning}`);
    }
    return resolved;
  }

  // Resolves the requested speed tier. An unavailable tier is logged at WARN
  // and leaves the request at standard service with a 1x multiplier — never a
  // 2x label on a standard run, which would both mislead the user and
  // over-reserve cost for throughput nobody received.
  // Reports what the speed contract granted, with MEASURED throughput attached
  // when the stream actually measured it. Absent when no tier was requested,
  // so ordinary responses are unchanged.
  buildSpeedReport(
    base: Omit<StreamExecutionInput, 'abortSignal'>,
    result: StreamExecutionResult,
    executionOptions: ExecutionOptions | undefined,
  ): { speed?: ResolvedSpeed } {
    const resolved = resolveExecutionSpeed(executionOptions, speedPathForProtocol(base.protocol));
    if (resolved === undefined) {
      return {};
    }
    const observed = buildObservedSpeed(
      result.finalMetrics?.timeToFirstTokenMs,
      result.finalMetrics?.tokensPerSecond,
      Date.now() - base.startMs,
    );
    return { speed: withObservedSpeed(resolved, observed) };
  }

  resolveSpeedForLane(
    executionOptions: ExecutionOptions | undefined,
    parameterPath: string | undefined,
  ): ResolvedSpeed | undefined {
    const resolved = resolveExecutionSpeed(executionOptions, parameterPath);
    if (resolved === undefined) {
      return undefined;
    }
    if (isSpeedUnavailable(resolved)) {
      this.logger.warn(
        `resolveSpeedForLane: requested ${resolved.requested} unavailable — running standard at ${String(resolved.resourceMultiplier)}x. ${resolved.warning ?? ''}`,
      );
    }
    return resolved;
  }

  // The temperature to actually send, or undefined to send none.
  //
  // A model that has dropped sampling rejects the whole request rather than
  // ignoring the parameter, so an unsupported temperature has to be left out
  // instead of passed through. Silence would be worse than the 400 it prevents,
  // hence the log line: the answer really is less deterministic than the
  // thread's setting asks for.
  //
  // Three sources say a model rejects it: the static family list, the OpenAI
  // default-only list, and what a provider refusal taught this process
  // (`samplingSupport`, recorded by the chokepoint's one retry).
  resolveTemperature(
    model: string,
    threadSettings: ThreadSettings | undefined,
    caller: string,
  ): number | undefined {
    const temperature = threadSettings?.temperature;
    if (temperature === null || temperature === undefined) {
      return undefined;
    }
    if (
      modelRejectsSamplingParams(model) ||
      modelRejectsCustomTemperature(model) ||
      this.samplingSupport.rejects(model, SAMPLING_PARAMETER_TEMPERATURE)
    ) {
      this.logger.debug(`${caller}: omitting temperature — ${model} rejects sampling params`);
      return undefined;
    }
    this.logger.debug(`${caller}: applying temperature=${String(temperature)}`);
    return temperature;
  }
}
