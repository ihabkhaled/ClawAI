import { Logger } from '@nestjs/common';
import { PaygSurface } from '@claw/shared-types';
import type { PaygHold } from '@claw/shared-entitlements';
import { declaredHost } from '@claw/shared-utilities';
import { randomUUID } from 'node:crypto';
import { AppConfig } from '../../../app/config/app.config';
import { OLLAMA_CONNECTOR_PROVIDER } from '../../../common/constants';
import { HARD_MAX_OUTPUT_TOKENS } from '../constants/execution-fast-path.constants';
import {
  INTERNAL_GENERATE_BUFFERED_MAX_MS,
  INTERNAL_GENERATE_IMAGE_PROMPT_TOKENS,
  INTERNAL_GENERATE_PLAN_GATED_SURFACES,
  INTERNAL_GENERATE_QUOTA_ONLY_SURFACES,
} from '../constants/internal-generate.constants';
import { computeDefaultMaxTokensForProvider } from '../constants/output-token-bounds.constants';
import { PAYG_WORKFLOW_INTERNAL_GENERATE } from '../constants/payg.constants';
import { InternalGenerateSettlement } from '../enums/internal-generate-settlement.enum';
import type { AccessControlService } from '../services/access-control.service';
import type {
  InternalGenerateArgs,
  InternalGenerateEffortDefaults,
  InternalGenerateResponse,
  InternalGenerateStreamOptions,
  PreparedInternalGenerate,
  ProviderConfigResolver,
} from '../types/internal-generate.types';
import { internalGenerateThinking } from '../utilities/internal-generate-thinking.utility';
import { isEffortRejection } from '../utilities/turn-effort.utility';
import { normalizePaygProvider, paygUnmeteredHold } from '../utilities/payg-metering.utility';
import { estimateTokensFromText } from '../utilities/token-estimator.utility';
import type { InternalGenerateSettlementManager } from './internal-generate-settlement.manager';
import type { InternalGenerateTransportManager } from './internal-generate-transport.manager';

/**
 * One completion for another service: plan gate, connector, credit hold, then
 * the provider hop (transport) and the settlement. The order is the contract -
 * nothing is dialled before the hold is taken.
 */
export class InternalGenerateManager {
  private readonly logger = new Logger(InternalGenerateManager.name);

  constructor(
    private readonly accessControlService: AccessControlService,
    private readonly resolveProviderConfig: ProviderConfigResolver,
    private readonly transport: InternalGenerateTransportManager,
    private readonly settlement: InternalGenerateSettlementManager,
    private readonly effortDefaults?: InternalGenerateEffortDefaults,
  ) {}

  /**
   * One buffered completion for another service, outside the chat pipeline.
   *
   * `userId` and `surface` are REQUIRED, and that is the whole point of this
   * signature. This method had neither: workspace-service's AI actions,
   * multi-model review, chain drafting and implementation handoff all reach a
   * paid provider through here, and with nobody to bill and no surface to
   * record, every one of them was free and anonymous spend (audit U1, U8-U10,
   * U12). Making them required is a breaking contract change on purpose - an
   * optional user id would have been silently omitted by exactly the callers
   * that most need it.
   *
   * The reply carries `costMicroUsd` for a pay-as-you-go user (and only then),
   * read from the settled outcome - never an estimate.
   */
  async generateOnce(args: InternalGenerateArgs): Promise<InternalGenerateResponse> {
    return this.withEffortRetry(args, async (request, bare) => {
      const prepared = await this.prepareInternalGenerate(request, bare);
      return {
        prepared,
        answer: async () => {
          const parsed = await this.transport.postGenerateOnce({
            prepared,
            body: this.transport.buildInternalGenerateBody(prepared, request.thinking, false),
            startTime: Date.now(),
            timeoutMs: AppConfig.get().OLLAMA_GENERATE_TIMEOUT_MS,
          });
          return this.settlement.settleInternalGenerate(request, prepared.hold, parsed);
        },
      };
    });
  }

  /**
   * The same completion as `generateOnce`, read from the provider as a stream
   * so the caller can tell a model that is still working from one that is stuck
   * (ADR-175).
   *
   * Reserve, settle and release are exactly `generateOnce`'s: the hold is taken
   * before the provider is dialled, settled against measured usage on success,
   * and released on any failure. What differs is the clock. The provider call is
   * aborted after INTERNAL_GENERATE_IDLE_TIMEOUT_MS of silence (reset by every
   * chunk, thinking included) or INTERNAL_GENERATE_MAX_TOTAL_MS in all, and
   * when the caller's signal aborts. A provider whose connector says it cannot
   * stream falls back to one buffered call under
   * INTERNAL_GENERATE_BUFFERED_MAX_MS and sends no activity at all.
   */
  async generateOnceStream(
    args: InternalGenerateArgs,
    options: InternalGenerateStreamOptions,
  ): Promise<InternalGenerateResponse> {
    return this.withEffortRetry(args, async (request, bare) => {
      const prepared = await this.prepareInternalGenerate(request, bare);
      return {
        prepared,
        answer: async () => {
          const startTime = Date.now();
          const response = prepared.streaming
            ? await this.transport.streamGenerateOnce({ prepared, request, startTime, options })
            : await this.transport.postGenerateOnce({
                prepared,
                body: this.transport.buildInternalGenerateBody(prepared, request.thinking, false),
                startTime,
                timeoutMs: INTERNAL_GENERATE_BUFFERED_MAX_MS,
                clientSignal: options.signal,
              });
          return this.settlement.settleInternalGenerate(request, prepared.hold, response);
        },
      };
    });
  }

  /**
   * One more attempt, with no effort field and its own hold, when the provider refused the level this call chose
   * by itself. The refused attempt's hold was already released by the transport.
   */
  private async withEffortRetry(
    args: InternalGenerateArgs,
    start: (
      request: InternalGenerateArgs,
      bare: boolean,
    ) => Promise<{
      prepared: PreparedInternalGenerate;
      answer: () => Promise<InternalGenerateResponse>;
    }>,
  ): Promise<InternalGenerateResponse> {
    const first = await start(args, false);
    const sent = first.prepared.defaultEffort;
    try {
      return await first.answer();
    } catch (error: unknown) {
      if (sent === undefined || !isEffortRejection(error, sent)) {
        throw error;
      }
      this.logger.warn(
        `generateOnce: ${args.provider}/${args.model} refused effort "${sent}"; asking again without it`,
      );
      this.effortDefaults?.refused(args.provider, args.model, sent);
      const again = await start(
        args.requestId === undefined ? args : { ...args, requestId: `${args.requestId}:no-effort` },
        true,
      );
      return again.answer();
    }
  }

  /** Nothing for a call that asked to think, that already carries a level, or that its caller settles. */
  private async defaultEffortFor(
    args: InternalGenerateArgs,
    pinned: string | undefined,
  ): Promise<string | undefined> {
    const leftAlone =
      args.thinking === true ||
      pinned !== undefined ||
      args.provider === OLLAMA_CONNECTOR_PROVIDER ||
      args.settlement === InternalGenerateSettlement.CALLER;
    return leftAlone ? undefined : this.effortDefaults?.resolve(args.provider, args.model);
  }

  // Surfaces with no model check upstream pass chat's own send gate before any money is held; a quota-only
  // surface passes just the token quota.
  private async assertInternalPlanGate(
    args: InternalGenerateArgs,
    promptTokens: number,
  ): Promise<void> {
    if (INTERNAL_GENERATE_QUOTA_ONLY_SURFACES.includes(args.surface)) {
      await this.accessControlService.assertCanSendMessage(args.userId, { promptTokens });
      return;
    }
    if (!INTERNAL_GENERATE_PLAN_GATED_SURFACES.includes(args.surface)) {
      return;
    }
    if (args.surface === PaygSurface.HIGHLIGHT_MODELS) {
      const pick = {
        provider: args.provider,
        model: args.model,
        promptTokens,
        hasImages: (args.images?.length ?? 0) > 0,
      };
      await (args.platformPaid === true
        ? this.accessControlService.assertCanUsePlatformHighlightPick(args.userId, pick)
        : this.accessControlService.assertCanUseHighlightPick(args.userId, pick));
      return;
    }
    await this.accessControlService.assertCanSendMessage(args.userId, {
      provider: args.provider,
      model: args.model,
      promptTokens,
    });
  }

  /**
   * Resolves the connector, sizes the request and takes the hold.
   *
   * Shared by both endpoints so they cannot disagree about what is reserved:
   * the connector is resolved first (a missing key costs nothing), then the
   * hold, then every later step runs under it.
   */
  private async prepareInternalGenerate(
    args: InternalGenerateArgs,
    bare: boolean,
  ): Promise<PreparedInternalGenerate> {
    const { provider, model, systemPrompt, userPrompt, maxTokens } = args;
    const { baseUrl, apiKey, gatewayHeaders, supportsStreaming } =
      await this.resolveProviderConfig(provider);
    const isOllamaConnector = provider === OLLAMA_CONNECTOR_PROVIDER;
    const promptTextForEstimate = `${systemPrompt}\n${userPrompt}`;
    const images = args.images ?? [];
    const imagePromptTokens = images.length * INTERNAL_GENERATE_IMAGE_PROMPT_TOKENS;
    const promptTokens = estimateTokensFromText(promptTextForEstimate) + imagePromptTokens;
    await this.assertInternalPlanGate(args, promptTokens);
    // Defensive default: same rationale as buildOllamaChatRequestBody — Ollama
    // Cloud's server-side num_predict default is too low for long answers.
    // Bug-hunt 2026-05-31, Fix 4 — pick the ctx baseline by provider so
    // local-ollama gets a tight 4_096 default and won't time out on CPU.
    const effectiveMaxTokens =
      maxTokens ??
      computeDefaultMaxTokensForProvider(provider, estimateTokensFromText(promptTextForEstimate));
    const thinkingSetting = internalGenerateThinking(args);
    const defaultEffort = bare
      ? undefined
      : await this.defaultEffortFor(args, thinkingSetting.reasoningEffort);
    // A model that cannot turn thinking off gets room for it. The user pays for thinking, so the room is held.
    const requestedMaxTokens = Math.min(
      effectiveMaxTokens + thinkingSetting.extraOutputTokens,
      HARD_MAX_OUTPUT_TOKENS,
    );
    const hold = await this.reserveInternalHold(args, promptTokens, requestedMaxTokens);
    return {
      hold,
      ...(thinkingSetting.reasoningEffort === undefined
        ? {}
        : { reasoningEffort: thinkingSetting.reasoningEffort }),
      ...(defaultEffort === undefined ? {} : { defaultEffort }),
      provider,
      model,
      // Cloud Ollama (and any other provider routed through the OLLAMA
      // connector) speaks the *native* Ollama chat API at `/api/chat`, not
      // the OpenAI-compat path. resolveOllamaConnectorBaseUrl already pins
      // baseUrl to end with `/api`, so the URL here is `${baseUrl}/chat`.
      url: isOllamaConnector ? `${baseUrl}/chat` : `${baseUrl}/chat/completions`,
      // Connector baseUrl, declared from the base rather than from `url`.
      allowedHosts: declaredHost(baseUrl),
      apiKey,
      ...(gatewayHeaders === undefined ? {} : { gatewayHeaders }),
      isOllamaConnector,
      streaming: supportsStreaming !== false,
      promptTextForEstimate,
      systemPrompt,
      userPrompt,
      images,
      imagePromptTokens,
      // Always the hold's ceiling, never the one we asked for.
      cappedMaxTokens: Math.min(requestedMaxTokens, hold.maxOutputTokens),
    };
  }

  /**
   * The user's credit hold. A platform-paid call takes none: no wallet moves, and the unmetered shape makes
   * every later finalize and release a no-op. Its output is bounded by the `maxTokens` the caller stated.
   */
  private async reserveInternalHold(
    args: InternalGenerateArgs,
    promptTokens: number,
    requestedMaxTokens: number,
  ): Promise<PaygHold> {
    if (args.platformPaid === true) {
      this.logger.log(
        `generateOnce: platform-paid surface=${args.surface} requestId=${args.requestId ?? 'none'} ${args.provider}/${args.model} maxTokens=${String(requestedMaxTokens)}`,
      );
      return paygUnmeteredHold(requestedMaxTokens);
    }
    return this.accessControlService.reserveCredit({
      userId: args.userId,
      requestId: args.requestId ?? randomUUID(),
      ...(args.threadJobBudgetId ? { threadJobBudgetId: args.threadJobBudgetId } : {}),
      provider: normalizePaygProvider(args.provider),
      model: args.model,
      surface: args.surface,
      workflow: args.workflow ?? PAYG_WORKFLOW_INTERNAL_GENERATE,
      promptTokens,
      cachedPromptTokens: 0,
      requestedMaxOutputTokens: requestedMaxTokens,
    });
  }
}
