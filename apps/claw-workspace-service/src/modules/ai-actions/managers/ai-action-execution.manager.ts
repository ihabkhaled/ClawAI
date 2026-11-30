import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { PaygSurface } from '@claw/shared-types';

import { AppConfig } from '../../../app/config/app.config';
import { AiActionMode, AiActionPrivacyClass } from '../../../common/enums/ai-action-kind.enum';
import { BusinessException } from '../../../common/errors/business.exception';
import {
  AI_ACTION_FALLBACK_LOCAL_PROVIDER,
  LEARNED_PREFERENCES_PROMPT_LIMIT,
} from '../constants/ai-action-prompts.constants';
import { AI_ACTION_WORKFLOW_RUN } from '../constants/model-catalog.constants';
import { AutomationPreferenceService } from '../services/automation-preference.service';
import type {
  AiActionResult,
  CloudGenerateOutput,
  ModelChoice,
  RunAiActionInput,
} from '../types/ai-action.types';
import { buildAiActionPrompt, combineSystemAndUser } from '../utilities/ai-action-prompt.utility';
import { callCloudGenerate } from '../utilities/cloud-generation-client.utility';
import { describeUpstreamFailure } from '../utilities/upstream-failure.utility';
import { callOllamaGenerate } from '../utilities/ollama-generation-client.utility';
import { tokenQuotaRefusalCode } from '../utilities/token-quota.utility';
import { TOKEN_QUOTA_MESSAGE_KEY } from '../constants/token-quota.constants';
import { LocalGenerationMeterManager } from './local-generation-meter.manager';

import { AutoRouterManager } from './auto-router.manager';
import { ModelCatalogResolverManager } from './model-catalog-resolver.manager';

@Injectable()
export class AiActionExecutionManager {
  private readonly logger = new Logger(AiActionExecutionManager.name);

  constructor(
    private readonly router: AutoRouterManager,
    private readonly resolver: ModelCatalogResolverManager,
    private readonly automationPreferences: AutomationPreferenceService,
    private readonly localMeter: LocalGenerationMeterManager,
  ) {}

  async run(input: RunAiActionInput): Promise<AiActionResult> {
    const resolution = await this.router.resolve({
      actionKind: input.actionKind,
      privacyClass: input.privacyClass,
      preferredModel: input.preferredModel,
      userId: input.userId,
    });
    const learnedPreferences = await this.loadLearnedPreferences(input);
    const { systemPrompt, userPrompt } = buildAiActionPrompt(
      input.actionKind,
      input.context,
      learnedPreferences,
    );
    const started = Date.now();
    const modelsToTry = await this.buildAttemptChain(
      resolution.primary,
      resolution.fallbackChain,
      resolution.mode,
      input.userId,
      input.privacyClass,
    );
    let lastError: Error | undefined;
    for (const model of modelsToTry) {
      try {
        this.logger.log(
          `run: action=${input.actionKind} provider=${model.provider} model=${model.model}`,
        );
        const generation = await this.executeGeneration(
          model,
          systemPrompt,
          userPrompt,
          input.userId,
        );
        return {
          content: generation.content,
          generatedBy: {
            provider: model.provider,
            model: model.model,
            displayName: model.displayName,
            mode: resolution.mode,
            fallbackChain: resolution.fallbackChain,
          },
          durationMs: Date.now() - started,
          inputTokens: generation.inputTokens,
          outputTokens: generation.outputTokens,
        };
      } catch (error) {
        // A used-up allowance refuses every model alike: say so, with the code, and try no other.
        this.rethrowQuotaRefusal(error);
        lastError = error instanceof Error ? error : new Error(String(error));
        this.logger.warn(
          `run: ${model.provider}/${model.model} failed — ${lastError.message} — trying next`,
        );
      }
    }
    // Surface upstream errors to the user with a 4xx (so the frontend's
    // ApiClient doesn't mask the message as a generic 5xx). 422 is the
    // closest match: the request was well-formed, but the upstream LLM
    // provider couldn't fulfil it (subscription required, rate-limited,
    // model unavailable, aborted by timeout, etc).
    const userMessage = this.summariseUpstreamFailure(modelsToTry, lastError);
    throw new BusinessException(
      userMessage,
      'AI_ACTION_UPSTREAM_FAILED',
      HttpStatus.UNPROCESSABLE_ENTITY,
      {
        triedModels: modelsToTry.map((m) => `${m.provider}/${m.model}`),
        upstreamCode: describeUpstreamFailure(lastError).code,
      },
    );
  }

  private rethrowQuotaRefusal(error: unknown): void {
    const code = tokenQuotaRefusalCode(error);
    if (code !== null) {
      throw new BusinessException(TOKEN_QUOTA_MESSAGE_KEY, code, HttpStatus.TOO_MANY_REQUESTS);
    }
  }

  // Builds a one-line, user-readable explanation of why the AI call failed.
  // Never echoes an upstream body; see describeUpstreamFailure.
  private summariseUpstreamFailure(
    modelsToTry: ModelChoice[],
    lastError: Error | undefined,
  ): string {
    const tried = modelsToTry.map((m) => `${m.provider}/${m.model}`).join(', ');
    if (lastError === undefined) {
      return `All models exhausted with no error captured (tried: ${tried})`;
    }
    const upstream = describeUpstreamFailure(lastError).message;
    const last = `${modelsToTry.at(-1)?.provider}/${modelsToTry.at(-1)?.model}`;
    return modelsToTry.length === 1
      ? `${last}: ${upstream}`
      : `All ${String(modelsToTry.length)} models failed. Last error from ${last}: ${upstream}`;
  }

  private async buildAttemptChain(
    primary: ModelChoice,
    declaredFallbacks: ModelChoice[],
    mode: AiActionMode,
    userId: string,
    privacyClass: AiActionPrivacyClass,
  ): Promise<ModelChoice[]> {
    const chain = [primary, ...declaredFallbacks];
    // MANUAL mode = user explicitly picked a model. Respect it: don't
    // tack on a safety-net fallback that would silently swap to a slow
    // local model (e.g. gemma3:27b) when the chosen model rate-limits or
    // returns a subscription error. The upstream error should surface so
    // the user can pick a different model — not get a 90s mystery wait.
    if (mode === AiActionMode.MANUAL) {
      return chain;
    }
    const safetyNet = await this.resolver.resolveDefaults({ preferLocal: true, userId });
    // PRIVATE content never leaves the host: the router already stripped cloud
    // entries, so the safety net must not put them back.
    const allowed = (candidate: ModelChoice): boolean =>
      privacyClass !== AiActionPrivacyClass.PRIVATE ||
      candidate.provider === AI_ACTION_FALLBACK_LOCAL_PROVIDER;
    const additions: ModelChoice[] = [];
    if (
      safetyNet.primary !== null &&
      allowed(safetyNet.primary) &&
      !this.alreadyInChain(chain, safetyNet.primary)
    ) {
      additions.push(safetyNet.primary);
    }
    for (const candidate of safetyNet.fallbackChain) {
      if (allowed(candidate) && !this.alreadyInChain([...chain, ...additions], candidate)) {
        additions.push(candidate);
      }
    }
    return [...chain, ...additions];
  }

  private alreadyInChain(chain: ModelChoice[], candidate: ModelChoice): boolean {
    return chain.some((c) => c.provider === candidate.provider && c.model === candidate.model);
  }

  // Phase 11 — best-effort: a memory-service hiccup must never block AI
  // action generation, so this always resolves (fetchLearned itself never
  // throws — see AutomationPreferenceService).
  private async loadLearnedPreferences(input: RunAiActionInput): Promise<string[]> {
    const items = await this.automationPreferences.fetchLearned(
      input.userId,
      input.actionKind,
      LEARNED_PREFERENCES_PROMPT_LIMIT,
    );
    return items.map((item) => item.content);
  }

  /**
   * One attempt against one model.
   *
   * The local (Ollama) branch runs on the operator's own hardware: no credit, but
   * its tokens are checked and counted on the user's allowance. The cloud branch hands `userId` to chat-service, which takes the
   * PAYG reservation around the provider call it owns — the meter is NOT invoked
   * here, because a second hold on the same provider call would charge this
   * action twice (D5).
   *
   * Note that `run` calls this once per model in the fallback chain, so a chain
   * of three cloud models is three separate paid calls and three separate
   * reservations. That is correct: each one really is a provider request.
   */
  private async executeGeneration(
    model: ModelChoice,
    systemPrompt: string,
    userPrompt: string,
    userId: string,
  ): Promise<CloudGenerateOutput> {
    const config = AppConfig.get();
    if (model.provider === AI_ACTION_FALLBACK_LOCAL_PROVIDER) {
      const prompt = combineSystemAndUser(systemPrompt, userPrompt);
      const result = await this.localMeter.run({ userId, model: model.model, prompt }, async () =>
        callOllamaGenerate({
          baseUrl: config.OLLAMA_SERVICE_URL,
          model: model.model,
          prompt,
          timeoutMs: config.AI_ACTION_REQUEST_TIMEOUT_MS,
        }),
      );
      return {
        content: result.content,
        inputTokens: result.promptEvalCount,
        outputTokens: result.evalCount,
      };
    }
    return callCloudGenerate({
      chatServiceUrl: config.CHAT_SERVICE_URL,
      provider: model.provider,
      model: model.model,
      systemPrompt,
      userPrompt,
      timeoutMs: config.AI_ACTION_REQUEST_TIMEOUT_MS,
      userId,
      surface: PaygSurface.WORKSPACE_ACTION,
      workflow: AI_ACTION_WORKFLOW_RUN,
    });
  }
}
