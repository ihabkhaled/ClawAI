import { randomUUID } from 'node:crypto';
import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { BusinessException } from '../../../common/errors';
import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import { DeepResearchClient } from '../clients/deep-research.client';
import { DeepResearchFallbackModelClient } from '../clients/deep-research-fallback-model.client';
import {
  DEEP_RESEARCH_CONSENT_REQUIRED_CODE,
  DEEP_RESEARCH_DISCLOSURE_REFUSALS,
  DEEP_RESEARCH_MESSAGE_KEYS,
  DEEP_RESEARCH_MODEL_REQUIRED_CODE,
  DEEP_RESEARCH_NO_CREDIT_OR_LIMIT_CODE,
  DEEP_RESEARCH_PLACEHOLDER_TEXT,
  DEEP_RESEARCH_REFUSED_CODE,
  DEEP_RESEARCH_UNAVAILABLE_CODE,
} from '../constants/deep-research.constants';
import { DeepResearchMessageState } from '../enums/deep-research-state.enum';
import { DeepResearchReportLength } from '../enums/deep-research-report-length.enum';
import { ChatMessagesRepository } from '../repositories/chat-messages.repository';
import { ChatStreamService } from '../services/chat-stream.service';
import { DeepResearchIdPart, DeepResearchStartKind } from '../enums/deep-research-start-kind.enum';
import type {
  DeepResearchPreflight,
  DeepResearchReplayInput,
  DeepResearchStartInput,
  DeepResearchStartResult,
  DeepResearchStoredIds,
} from '../types/deep-research.types';
import { derivedId } from '../utilities/deep-research-derived-id.utility';
import { deepResearchMetadata } from '../utilities/deep-research-metadata.utility';
import { reportLanguageOf } from '../utilities/deep-research-language.utility';
import { narrationPart } from '../utilities/deep-research-narration.utility';
import { contextSummaryOf } from '../utilities/deep-research-suggestion.utility';
import { DeepResearchPreflightManager } from './deep-research-preflight.manager';
import type { ChatMessage } from '../../../generated/prisma';

/**
 * Starts a Deep research job from the user's own send (ADR-307). Only `ChatMessagesService.createMessage` calls it, and
 * only for a message whose mode the user picked as DEEP_RESEARCH: AUTO, a model, a tool call or a helper never gets here.
 *
 * Order is the contract: the model and the user's token allowance are checked, then research-service is asked to admit
 * the job (key `chat:<userMessageId>`), and only a STARTED answer stores anything. A refusal or a missing consent leaves
 * no message, no job and no charge, so a retry with `confirmedPaid` cannot double anything. No model is called here.
 */
@Injectable()
export class DeepResearchStartManager {
  private readonly logger = new Logger(DeepResearchStartManager.name);

  constructor(
    private readonly client: DeepResearchClient,
    private readonly preflight: DeepResearchPreflightManager,
    private readonly messages: ChatMessagesRepository,
    private readonly streams: ChatStreamService,
    private readonly fallbackModel: DeepResearchFallbackModelClient,
    @Optional() private readonly settings?: CachedSettingsReader,
  ) {}

  /** The user message a retry of the same send already stored, so the retry returns it instead of starting again. */
  async replayOf(input: DeepResearchReplayInput): Promise<ChatMessage | null> {
    if (input.clientRequestId === undefined) {
      return null;
    }
    const existing = await this.messages.findById(
      derivedId(input.userId, input.clientRequestId, DeepResearchIdPart.USER),
    );
    return existing !== null && existing.threadId === input.threadId ? existing : null;
  }

  async start(input: DeepResearchStartInput): Promise<ChatMessage> {
    const replay = await this.replayOf(input);
    if (replay !== null) {
      return replay;
    }
    const picked = await this.pickModel(input);
    const { provider, model } = picked;
    const checked = await this.preflight.assertCanWrite(
      input.userId,
      provider,
      model,
      input.reportLength ?? DeepResearchReportLength.FULL,
    );
    // The language the report is written in: asked for in the message, else the message's own (plan A9).
    const language = reportLanguageOf(input.topic, input.recentTurns);

    // The job key is chat:<userMessageId>, so a retry that carries the same clientRequestId derives the same ids.
    const userMessageId =
      input.clientRequestId === undefined
        ? randomUUID()
        : derivedId(input.userId, input.clientRequestId, DeepResearchIdPart.USER);
    const assistantMessageId =
      input.clientRequestId === undefined
        ? randomUUID()
        : derivedId(input.userId, input.clientRequestId, DeepResearchIdPart.ASSISTANT);
    const result = await this.ask(input, {
      userMessageId,
      assistantMessageId,
      provider,
      model,
      language,
    });
    if (result.kind === DeepResearchStartKind.CONSENT) {
      throw new BusinessException(
        'This job is over your monthly Deep research count. Confirm that it costs from your credit to continue.',
        DEEP_RESEARCH_CONSENT_REQUIRED_CODE,
        HttpStatus.CONFLICT,
        DEEP_RESEARCH_MESSAGE_KEYS.consent,
        {
          priceMicroUsd: result.priceMicroUsd,
          ...(result.budget === undefined ? {} : { budget: result.budget }),
        },
      );
    }
    if (result.kind === DeepResearchStartKind.REFUSED) {
      throw this.refusal(result.code, result.status);
    }
    return this.store(input, {
      userMessageId,
      assistantMessageId,
      provider,
      model,
      jobId: result.jobId,
      language,
      // Only a smaller report is remembered: a full one takes its words from the plan size when it is written.
      reportWords:
        checked.reportLength === DeepResearchReportLength.SMALL ? checked.reportWords : undefined,
    });
  }

  /**
   * The check the AUTO suggestion carries (plan 0.2 item 8): the model that would write if the user clicks it (their
   * usual model in this chat, else the admin's first writer they may use), with its warnings and its token estimate.
   * Null when no writer exists; the caller then suggests without a check. Spends nothing.
   */
  async suggestionPreflight(
    userId: string,
    defaultModel: { provider: string; model: string } | undefined,
  ): Promise<DeepResearchPreflight | null> {
    const writer = await this.writerFor(userId, undefined, defaultModel);
    return writer === null ? null : this.preflight.check(userId, writer.provider, writer.model);
  }

  private async ask(
    input: DeepResearchStartInput,
    ids: {
      userMessageId: string;
      assistantMessageId: string;
      provider: string;
      model: string;
      language: string | undefined;
    },
  ): Promise<DeepResearchStartResult> {
    const timeoutMs = this.timeoutMs();
    const summary = contextSummaryOf(input.recentTurns);
    try {
      return await this.client.startJob(
        {
          userId: input.userId,
          threadId: input.threadId,
          userMessageId: ids.userMessageId,
          assistantMessageId: ids.assistantMessageId,
          topic: input.topic,
          ...(summary === undefined ? {} : { contextSummary: summary }),
          ...(ids.language === undefined ? {} : { language: ids.language }),
          ...(input.focus === undefined ? {} : { focus: input.focus }),
          ...input.scope,
          model: { provider: ids.provider, model: ids.model },
          confirmedPaid: input.confirmedPaid,
          ...(input.confirmedPaid && input.confirmedPriceMicroUsd !== undefined
            ? { confirmedPriceMicroUsd: input.confirmedPriceMicroUsd }
            : {}),
          ...(input.budgetMicroUsd === undefined ? {} : { budgetMicroUsd: input.budgetMicroUsd }),
          ...(input.budgetMicroUsd === undefined || input.options === undefined
            ? {}
            : { options: input.options }),
          ...(input.disclosureConsent === undefined
            ? {}
            : { disclosureConsent: input.disclosureConsent }),
        },
        timeoutMs,
      );
    } catch (error: unknown) {
      this.logger.warn(
        `ask: research-service did not answer - ${error instanceof Error ? error.message : 'error'}`,
      );
      throw new BusinessException(
        'Deep research did not answer in time, so we could not confirm whether the job started. Press send again: the same request is never charged twice.',
        DEEP_RESEARCH_UNAVAILABLE_CODE,
        HttpStatus.SERVICE_UNAVAILABLE,
        DEEP_RESEARCH_MESSAGE_KEYS.unavailable,
      );
    }
  }

  private timeoutMs(): number {
    return readChatSetting(this.settings, chatSettingsRegistry.settings.deepResearchStartTimeoutMs);
  }

  /**
   * The model that writes: the one the user picked; else the model they usually write with in this chat (the Deep
   * research page and an AUTO suggestion pick none), when they may still use it; else the first writer the admin listed
   * that their plan may use. Null when there is none, and the caller says so.
   */
  private async writerFor(
    userId: string,
    picked: { provider: string | undefined; model: string | undefined } | undefined,
    defaultModel: { provider: string; model: string } | undefined,
  ): Promise<{ provider: string; model: string } | null> {
    if (picked?.provider !== undefined && picked.model !== undefined) {
      return { provider: picked.provider, model: picked.model };
    }
    if (defaultModel !== undefined && (await this.fallbackModel.isUsable(userId, defaultModel))) {
      return defaultModel;
    }
    return this.fallbackModel.resolve(userId, null);
  }

  private async pickModel(
    input: DeepResearchStartInput,
  ): Promise<{ provider: string; model: string }> {
    const writer = await this.writerFor(
      input.userId,
      { provider: input.provider, model: input.model },
      input.defaultModel,
    );
    if (writer !== null) {
      return writer;
    }
    throw new BusinessException(
      'Pick a model from the model list to run Deep research. The model you pick writes the report.',
      DEEP_RESEARCH_MODEL_REQUIRED_CODE,
      HttpStatus.BAD_REQUEST,
      DEEP_RESEARCH_MESSAGE_KEYS.modelRequired,
    );
  }

  private refusal(code: string, status: number): BusinessException {
    if (code === DEEP_RESEARCH_NO_CREDIT_OR_LIMIT_CODE) {
      return new BusinessException(
        'You have no credit or monthly limit for Deep research.',
        DEEP_RESEARCH_NO_CREDIT_OR_LIMIT_CODE,
        HttpStatus.PAYMENT_REQUIRED,
        DEEP_RESEARCH_MESSAGE_KEYS.noCredit,
      );
    }
    const privacy = DEEP_RESEARCH_DISCLOSURE_REFUSALS.get(code);
    if (privacy !== undefined) {
      return new BusinessException(
        privacy.message,
        privacy.code,
        HttpStatus.CONFLICT,
        privacy.messageKey,
      );
    }
    return new BusinessException(
      'Deep research could not start.',
      DEEP_RESEARCH_REFUSED_CODE,
      status === Number(HttpStatus.FORBIDDEN) ? HttpStatus.FORBIDDEN : HttpStatus.BAD_REQUEST,
      DEEP_RESEARCH_MESSAGE_KEYS.refused,
      { reason: code },
    );
  }

  /** The job exists: store the user's message and the placeholder that carries the job id. */
  private async store(
    input: DeepResearchStartInput,
    ids: DeepResearchStoredIds,
  ): Promise<ChatMessage> {
    try {
      return await this.storeBoth(input, ids);
    } catch (error: unknown) {
      // A job with no message to show it would run and be charged for nothing: end it before the error leaves.
      await this.client.cancelJob(ids.jobId, input.userId, this.timeoutMs());
      throw error;
    }
  }

  private async storeBoth(
    input: DeepResearchStartInput,
    ids: DeepResearchStoredIds,
  ): Promise<ChatMessage> {
    const userMessage = await input.storeUserMessage(ids.userMessageId);
    await this.messages.create({
      id: ids.assistantMessageId,
      threadId: input.threadId,
      role: 'ASSISTANT',
      content: DEEP_RESEARCH_PLACEHOLDER_TEXT,
      provider: ids.provider,
      model: ids.model,
      metadata: deepResearchMetadata({
        jobId: ids.jobId,
        state: DeepResearchMessageState.RESEARCHING,
        provider: ids.provider,
        model: ids.model,
        ...(ids.language === undefined ? {} : { language: ids.language }),
        ...(ids.reportWords === undefined ? {} : { reportWords: ids.reportWords }),
        ...narrationPart('PLANNING'),
        ...(input.surface === undefined ? {} : { surface: input.surface }),
      }),
    });
    // The chat reloads its messages on a completion frame; this is the one that shows the card.
    this.streams.emitCompletion(input.threadId, ids.provider, ids.model);
    return userMessage;
  }
}
