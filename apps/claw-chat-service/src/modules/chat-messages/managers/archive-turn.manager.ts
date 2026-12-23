import { Injectable, Logger, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import {
  ARCHIVE_OPERATION_MAX_PASSWORDS,
  ArchiveOperationAction,
  ArchiveOutputProtection,
  ArchiveResultCode,
} from '@claw/shared-types';

import { type ChatMessage, MessageRole } from '../../../generated/prisma';
import { ArchiveTurnAction } from '../../../common/enums';
import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import { ArchiveOperationClient } from '../clients/archive-operation.client';
import { ARCHIVE_STILL_READING } from '../constants/archive-turn.constants';
import { ResearchGateService } from '../services/research-gate.service';
import { readUserPasswords } from '../utilities/archive-history.utility';
import { maskPasswords } from '../utilities/archive-password.utility';
import { buildArchivePlannerPrompt, parseArchivePlan } from '../utilities/archive-planner.utility';
import { startFileWork } from '../../file-turn/utilities/file-job.utility';
import { fileSlotOf } from '../utilities/file-allowance.utility';
import { fileLimitResponse } from '../utilities/file-format.utility';
import { archiveReplyLocale, buildArchiveReply } from '../utilities/archive-reply.utility';
import {
  openArchiveRequest,
  openRequestMetadata,
  planOfReading,
  resumedPlan,
  settlePackaging,
  withPlainDigits,
} from '../utilities/archive-request.utility';
import {
  deliveredIdsOf,
  fallbackPlan,
  fileIdsOf,
  gavePassword,
  isReadAsItIs,
  lastArchiveResult,
  protectionOf,
  withMessagePassword,
  withoutAnswerAsNewPassword,
} from '../utilities/archive-turn.utility';
import type { ConfirmationLocale } from '../types/save-to-context.types';
import type {
  ArchiveOperationCall,
  ArchiveOperationResponse,
  ArchivePlan,
  ArchiveStateResponse,
  ArchiveTarget,
  ArchiveTurnOutcome,
  ArchiveTurnPasswords,
  ArchiveTurnRequest,
  ArchiveTurnState,
  FoundArchive,
} from '../types/archive-turn.types';

/**
 * The one step of a chat turn that handles an uploaded archive (ADR-312): opening it with the
 * password the user wrote, giving its files back, or packing them into a new ZIP or 7z. A planner model
 * says which was asked (rule 67); file-service does it on the real bytes; a fixed reply reports
 * exactly what exists. Questions about the contents go on to the normal pipeline.
 */
@Injectable()
export class ArchiveTurnManager {
  private readonly logger = new Logger(ArchiveTurnManager.name);

  constructor(
    private readonly files: ArchiveOperationClient,
    private readonly planner: ResearchGateService,
    @Optional() private readonly tunables?: CachedSettingsReader,
  ) {}

  /** Null when the thread has no archive: the turn is none of this step's business. */
  async handle(request: ArchiveTurnRequest): Promise<ArchiveTurnOutcome | null> {
    const startedAt = Date.now();
    const turn = await this.readTurn(request);
    if (turn === null) {
      return null;
    }
    const plan = await this.plan(turn, request);
    this.logger.log(
      `handle: thread=${request.threadId} file=${turn.target.fileId} action=${plan.action} locked=${String(turn.target.locked)} candidates=${String(turn.passwords.length)}`,
    );
    const passThrough = (fileIds: string[]): ArchiveTurnOutcome => ({ reply: null, fileIds });
    if (plan.action === ArchiveTurnAction.NONE) {
      return passThrough([]);
    }
    const isRead = plan.action === ArchiveTurnAction.READ;
    if (!isRead) {
      startFileWork();
    }
    const target = await this.afterIngestion(turn.target, request.userId);
    const readable = target.attachedNow ? [] : [target.fileId];
    if (isRead && isReadAsItIs(turn, target)) {
      return passThrough(readable);
    }
    const result = await this.files.run(
      this.toCall(request.userId, { ...turn, target }, plan),
      readChatSetting(this.tunables, chatSettingsRegistry.settings.archiveOperationTimeoutMs),
    );
    this.logger.log(`handle: thread=${request.threadId} result=${result.code}`);
    if (result.planLimit !== undefined) {
      const locale = this.localeOf(request, turn);
      const response = fileLimitResponse(
        result.planLimit,
        startedAt,
        false,
        'FILE_TRANSFORM',
        locale,
      );
      return { reply: { response, metadata: {} }, fileIds: [] };
    }
    if (isRead && result.code === ArchiveResultCode.UNLOCKED) {
      return passThrough([target.fileId]);
    }
    // A question about a partly locked archive is answered from what can be read, unless this
    // message itself gave the password that did not work.
    // (`gavePassword`: a word merely tried out of a question is not one the user gave.)
    if (isRead && target.ingestionStatus === 'COMPLETED' && !gavePassword(turn)) {
      return passThrough(readable);
    }
    const isRepacked = plan.action === ArchiveTurnAction.REPACKAGE;
    const tookMs = Date.now() - startedAt;
    const locale = this.localeOf(request, turn);
    const reply = buildArchiveReply(result, target.filename, tookMs, isRepacked, locale);
    const metadata = { ...reply.metadata, ...openRequestMetadata(result.code, plan, turn) };
    return { reply: { ...reply, metadata }, fileIds: [] };
  }

  /**
   * The files inside this archive, opened with a password of the chat when it has one. With `only`
   * those files are handed over, under the turn's slot.
   */
  async contents(
    request: ArchiveTurnRequest,
    known: readonly string[],
    only?: string[],
  ): Promise<ArchiveOperationResponse | null> {
    const turn = await this.readTurn(request);
    if (turn === null) {
      return null;
    }
    const { fileId } = await this.afterIngestion(turn.target, request.userId);
    const passwords = [...new Set([...known, ...turn.passwords])];
    return this.files.run(
      {
        fileId,
        userId: request.userId,
        passwords: passwords.slice(0, ARCHIVE_OPERATION_MAX_PASSWORDS),
        protection: ArchiveOutputProtection.NONE,
        ...(only === undefined
          ? { action: ArchiveOperationAction.UNLOCK, withFiles: true as const }
          : {
              action: ArchiveOperationAction.EXTRACT,
              only,
              reservation: fileSlotOf(turn.latest),
            }),
      },
      readChatSetting(this.tunables, chatSettingsRegistry.settings.archiveOperationTimeoutMs),
    );
  }

  /** The language of the reply: the one routing read, else the words of the user's own messages. */
  private localeOf(request: ArchiveTurnRequest, turn: ArchiveTurnState): ConfirmationLocale {
    const language = request.step?.intent.language ?? request.language;
    return archiveReplyLocale(request.messages, turn.passwords, language);
  }

  private async readTurn(request: ArchiveTurnRequest): Promise<ArchiveTurnState | null> {
    const users = request.messages.filter((message) => message.role === MessageRole.USER);
    const latest = users.at(-1);
    if (latest === undefined) {
      return null;
    }
    const { messages, userId, step } = request;
    const openRequest = openArchiveRequest(messages);
    const uploads = users.flatMap((message) => fileIdsOf(message));
    const named = step?.fileId ?? openRequest?.fileId;
    const found =
      named === undefined
        ? await this.findArchive(request.withDelivered === true ? messages : users, userId)
        : await this.archiveOf(named, userId);
    if (found === null) {
      return null;
    }
    const target = {
      ...found,
      attachedNow: fileIdsOf(latest).includes(found.fileId),
      delivered: !uploads.includes(found.fileId),
    };
    const passwords = this.passwordsOf(messages);
    return {
      target,
      latest,
      previousResult: lastArchiveResult(messages),
      openRequest,
      interrupted:
        openRequest === null
          ? null
          : resumedPlan(openRequest, passwords.earlier, passwords.passwords),
      ...passwords,
    };
  }

  // The latest message's clear values come first: SECRET_1 and index 0 point at them.
  private passwordsOf(messages: readonly ChatMessage[]): ArchiveTurnPasswords {
    const read = readUserPasswords(messages);
    const mine = read.at(-1);
    const history = readChatSetting(
      this.tunables,
      chatSettingsRegistry.settings.archiveHistoryMessages,
    );
    const before = read.slice(0, -1).slice(-history).reverse();
    const latestClear = mine?.clear ?? [];
    const latestPasswords = mine?.hidden ?? [];
    const all = withPlainDigits([
      ...latestClear,
      ...latestPasswords,
      ...before.flatMap((entry) => entry.hidden),
    ]);
    return {
      earlier: before.map((entry) => entry.message),
      latestPasswords,
      latestClear,
      passwords: [...new Set(all)].slice(0, ARCHIVE_OPERATION_MAX_PASSWORDS),
      clearPasswords: withPlainDigits([...latestClear, ...before.flatMap((entry) => entry.clear)]),
    };
  }

  /** The newest archive of these messages: this message's files first, then earlier ones. */
  private async findArchive(
    messages: readonly ChatMessage[],
    userId: string,
  ): Promise<FoundArchive | null> {
    const limit = readChatSetting(
      this.tunables,
      chatSettingsRegistry.settings.archiveLookupMaxFiles,
    );
    let asked = 0;
    for (const message of [...messages].reverse()) {
      for (const fileId of [...deliveredIdsOf(message), ...fileIdsOf(message)]) {
        if (asked >= limit) {
          return null;
        }
        asked += 1;
        const found = await this.archiveOf(fileId, userId);
        if (found !== null) {
          return found;
        }
      }
    }
    return null;
  }

  private async archiveOf(fileId: string, userId: string): Promise<FoundArchive | null> {
    const state = await this.fileState(fileId, userId);
    return state?.isArchive === true ? { ...state, fileId } : null;
  }

  private fileState(fileId: string, userId: string): Promise<ArchiveStateResponse | null> {
    return this.files.state(
      fileId,
      userId,
      readChatSetting(this.tunables, chatSettingsRegistry.settings.archiveStateTimeoutMs),
    );
  }

  private async plan(
    turn: ArchiveTurnState,
    { step, isGenerationTurn }: ArchiveTurnRequest,
  ): Promise<ArchivePlan> {
    const answered = await this.askedPlan(turn);
    const plan = answered ?? fallbackPlan(turn);
    // Routing read work on this very archive: a model that is down, or one that sees no request in
    // it, never sends the turn on to a generator that would invent a file.
    const isLost =
      plan.action === ArchiveTurnAction.NONE ||
      (plan.action === ArchiveTurnAction.READ && (answered === null || isGenerationTurn === true));
    const chosen = isLost && step !== undefined ? planOfReading(step.intent, turn) : plan;
    return settlePackaging(chosen, turn, step?.intent);
  }

  /** Null when no model answered, or it saw no request where a password goes on with one. */
  private async askedPlan(turn: ArchiveTurnState): Promise<ArchivePlan | null> {
    const prompt = buildArchivePlannerPrompt({
      filename: turn.target.filename,
      locked: turn.target.locked,
      attachedNow: turn.target.attachedNow,
      previousResult: turn.previousResult,
      latest: maskPasswords(turn.latest.content, turn.passwords),
      earlier: turn.earlier.map((message) => maskPasswords(message.content, turn.passwords)),
    });
    const answered = await this.planner.askPlanner(
      prompt,
      readChatSetting(this.tunables, chatSettingsRegistry.settings.archivePlannerMinOutputTokens),
      parseArchivePlan,
    );
    const isAnswer =
      answered?.action === ArchiveTurnAction.NONE &&
      turn.interrupted !== null &&
      turn.latestPasswords.length > 0;
    return answered === null || isAnswer ? null : withoutAnswerAsNewPassword(turn, answered);
  }

  private toCall(userId: string, turn: ArchiveTurnState, plan: ArchivePlan): ArchiveOperationCall {
    const base = { fileId: turn.target.fileId, userId, passwords: turn.passwords };
    if (plan.action === ArchiveTurnAction.READ) {
      return {
        ...base,
        action: ArchiveOperationAction.UNLOCK,
        protection: ArchiveOutputProtection.NONE,
      };
    }
    const action =
      plan.action === ArchiveTurnAction.EXTRACT
        ? ArchiveOperationAction.EXTRACT
        : ArchiveOperationAction.REPACKAGE;
    return {
      ...base,
      action,
      ...protectionOf(withMessagePassword(turn, plan), turn),
      ...(plan.format === undefined ? {} : { format: plan.format }),
      ...(plan.windowsCompatible ? { windowsCompatible: true } : {}),
      reservation: fileSlotOf(turn.latest),
    };
  }

  private async afterIngestion(target: ArchiveTarget, userId: string): Promise<ArchiveTarget> {
    const { settings } = chatSettingsRegistry;
    const pollMs = readChatSetting(this.tunables, settings.archiveIngestionPollMs);
    const deadline = Date.now() + readChatSetting(this.tunables, settings.archiveIngestionWaitMs);
    let current = target;
    while (ARCHIVE_STILL_READING.has(current.ingestionStatus) && Date.now() < deadline) {
      await new Promise((resolve) => {
        setTimeout(resolve, pollMs);
      });
      const state = await this.fileState(current.fileId, userId);
      if (state === null) {
        break;
      }
      current = { ...current, ...state };
    }
    return current;
  }
}
