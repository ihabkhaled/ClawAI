import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { BusinessException, EntityNotFoundException } from '../../../common/errors';
import { ChatThreadsRepository } from '../../chat-threads/repositories/chat-threads.repository';
import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import { PLUGIN_TAINT_METADATA_KEY } from '../constants/plugin-tools.constants';
import { ModelContextWindowClient } from '../clients/model-context-window.client';
import {
  DEEP_RESEARCH_CHARS_PER_TOKEN,
  DEEP_RESEARCH_MESSAGE_KEYS,
  DEEP_RESEARCH_NOT_FINISHED_CODE,
  DEEP_RESEARCH_STREAM_RUN_PREFIX,
  DEEP_RESEARCH_SUMMARY_MESSAGE_TYPE,
} from '../constants/deep-research.constants';
import { DeepResearchMessageState } from '../enums/deep-research-state.enum';
import { DeepResearchReportLength } from '../enums/deep-research-report-length.enum';
import { DeepResearchRewriteResult } from '../enums/deep-research-writer-outcome.enum';
import { DeepResearchReportWriterManager } from '../managers/deep-research-report-writer.manager';
import { DeepResearchPreflightManager } from '../managers/deep-research-preflight.manager';
import { DeepResearchModelRunnerManager } from '../managers/deep-research-model-runner.manager';
import { ChatMessagesRepository } from '../repositories/chat-messages.repository';
import type { DeepResearchPreflight } from '../types/deep-research.types';
import { evidenceBudgetTokens } from '../utilities/deep-research-evidence.utility';
import { readDeepResearchMeta } from '../utilities/deep-research-metadata.utility';
import { reportDigestPrompt, reportSystemPrompt } from '../utilities/deep-research-prompt.utility';
import { type ChatMessage } from '../../../generated/prisma';
import { ChatStreamService } from './chat-stream.service';
import { StreamCancellationService } from './stream-cancellation.service';

/** The user-facing actions around a Deep research report: the model check, Stop, and the short version. */
@Injectable()
export class DeepResearchChatService {
  constructor(
    private readonly preflight: DeepResearchPreflightManager,
    private readonly messages: ChatMessagesRepository,
    private readonly threads: ChatThreadsRepository,
    private readonly runner: DeepResearchModelRunnerManager,
    private readonly contextWindow: ModelContextWindowClient,
    private readonly cancellation: StreamCancellationService,
    private readonly streams: ChatStreamService,
    private readonly writer: DeepResearchReportWriterManager,
    @Optional() private readonly settings?: CachedSettingsReader,
  ) {}

  /** The warnings and the token estimate the interface shows before a job starts. Spends nothing. */
  async preflightFor(
    userId: string,
    provider: string,
    model: string,
    smallerReport = false,
  ): Promise<DeepResearchPreflight> {
    return this.preflight.check(
      userId,
      provider,
      model,
      smallerReport ? DeepResearchReportLength.SMALL : DeepResearchReportLength.FULL,
    );
  }

  /** Stop on a report being written: the finished sections are kept and the report is marked partial. */
  async stop(userId: string, messageId: string): Promise<{ stopped: boolean }> {
    const { meta } = await this.ownedReport(userId, messageId);
    const stopped = await this.cancellation.cancel(
      `${DEEP_RESEARCH_STREAM_RUN_PREFIX}${meta.jobId}`,
    );
    return { stopped };
  }

  /**
   * Regenerate on a finished report: the same job's evidence is written again with the job's model, as ordinary token
   * spend. No new job. A report still being written, or whose sources were removed, is refused with a typed 409.
   */
  async rewrite(userId: string, messageId: string): Promise<void> {
    const { message, meta } = await this.ownedReport(userId, messageId);
    if (
      meta.state !== DeepResearchMessageState.WRITTEN &&
      meta.state !== DeepResearchMessageState.PARTIAL
    ) {
      throw this.notFinished();
    }
    const provider = meta.provider ?? message.provider;
    const model = meta.model ?? message.model;
    if (provider === null || provider === undefined || model === null || model === undefined) {
      throw this.notFinished();
    }
    await this.preflight.assertCanWrite(userId, provider, model);
    const started = await this.writer.rewrite({ userId, message });
    if (started !== DeepResearchRewriteResult.STARTED) {
      throw this.notFinished();
    }
  }

  private notFinished(): BusinessException {
    return new BusinessException(
      'The report cannot be rewritten now: it is still being written, or its sources were removed.',
      DEEP_RESEARCH_NOT_FINISHED_CODE,
      HttpStatus.CONFLICT,
      DEEP_RESEARCH_MESSAGE_KEYS.notFinished,
    );
  }

  /** A short version of a finished report, stored as its own answer. An ordinary chat spend, so a limit refuses it. */
  async summarize(userId: string, messageId: string): Promise<ChatMessage> {
    const { message, meta } = await this.ownedReport(userId, messageId);
    if (
      meta.state !== DeepResearchMessageState.WRITTEN &&
      meta.state !== DeepResearchMessageState.PARTIAL
    ) {
      throw new BusinessException(
        'The report is not finished yet.',
        DEEP_RESEARCH_NOT_FINISHED_CODE,
        HttpStatus.CONFLICT,
        DEEP_RESEARCH_MESSAGE_KEYS.notFinished,
      );
    }
    const provider = meta.provider ?? message.provider;
    const model = meta.model ?? message.model;
    if (provider === null || provider === undefined || model === null || model === undefined) {
      throw new BusinessException(
        'The report has no model to summarize it with.',
        DEEP_RESEARCH_NOT_FINISHED_CODE,
        HttpStatus.CONFLICT,
        DEEP_RESEARCH_MESSAGE_KEYS.notFinished,
      );
    }
    await this.preflight.assertCanWrite(userId, provider, model);
    const s = chatSettingsRegistry.settings;
    const words = readChatSetting(this.settings, s.deepResearchSummaryWords);
    const reply = await this.runner.forRun(
      userId,
      new AbortController().signal,
    )({
      provider,
      model,
      system: reportSystemPrompt('the language of the report'),
      prompt: reportDigestPrompt({
        report: await this.fitReport(message.content, provider, model),
        words,
      }),
      maxOutputTokens: Math.max(300, words * 3),
    });
    return this.storeSummary(message, reply);
  }

  private async storeSummary(
    report: ChatMessage,
    reply: { content: string; provider: string; model: string },
  ): Promise<ChatMessage> {
    const stored = await this.messages.create({
      threadId: report.threadId,
      role: 'ASSISTANT',
      content: reply.content,
      provider: reply.provider,
      model: reply.model,
      // The summary is the report's text again: it leaves the same marker the report does.
      metadata: {
        type: DEEP_RESEARCH_SUMMARY_MESSAGE_TYPE,
        summaryOf: report.id,
        [PLUGIN_TAINT_METADATA_KEY]: true,
      },
    });
    this.streams.emitCompletion(report.threadId, reply.provider, reply.model);
    return stored;
  }

  /** A report longer than the model's window is cut at a paragraph and says so; never sent whole into an overflow. */
  private async fitReport(report: string, provider: string, model: string): Promise<string> {
    const s = chatSettingsRegistry.settings;
    const window =
      (await this.contextWindow.findContextWindowTokens(provider, model)) ??
      readChatSetting(this.settings, s.deepResearchWarnSmallContextTokens);
    const budget = evidenceBudgetTokens(
      window,
      readChatSetting(this.settings, s.deepResearchSectionOutputTokens),
      readChatSetting(this.settings, s.deepResearchEvidenceWindowPercent),
    );
    const maxChars = budget * DEEP_RESEARCH_CHARS_PER_TOKEN;
    if (report.length <= maxChars) {
      return report;
    }
    const cut = report.slice(0, maxChars);
    return `${cut.slice(0, Math.max(cut.lastIndexOf('\n\n'), 0) || maxChars)}\n\n[the rest of the report did not fit this model's window]`;
  }

  /** The report message of the user's own chat, or a not-found that does not tell whose it is. */
  private async ownedReport(
    userId: string,
    messageId: string,
  ): Promise<{ message: ChatMessage; meta: NonNullable<ReturnType<typeof readDeepResearchMeta>> }> {
    const message = await this.messages.findById(messageId);
    const meta = message === null ? null : readDeepResearchMeta(message.metadata);
    const thread = message === null ? null : await this.threads.findById(message.threadId);
    if (message === null || meta === null || thread === null || thread.userId !== userId) {
      throw new EntityNotFoundException('ChatMessage', messageId);
    }
    return { message, meta };
  }
}
