import { Injectable, Logger, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import { type DeliverFileResponse, LinkFileResultCode } from '@claw/shared-types';
import { randomUUID } from 'node:crypto';

import { MessageRole } from '../../../generated/prisma';
import { FILE_GENERATION_PROVIDER } from '../../../common/constants';
import { LinkFileTurnAction } from '../../../common/enums';
import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import { FileRenderClient } from '../clients/file-render.client';
import { GeneratedAssetClient } from '../clients/generated-asset.client';
import { LinkFileClient } from '../clients/link-file.client';
import {
  DELIVERED_FILE_IDS_METADATA_KEY,
  LINK_FILE_METADATA_KEY,
  LINK_FILE_MODEL,
  LINK_FILE_PROVIDER,
} from '../constants/link-file.constants';
import { AccessControlService } from '../services/access-control.service';
import { ResearchGateService } from '../services/research-gate.service';
import type { LlmResponse } from '../types/execution.types';
import type {
  LinkAnswerTurn,
  LinkFilePlan,
  LinkFileReply,
  LinkFileSources,
  LinkFileTurnRequest,
} from '../types/link-file-turn.types';
import { redactArchiveHistory } from '../utilities/archive-history.utility';
import { fileLimitResponse } from '../utilities/file-format.utility';
import {
  buildLinkPlannerPrompt,
  fallbackLinkPlan,
  instructionOf,
  parseLinkPlan,
} from '../utilities/link-file-planner.utility';
import {
  defaultNotes,
  formatOfLink,
  linkReplyLocale,
  linkReplyText,
} from '../utilities/link-file-reply.utility';
import { describeTurns, sourceOf, sourcesOf } from '../utilities/link-file-source.utility';

/**
 * The one step of a chat turn that hands back the thing itself (ADR-315): the file at a link, or an
 * attached file, in the asked format. A planner model says whether that was asked (rule 67);
 * file-service fetches, scans and converts the real bytes; the reply is written from its result, so
 * no model can claim a file that does not exist and nothing is ever made up in its place.
 */
@Injectable()
export class LinkFileTurnManager {
  private readonly logger = new Logger(LinkFileTurnManager.name);

  constructor(
    private readonly files: LinkFileClient,
    private readonly renderer: FileRenderClient,
    private readonly planner: ResearchGateService,
    private readonly access: AccessControlService,
    private readonly generated: GeneratedAssetClient,
    @Optional() private readonly tunables?: CachedSettingsReader,
  ) {}

  /** Null when the turn is none of this step's business: the normal pipeline answers it. */
  async handle(request: LinkFileTurnRequest): Promise<LinkFileReply | null> {
    const startedAt = Date.now();
    // Archive passwords never reach a planner model (ADR-312).
    const messages = redactArchiveHistory(request.messages);
    const latest = [...messages].reverse().find((message) => message.role === MessageRole.USER);
    if (latest === undefined) {
      return null;
    }
    const instruction = instructionOf(latest.content);
    const sources = sourcesOf({
      messages,
      latest,
      instruction,
      isGenerationTurn: request.isGenerationTurn,
      followUpMaxChars: readChatSetting(
        this.tunables,
        chatSettingsRegistry.settings.linkFileFollowUpMaxChars,
      ),
    });
    if (sources === null) {
      return null;
    }
    const history = describeTurns(messages, latest, {
      turns: readChatSetting(this.tunables, chatSettingsRegistry.settings.linkFileContextTurns),
      turnMaxChars: readChatSetting(
        this.tunables,
        chatSettingsRegistry.settings.linkFileContextTurnMaxChars,
      ),
    });
    const plan =
      (await this.planner.askPlanner(
        buildLinkPlannerPrompt({ latest: latest.content, sources, history }),
        readChatSetting(
          this.tunables,
          chatSettingsRegistry.settings.linkFilePlannerMinOutputTokens,
        ),
        parseLinkPlan,
      )) ??
      fallbackLinkPlan({
        instruction,
        sources,
        isGenerationTurn: request.isGenerationTurn,
        isMediaTurn: request.isMediaTurn === true,
        maxChars: readChatSetting(
          this.tunables,
          chatSettingsRegistry.settings.linkFileFallbackMaxChars,
        ),
        maxWords: readChatSetting(
          this.tunables,
          chatSettingsRegistry.settings.linkFileFallbackMaxWords,
        ),
      });
    this.logger.log(
      `handle: thread=${request.threadId} action=${plan.action} format=${String(plan.format)} source=${plan.source}`,
    );
    if (plan.action === LinkFileTurnAction.NONE) {
      return null;
    }
    if (plan.action === LinkFileTurnAction.ASK) {
      return this.reply(plan.question ?? '', LinkFileTurnAction.ASK, '', startedAt);
    }
    return this.deliver(request, latest.content, plan, sources, startedAt);
  }

  private async deliver(
    request: LinkFileTurnRequest,
    prompt: string,
    plan: LinkFilePlan,
    sources: LinkFileSources,
    startedAt: number,
  ): Promise<LinkFileReply> {
    const locale = linkReplyLocale(plan.language, prompt);
    const format = plan.format ?? formatOfLink(plan.formatName, sources.url);
    if (format === null) {
      const text = linkReplyText('UNSUPPORTED_FORMAT', locale, { format: plan.formatName });
      return this.reply(text, 'UNSUPPORTED_FORMAT', '', startedAt);
    }
    const { generation, ...source } = sourceOf(plan, sources);
    if (generation !== undefined) {
      const fileId = await this.generated.fileIdOf(generation, request.userId);
      if (fileId === null) {
        const text = linkReplyText(LinkFileResultCode.FILE_NOT_FOUND, locale);
        return this.reply(text, LinkFileResultCode.FILE_NOT_FOUND, '', startedAt);
      }
      source.fileId = fileId;
    }
    const resize = plan.resize === undefined ? {} : { resize: plan.resize };
    const result = await this.files.deliver(
      { userId: request.userId, format, ...source, ...resize },
      readChatSetting(this.tunables, chatSettingsRegistry.settings.linkFileTimeoutMs),
    );
    this.logger.log(`deliver: thread=${request.threadId} result=${result.code}`);
    const turn = { userId: request.userId, prompt, format, locale, startedAt };
    return this.answer({ ...turn, fromEarlier: sources.fromEarlier }, result);
  }

  private async answer(turn: LinkAnswerTurn, result: DeliverFileResponse): Promise<LinkFileReply> {
    const { locale, startedAt } = turn;
    if (result.code === LinkFileResultCode.DELIVERED && result.output !== undefined) {
      const name = result.output.filename;
      const text = `${linkReplyText('delivered', locale, { name })}${defaultNotes(turn, result)}`;
      return this.reply(text, result.code, result.sourceName, startedAt, result.output.fileId);
    }
    if (result.code === LinkFileResultCode.RENDER_NEEDED && result.render !== undefined) {
      return this.render(turn, result);
    }
    // A success code with no payload is a failure: a file is claimed only when there is one.
    const code =
      result.code === LinkFileResultCode.DELIVERED ||
      result.code === LinkFileResultCode.RENDER_NEEDED
        ? LinkFileResultCode.FAILED
        : result.code;
    const text = linkReplyText(code, locale, {
      name: result.sourceName,
      source: result.sourceMimeType ?? result.sourceName,
      format: turn.format.toUpperCase(),
      status: String(result.httpStatus ?? ''),
    });
    return this.reply(text, code, result.sourceName, startedAt);
  }

  // The source's own text, laid out by file-generation-service. No writer model: nothing is invented.
  private async render(turn: LinkAnswerTurn, result: DeliverFileResponse): Promise<LinkFileReply> {
    const { userId, prompt, locale, startedAt } = turn;
    const format = turn.format.toUpperCase();
    const reservation = await this.access.reserveFeature(userId, 'FILE_GENERATION', randomUUID());
    if (!reservation.allowed) {
      return { response: fileLimitResponse(reservation, startedAt, false), metadata: {} };
    }
    let generationId: string;
    try {
      generationId = await this.renderer.generate({
        prompt,
        content: result.render?.markdown ?? '',
        format,
        provider: LINK_FILE_PROVIDER,
        model: LINK_FILE_MODEL,
        userId,
      });
    } catch (error: unknown) {
      await this.access.settleFeature(reservation.reservationId, 'RELEASE');
      this.logger.warn(`render: ${error instanceof Error ? error.message : 'error'}`);
      const text = linkReplyText('FAILED', locale);
      return this.reply(text, LinkFileResultCode.FAILED, result.sourceName, startedAt);
    }
    await this.access.settleFeature(reservation.reservationId, 'CONSUME');
    const cut = result.render?.truncated === true ? ` ${linkReplyText('truncated', locale)}` : '';
    const made = linkReplyText('rendering', locale, { name: result.sourceName, format });
    const reply = this.reply(
      `${made}${cut}${defaultNotes(turn, result)}`,
      result.code,
      result.sourceName,
      startedAt,
    );
    return {
      ...reply,
      response: {
        ...reply.response,
        provider: FILE_GENERATION_PROVIDER,
        model: 'auto',
        fileGenerationId: generationId,
      },
    };
  }

  private reply(
    content: string,
    code: string,
    sourceName: string,
    startedAt: number,
    fileId?: string,
  ): LinkFileReply {
    const response: LlmResponse = {
      content,
      provider: LINK_FILE_PROVIDER,
      model: LINK_FILE_MODEL,
      inputTokens: 0,
      outputTokens: 0,
      latencyMs: Math.max(1, Date.now() - startedAt),
      usedFallback: false,
    };
    return {
      response,
      metadata: {
        [LINK_FILE_METADATA_KEY]: { code, sourceName },
        ...(fileId === undefined ? {} : { [DELIVERED_FILE_IDS_METADATA_KEY]: [fileId] }),
      },
    };
  }
}
