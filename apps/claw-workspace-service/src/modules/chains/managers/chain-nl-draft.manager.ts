import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { PaygSurface } from '@claw/shared-types';

import { AppConfig } from '../../../app/config/app.config';
import { BusinessException } from '../../../common/errors/business.exception';
import { AI_ACTION_FALLBACK_LOCAL_PROVIDER } from '../../ai-actions/constants/ai-action-prompts.constants';
import { AI_ACTION_WORKFLOW_CHAIN_DRAFT } from '../../ai-actions/constants/model-catalog.constants';
import { ModelCatalogResolverManager } from '../../ai-actions/managers/model-catalog-resolver.manager';
import type { ModelChoice } from '../../ai-actions/types/ai-action.types';
import { callCloudGenerate } from '../../ai-actions/utilities/cloud-generation-client.utility';
import { callOllamaGenerate } from '../../ai-actions/utilities/ollama-generation-client.utility';
import { tokenQuotaRefusalCode } from '../../ai-actions/utilities/token-quota.utility';
import { TOKEN_QUOTA_MESSAGE_KEY } from '../../ai-actions/constants/token-quota.constants';
import { LocalGenerationMeterManager } from '../../ai-actions/managers/local-generation-meter.manager';
import { WorkspaceConnectorRepository } from '../../workspace/repositories/workspace-connector.repository';
import {
  MAX_NL_DRAFT_ATTEMPTS_PER_MODEL,
  NL_DRAFT_OVERALL_DEADLINE_MS,
} from '../constants/chain-nl-draft.constants';
import { chainDslSchema } from '../dto/chain.dto';
import type { ChainDsl } from '../types/chain.types';
import {
  buildChainNlDraftPrompt,
  buildChainNlDraftRetryPrompt,
} from '../utilities/chain-nl-draft-prompt.utility';
import type { WorkspaceProvider } from '../../../common/enums/workspace-provider.enum';

/**
 * Phase 09 (scoped slice) — "NL → chain draft, human reviews and clicks
 * Run": turns a short natural-language request into an unpersisted
 * `ChainDsl` the caller can review, edit, and save via the existing
 * `POST /workspace/chains` (same manual-fill-in pattern Phase 07's
 * templates use for payload fields).
 *
 * Explicitly NOT built here: auto-triggering off a `WorkspaceEvent`
 * (nothing in this repo connects the event fabric to chain execution yet
 * — see the gap-map doc), and any guarantee that the model's JSON is
 * schema-valid on the first try (chat-service has no structured-output
 * mode — see chain-nl-draft-prompt.utility.ts) — hence the one retry with
 * the Zod error appended, then a clean failure rather than a fabricated
 * chain.
 */
@Injectable()
export class ChainNlDraftManager {
  private readonly logger = new Logger(ChainNlDraftManager.name);

  constructor(
    private readonly connectorRepo: WorkspaceConnectorRepository,
    private readonly modelResolver: ModelCatalogResolverManager,
    private readonly localMeter: LocalGenerationMeterManager,
  ) {}

  async draft(userId: string, prompt: string): Promise<ChainDsl> {
    const connectors = await this.loadAuthenticatedConnectors(userId);
    if (connectors.length === 0) {
      throw new BusinessException(
        'workspace.chain_nl_draft.no_connectors',
        'NO_CONNECTORS',
        HttpStatus.BAD_REQUEST,
      );
    }

    const { primary, fallbackChain } = await this.modelResolver.resolveDefaults({ userId });
    if (primary === null) {
      throw new BusinessException(
        'workspace.chain_nl_draft.no_model_available',
        'NO_MODEL_AVAILABLE',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    const models = [primary, ...fallbackChain];

    const { systemPrompt, userPrompt } = buildChainNlDraftPrompt(connectors, prompt);
    const connectorIds = new Set(connectors.map((c) => c.id));

    const deadlineAt = Date.now() + NL_DRAFT_OVERALL_DEADLINE_MS;
    let lastError = 'no attempt made';
    for (const model of models) {
      let currentUserPrompt = userPrompt;
      for (let attempt = 1; attempt <= MAX_NL_DRAFT_ATTEMPTS_PER_MODEL; attempt += 1) {
        if (Date.now() >= deadlineAt) {
          this.logger.warn(`draft: overall deadline reached; last failure — ${lastError}`);
          throw new BusinessException(
            'workspace.chain_nl_draft.timed_out',
            'CHAIN_NL_DRAFT_TIMED_OUT',
            HttpStatus.GATEWAY_TIMEOUT,
          );
        }
        try {
          const content = await this.generate(
            model,
            systemPrompt,
            currentUserPrompt,
            userId,
            deadlineAt,
          );
          const dsl = this.parseAndValidate(content, connectorIds);
          return dsl;
        } catch (error) {
          this.rethrowQuotaRefusal(error);
          lastError = error instanceof Error ? error.message : String(error);
          this.logger.warn(
            `draft: ${model.provider}/${model.model} attempt ${String(attempt)} failed — ${lastError}`,
          );
          currentUserPrompt = buildChainNlDraftRetryPrompt(userPrompt, lastError);
        }
      }
    }

    throw new BusinessException(
      'workspace.chain_nl_draft.failed',
      'CHAIN_NL_DRAFT_FAILED',
      HttpStatus.UNPROCESSABLE_ENTITY,
      { lastError },
    );
  }

  // A used-up allowance refuses every model alike: no retry and no next model.
  private rethrowQuotaRefusal(error: unknown): void {
    const code = tokenQuotaRefusalCode(error);
    if (code !== null) {
      throw new BusinessException(TOKEN_QUOTA_MESSAGE_KEY, code, HttpStatus.TOO_MANY_REQUESTS);
    }
  }

  private async loadAuthenticatedConnectors(
    userId: string,
  ): Promise<Array<{ id: string; provider: WorkspaceProvider }>> {
    const result = await this.connectorRepo.findAllByUser(userId, { page: 1, pageSize: 100 });
    return result.data
      .filter((c) => c.encryptedTokens !== null)
      .map((c) => ({ id: c.id, provider: c.provider as WorkspaceProvider }));
  }

  /**
   * One draft attempt against one model.
   *
   * `draft` runs this up to MAX_NL_DRAFT_ATTEMPTS_PER_MODEL times per model
   * across the whole fallback chain, and each pass is a separate paid provider
   * call — the retry re-asks with the Zod error appended, it does not replay the
   * first answer. So each is separately reserved inside chat-service; only the
   * local Ollama branch above is free.
   */
  private async generate(
    model: ModelChoice,
    systemPrompt: string,
    userPrompt: string,
    userId: string,
    deadlineAt: number,
  ): Promise<string> {
    const config = AppConfig.get();
    if (model.provider === AI_ACTION_FALLBACK_LOCAL_PROVIDER) {
      const prompt = `${systemPrompt}\n\n${userPrompt}`;
      const result = await this.localMeter.run({ userId, model: model.model, prompt }, async () =>
        callOllamaGenerate({
          baseUrl: config.OLLAMA_SERVICE_URL,
          model: model.model,
          prompt,
          timeoutMs: Math.min(
            config.AI_ACTION_REQUEST_TIMEOUT_MS,
            Math.max(1, deadlineAt - Date.now()),
          ),
        }),
      );
      return result.content;
    }
    const result = await callCloudGenerate({
      chatServiceUrl: config.CHAT_SERVICE_URL,
      provider: model.provider,
      model: model.model,
      systemPrompt,
      userPrompt,
      timeoutMs: Math.min(
        config.AI_ACTION_REQUEST_TIMEOUT_MS,
        Math.max(1, deadlineAt - Date.now()),
      ),
      userId,
      surface: PaygSurface.WORKSPACE_ACTION,
      workflow: AI_ACTION_WORKFLOW_CHAIN_DRAFT,
    });
    return result.content;
  }

  private parseAndValidate(content: string, connectorIds: Set<string>): ChainDsl {
    const stripped = content
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/```\s*$/i, '')
      .trim();

    let raw: unknown;
    try {
      raw = JSON.parse(stripped);
    } catch {
      throw new Error('response was not valid JSON');
    }

    // The model is explicitly allowed to say "nothing maps" via an empty
    // steps array — chainDslSchema itself requires >=1 step (a save-time
    // rule, not a draft-time one), so that specific shape is accepted here
    // without going through the stricter schema below.
    if (
      typeof raw === 'object' &&
      raw !== null &&
      'steps' in raw &&
      Array.isArray((raw as { steps: unknown }).steps) &&
      (raw as { steps: unknown[] }).steps.length === 0
    ) {
      return { steps: [] };
    }

    const parsed = chainDslSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error(`response did not match the chain schema: ${parsed.error.message}`);
    }

    const unknownConnector = parsed.data.steps.find((step) => !connectorIds.has(step.connectorId));
    if (unknownConnector !== undefined) {
      throw new Error(
        `step "${unknownConnector.id}" used connectorId "${unknownConnector.connectorId}", which is not one of the caller's connected accounts`,
      );
    }

    return parsed.data;
  }
}
