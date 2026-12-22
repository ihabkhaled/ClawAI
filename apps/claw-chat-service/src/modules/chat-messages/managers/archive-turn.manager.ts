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
import { buildArchiveReply } from '../utilities/archive-reply.utility';
import {
  fallbackPlan,
  fileIdsOf,
  gavePassword,
  lastArchiveResult,
  protectionOf,
  withMessagePassword,
  withoutAnswerAsNewPassword,
} from '../utilities/archive-turn.utility';
import type {
  ArchiveOperationCall,
  ArchivePlan,
  ArchiveStateResponse,
  ArchiveTarget,
  ArchiveTurnOutcome,
  ArchiveTurnPasswords,
  ArchiveTurnRequest,
  ArchiveTurnState,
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
    const plan = await this.plan(turn);
    this.logger.log(
      `handle: thread=${request.threadId} file=${turn.target.fileId} action=${plan.action} locked=${String(turn.target.locked)} candidates=${String(turn.passwords.length)}`,
    );
    const passThrough = (fileIds: string[]): ArchiveTurnOutcome => ({ reply: null, fileIds });
    if (plan.action === ArchiveTurnAction.NONE) {
      return passThrough([]);
    }
    const target = await this.afterIngestion(turn.target, request.userId);
    const readable = target.attachedNow ? [] : [target.fileId];
    const isRead = plan.action === ArchiveTurnAction.READ;
    // Nothing to open, or only some entries are locked and no password was given: just read it.
    if (
      isRead &&
      (!target.locked || (turn.passwords.length === 0 && target.ingestionStatus === 'COMPLETED'))
    ) {
      return passThrough(readable);
    }
    const result = await this.files.run(
      this.toCall(request.userId, { ...turn, target }, plan),
      readChatSetting(this.tunables, chatSettingsRegistry.settings.archiveOperationTimeoutMs),
    );
    this.logger.log(`handle: thread=${request.threadId} result=${result.code}`);
    if (isRead && result.code === ArchiveResultCode.UNLOCKED) {
      return passThrough([target.fileId]);
    }
    // A question about a partly locked archive is answered from what can be read, unless this
    // message itself gave the password that did not work.
    // (`gavePassword`: a word merely tried out of a question is not one the user gave.)
    if (isRead && target.ingestionStatus === 'COMPLETED' && !gavePassword(turn)) {
      return passThrough(readable);
    }
    return {
      reply: buildArchiveReply(result, target.filename, Date.now() - startedAt),
      fileIds: [],
    };
  }

  private async readTurn(request: ArchiveTurnRequest): Promise<ArchiveTurnState | null> {
    const users = request.messages.filter((message) => message.role === MessageRole.USER);
    const latest = users.at(-1);
    if (latest === undefined) {
      return null;
    }
    const target = await this.findArchive(users, request.userId);
    if (target === null) {
      return null;
    }
    const previousResult = lastArchiveResult(request.messages);
    return { target, latest, previousResult, ...this.passwordsOf(request.messages) };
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
    const all = [...latestClear, ...latestPasswords, ...before.flatMap((entry) => entry.hidden)];
    return {
      earlier: before.map((entry) => entry.message),
      latestPasswords,
      latestClear,
      passwords: [...new Set(all)].slice(0, ARCHIVE_OPERATION_MAX_PASSWORDS),
      clearPasswords: [...latestClear, ...before.flatMap((entry) => entry.clear)],
    };
  }

  // The newest attached archive: this message's files first, then earlier ones.
  private async findArchive(users: ChatMessage[], userId: string): Promise<ArchiveTarget | null> {
    const limit = readChatSetting(
      this.tunables,
      chatSettingsRegistry.settings.archiveLookupMaxFiles,
    );
    let asked = 0;
    for (let index = users.length - 1; index >= 0; index -= 1) {
      for (const fileId of fileIdsOf(users.at(index))) {
        if (asked >= limit) {
          return null;
        }
        asked += 1;
        const state = await this.fileState(fileId, userId);
        if (state?.isArchive === true) {
          return { ...state, fileId, attachedNow: index === users.length - 1 };
        }
      }
    }
    return null;
  }

  private fileState(fileId: string, userId: string): Promise<ArchiveStateResponse | null> {
    return this.files.state(
      fileId,
      userId,
      readChatSetting(this.tunables, chatSettingsRegistry.settings.archiveStateTimeoutMs),
    );
  }

  private async plan(turn: ArchiveTurnState): Promise<ArchivePlan> {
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
    return answered === null ? fallbackPlan(turn) : withoutAnswerAsNewPassword(turn, answered);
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
