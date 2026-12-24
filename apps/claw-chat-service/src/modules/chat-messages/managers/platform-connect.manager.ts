import { Injectable, Logger, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import { PluginConnectPort } from '../clients/plugin-connect.port';
import {
  MS_PER_MINUTE,
  PLATFORM_CONNECT_GRACE_MS,
  PLATFORM_CONNECT_MAX_WAIT_FAILURES,
  PLATFORM_CONNECT_MAX_WAITS,
  PLATFORM_CONNECT_WAIT_SLICE_MS,
} from '../constants/platform-need.constants';
import { PluginConnectOutcome, PluginConnectState } from '../enums/plugin-connect-state.enum';
import { PlatformPauseLimiter } from './platform-pause-limiter.manager';
import { ChatStreamService } from '../services/chat-stream.service';
import { StreamCancellationService } from '../services/stream-cancellation.service';
import type {
  PlatformConnectArgs,
  PluginConnectCard,
  PluginConnectResult,
} from '../types/plugin-connect.types';
import { abortable } from '../utilities/abortable.utility';
import { noPauseSlot } from '../utilities/no-pause-slot.utility';
import { openCallStop } from '../utilities/ollama-stop.utility';

/**
 * The turn's pause for "connect this platform first". It raises the card in plugin-service, announces it on
 * the stream, then waits (bounded, in slices) until the user connects, says no, the request runs out, or
 * presses Stop. It runs BEFORE any paid call of the turn, so a waiting turn holds no credit and no
 * generation slot, and the request lives in the database, so a page reload brings the card back.
 *
 * One pause per user, thread and platform: Compare lanes, Consensus candidates and Escalation tiers that
 * need the same platform share one card and one wait.
 */
@Injectable()
export class PlatformConnectManager {
  private readonly logger = new Logger(PlatformConnectManager.name);
  private readonly running = new Map<string, Promise<PluginConnectResult>>();

  constructor(
    private readonly port: PluginConnectPort,
    @Optional() private readonly stream?: ChatStreamService,
    @Optional() private readonly cancellation?: StreamCancellationService,
    @Optional() private readonly settings?: CachedSettingsReader,
    @Optional() private readonly pauses?: PlatformPauseLimiter,
  ) {}

  connect(args: PlatformConnectArgs): Promise<PluginConnectResult> {
    const key = `${args.userId}|${args.threadId}|${args.slug}`;
    const shared = this.running.get(key);
    if (shared !== undefined) return shared;
    const work = this.pause(args).finally(() => {
      this.running.delete(key);
    });
    this.running.set(key, work);
    return work;
  }

  private async pause(args: PlatformConnectArgs): Promise<PluginConnectResult> {
    // Too many answers of this user, or of this server, already wait on a card: this one goes on without the platform.
    const slot = this.pauses === undefined ? noPauseSlot : this.pauses.enter(args.userId);
    if (slot === null) return { outcome: PluginConnectOutcome.UNAVAILABLE };
    try {
      return await this.pauseWithSlot(args);
    } finally {
      slot();
    }
  }

  private async pauseWithSlot(args: PlatformConnectArgs): Promise<PluginConnectResult> {
    let created;
    try {
      created = await this.port.create({
        userId: args.userId,
        slug: args.slug,
        conversationId: args.threadId,
        messageId: args.messageId,
        surface: args.surface,
      });
    } catch (error: unknown) {
      this.logger.warn(
        `pause: connect request for ${args.slug} failed - ${error instanceof Error ? error.message : 'unknown'}`,
      );
      return { outcome: PluginConnectOutcome.UNAVAILABLE };
    }
    if (created.kind === 'SKIPPED') return { outcome: PluginConnectOutcome.SKIPPED };
    if (created.kind === 'CONNECTED') {
      return { outcome: PluginConnectOutcome.CONNECTED, installId: created.installId };
    }
    return this.waitForAnswer(args, created.card);
  }

  private async waitForAnswer(
    args: PlatformConnectArgs,
    card: PluginConnectCard,
  ): Promise<PluginConnectResult> {
    this.announce(args, card, undefined);
    // The wait registers the thread's Stop key (or follows the turn's own), so the user's Stop ends it.
    const stop =
      this.cancellation === undefined
        ? undefined
        : openCallStop(this.cancellation, args.threadId, args.stopSignal, true);
    const signal = stop?.signal ?? args.stopSignal;
    let result: PluginConnectResult;
    try {
      result = await this.poll(args, card, signal);
    } finally {
      stop?.close();
    }
    if (result.outcome === PluginConnectOutcome.STOPPED) {
      result = { ...result, stopSignal: signal };
    }
    this.announce(args, card, result.outcome);
    return { ...result, card };
  }

  /** Polls plugin-service in slices until the user answers or the request's own deadline passes. */
  private async poll(
    args: PlatformConnectArgs,
    card: PluginConnectCard,
    signal: AbortSignal | undefined,
  ): Promise<PluginConnectResult> {
    const ceiling =
      Date.now() +
      readChatSetting(this.settings, chatSettingsRegistry.settings.platformConnectMaxWaitMinutes) *
        MS_PER_MINUTE;
    const deadline = Math.min(Date.parse(card.expiresAt) + PLATFORM_CONNECT_GRACE_MS, ceiling);
    let failures = 0;
    const stopped = (): boolean => signal?.aborted === true;
    for (let attempt = 0; attempt < PLATFORM_CONNECT_MAX_WAITS; attempt += 1) {
      if (stopped()) return { outcome: PluginConnectOutcome.STOPPED };
      const remaining = deadline - Date.now();
      if (!(remaining > 0)) return { outcome: PluginConnectOutcome.EXPIRED };
      try {
        const answer = await abortable(
          this.port.wait({
            userId: args.userId,
            requestId: card.requestId,
            waitMs: Math.min(remaining, PLATFORM_CONNECT_WAIT_SLICE_MS),
          }),
          signal,
        );
        failures = 0;
        if (answer.state === PluginConnectState.CONNECTED) {
          return { outcome: PluginConnectOutcome.CONNECTED, installId: answer.installId };
        }
        if (answer.state === PluginConnectState.DECLINED) {
          return { outcome: PluginConnectOutcome.DECLINED };
        }
        if (answer.state === PluginConnectState.EXPIRED) {
          return { outcome: PluginConnectOutcome.EXPIRED };
        }
      } catch (error: unknown) {
        if (stopped()) return { outcome: PluginConnectOutcome.STOPPED };
        failures += 1;
        this.logger.warn(
          `poll: connect wait failed (${String(failures)}) - ${error instanceof Error ? error.message : 'unknown'}`,
        );
        if (failures >= PLATFORM_CONNECT_MAX_WAIT_FAILURES) {
          return { outcome: PluginConnectOutcome.UNAVAILABLE };
        }
      }
    }
    return { outcome: PluginConnectOutcome.EXPIRED };
  }

  private announce(
    args: PlatformConnectArgs,
    card: PluginConnectCard,
    outcome: PluginConnectOutcome | undefined,
  ): void {
    if (this.stream === undefined || args.threadId === '') return;
    const payload = {
      requestId: card.requestId,
      slug: card.slug,
      name: card.name,
      iconKey: card.iconKey,
      authKind: card.authKind,
      reason: card.reason,
      expiresAt: card.expiresAt,
      options: card.options,
      ...(args.messageId === undefined ? {} : { messageId: args.messageId }),
    };
    if (outcome === undefined) {
      this.stream.emitPluginConnectRequested(args.threadId, payload);
    } else {
      this.stream.emitPluginConnectResolved(args.threadId, { ...payload, outcome });
    }
  }
}
