import { Injectable, Logger, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import { type DeliverResize, type LinkFileFormat, LinkFileResultCode } from '@claw/shared-types';

import { type ChatMessage, MessageRole } from '../../../generated/prisma';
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
  LinkDeliverAnswer,
  LinkFilePlan,
  LinkFileReply,
  LinkFileSource,
  LinkFileSources,
  LinkFileTurnRequest,
} from '../types/link-file-turn.types';
import type { FileSlot } from '../types/file-render.types';
import { startFileWork } from '../../file-turn/utilities/file-job.utility';
import { redactArchiveHistory } from '../utilities/archive-history.utility';
import { fileTurnText } from '../../file-turn/utilities/file-turn-reply.utility';
import { fileSlotOf, renderWithAllowance } from '../utilities/file-allowance.utility';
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
    startFileWork();
    return plan.action === LinkFileTurnAction.ASK
      ? this.reply(plan.question ?? '', LinkFileTurnAction.ASK, '', startedAt)
      : this.deliverPlanned(request, latest, plan, sources, startedAt);
  }

  private async deliverPlanned(
    request: LinkFileTurnRequest,
    latest: ChatMessage,
    plan: LinkFilePlan,
    sources: LinkFileSources,
    startedAt: number,
  ): Promise<LinkFileReply> {
    const prompt = latest.content;
    const locale = linkReplyLocale(plan.language, prompt);
    const format = plan.format ?? formatOfLink(plan.formatName, sources.url);
    if (format === null) {
      const text = linkReplyText('UNSUPPORTED_FORMAT', locale, { format: plan.formatName });
      return this.reply(text, 'UNSUPPORTED_FORMAT', '', startedAt);
    }
    return this.deliver(
      {
        userId: request.userId,
        prompt,
        format,
        locale,
        startedAt,
        fromEarlier: sources.fromEarlier,
        slot: fileSlotOf(latest),
      },
      sourceOf(plan, sources),
      plan.resize,
    );
  }

  /** Fetches, converts and answers. Also the step of a turn whose request was already read. */
  async deliver(
    turn: LinkAnswerTurn,
    source: LinkFileSource,
    resize?: DeliverResize,
  ): Promise<LinkFileReply> {
    const { userId, format, locale, startedAt } = turn;
    const { generation, ...given } = source;
    const missing = LinkFileResultCode.FILE_NOT_FOUND;
    if (generation !== undefined) {
      const fileId = await this.generated.fileIdOf(generation, userId);
      if (fileId === null) {
        return this.reply(linkReplyText(missing, locale), missing, '', startedAt);
      }
      given.fileId = fileId;
    }
    const result = await this.fetch(userId, format, given, turn.slot, resize);
    this.logger.log(`deliver: user=${userId} result=${result.code}`);
    return this.answer(turn, result);
  }

  /**
   * file-service's result alone. `slot` is the allowance the file takes; null for a caller that goes
   * on working with it, whose own file is the one counted.
   */
  fetch(
    userId: string,
    format: LinkFileFormat,
    source: { url?: string; fileId?: string },
    slot: FileSlot | null,
    resize?: DeliverResize,
  ): Promise<LinkDeliverAnswer> {
    return this.files.deliver(
      {
        userId,
        format,
        ...source,
        reservation: slot,
        ...(resize === undefined ? {} : { resize }),
      },
      readChatSetting(this.tunables, chatSettingsRegistry.settings.linkFileTimeoutMs),
    );
  }

  private async answer(turn: LinkAnswerTurn, result: LinkDeliverAnswer): Promise<LinkFileReply> {
    const { locale, startedAt } = turn;
    if (result.planLimit !== undefined) {
      const response = fileLimitResponse(
        result.planLimit,
        startedAt,
        false,
        'FILE_TRANSFORM',
        locale,
      );
      return { response, metadata: {} };
    }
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
  private async render(turn: LinkAnswerTurn, result: LinkDeliverAnswer): Promise<LinkFileReply> {
    const { userId, prompt, locale, startedAt } = turn;
    const format = turn.format.toUpperCase();
    // Laid out without a model, so it counts as file work, not as an AI-written file.
    const rendered = await renderWithAllowance(this.access, this.renderer, {
      feature: 'FILE_TRANSFORM',
      slot: turn.slot,
      locale,
      body: {
        prompt,
        content: result.render?.markdown ?? '',
        format,
        provider: LINK_FILE_PROVIDER,
        model: LINK_FILE_MODEL,
        userId,
      },
    });
    if (rendered.state === 'LIMIT') {
      const response = fileLimitResponse(
        rendered.refusal,
        startedAt,
        false,
        'FILE_TRANSFORM',
        locale,
      );
      return { response, metadata: {} };
    }
    if (rendered.state !== 'MADE') {
      this.logger.warn(`render: ${rendered.state}`);
      const text =
        rendered.state === 'GONE'
          ? fileTurnText('notFinished', locale)
          : linkReplyText('FAILED', locale);
      return this.reply(text, LinkFileResultCode.FAILED, result.sourceName, startedAt);
    }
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
        fileGenerationId: rendered.generationId,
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
