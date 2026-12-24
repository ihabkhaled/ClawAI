import { Injectable, Logger, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import { PluginConnectPort } from '../clients/plugin-connect.port';
import { PLUGIN_TOOL_SURFACES } from '../constants/plugin-tools.constants';
import {
  MS_PER_SECOND,
  NO_PLATFORM_DECISION,
  PLATFORM_NEED_CANDIDATE_CACHE_MAX,
  PLATFORM_NEED_DECISION_CACHE_MAX,
  PLATFORM_NEED_DECISION_TTL_MS,
  PLATFORM_NEED_MAX_OUTPUT_TOKENS,
} from '../constants/platform-need.constants';
import { PluginConnectOutcome } from '../enums/plugin-connect-state.enum';
import { PluginNoticeCode } from '../enums/plugin-notice-code.enum';
import { ResearchGateService } from '../services/research-gate.service';
import type { AssembledContext, PluginTurn } from '../types/context.types';
import type {
  PlatformCandidate,
  PlatformCandidates,
  PlatformDecision,
  PlatformTurnInput,
} from '../types/plugin-connect.types';
import type { PluginNotice, PluginRef } from '../types/plugin-tools.types';
import { currentLocalOnlyTurn } from '../utilities/local-only-turn.utility';
import {
  buildPlatformNeedPrompt,
  guardPlatformVerdict,
  mightNeedPlatform,
  parsePlatformVerdict,
  platformNoticeInstruction,
  textHashOf,
} from '../utilities/platform-need.utility';
import { withPluginRefs } from '../utilities/plugin-refs.utility';
import { PlatformConnectManager } from './platform-connect.manager';

/**
 * Normal chat and every other chat mode: decides from the message which of the user's connected platforms
 * to offer as tools (no `@` needed) and, when the message clearly needs one the user has not connected, puts
 * the "connect first" card in front of them and waits for the answer, then goes on with the SAME turn.
 *
 * Cheap by design: no candidates, a message too short or with no cue means no model call at all, and the
 * turn is exactly what it was. The decision is made once per message (Escalation builds a context per tier,
 * Compare per lane). A local-only turn, a surface that only grades or rewrites an answer, and a turn with an
 * `@` mention are left alone. plugin-service down, a planner that does not answer: the turn goes on as before.
 */
@Injectable()
export class PlatformNeedManager {
  private readonly logger = new Logger(PlatformNeedManager.name);
  private readonly decisions = new Map<string, { at: number; work: Promise<PlatformDecision> }>();
  private readonly lists = new Map<string, { at: number; value: PlatformCandidates }>();

  constructor(
    private readonly port: PluginConnectPort,
    private readonly connect: PlatformConnectManager,
    private readonly planner: ResearchGateService,
    @Optional() private readonly settings?: CachedSettingsReader,
  ) {}

  /** The context with the platform tools (and the outcome of any connect card) added. Never throws. */
  async prepare(input: PlatformTurnInput): Promise<AssembledContext> {
    const { context, threadId } = input;
    if (!this.applies(input) || threadId === null) return context;
    try {
      const decision = await this.decisionFor({ ...input, threadId });
      return this.apply(context, decision, {
        threadId,
        messageId: input.messageId,
        runId: input.runId,
        zeroRetention: input.zeroRetention,
      });
    } catch (error: unknown) {
      this.logger.warn(
        `prepare: platforms skipped - ${error instanceof Error ? error.message : 'unknown'}`,
      );
      return context;
    }
  }

  /** The platforms this user has connected (from the same short cache); empty when plugin-service cannot answer. */
  async connected(userId: string, threadId: string): Promise<readonly PlatformCandidate[]> {
    const list = await this.candidates(userId, threadId);
    return list?.candidates.filter((candidate) => candidate.connected) ?? [];
  }

  private applies(input: PlatformTurnInput): boolean {
    return (
      PLUGIN_TOOL_SURFACES.has(input.surface) &&
      (input.context.pluginRefs?.length ?? 0) === 0 &&
      input.userId !== 'system' &&
      input.text.trim().length > 0 &&
      // A local-only turn sends no message content out and uses no platform.
      currentLocalOnlyTurn() === undefined &&
      input.context.mediaLocalOnly !== true
    );
  }

  /**
   * One decision per message TEXT: Escalation builds a context per tier and Compare one per lane, and they share it. The
   * key is the message id and a hash of its words, so an edited message (same id, new words) is decided again. A decision
   * that is only a fact of the moment (a Stop, the list or the planner not answering) is used by the turn that asked and
   * then forgotten, so Regenerate does not inherit an aborted signal or a planner that was down.
   */
  private decisionFor(input: PlatformTurnInput & { threadId: string }): Promise<PlatformDecision> {
    const key = [input.userId, input.threadId, input.messageId ?? '', textHashOf(input.text)].join(
      '|',
    );
    const now = Date.now();
    const known = this.decisions.get(key);
    if (known !== undefined && now - known.at < PLATFORM_NEED_DECISION_TTL_MS) return known.work;
    const work = this.decide(input);
    const entry = { at: now, work };
    this.decisions.set(key, entry);
    this.trim(this.decisions, PLATFORM_NEED_DECISION_CACHE_MAX);
    void work.then(
      (decision) => {
        if (decision.transient === true && this.decisions.get(key) === entry) {
          this.decisions.delete(key);
        }
      },
      () => {
        if (this.decisions.get(key) === entry) this.decisions.delete(key);
      },
    );
    return work;
  }

  private async decide(input: PlatformTurnInput & { threadId: string }): Promise<PlatformDecision> {
    const list = await this.candidates(input.userId, input.threadId);
    // The list could not be read: this turn goes on as before, and the next one asks again.
    if (list === null) return { ...NO_PLATFORM_DECISION, transient: true };
    // "Try again" names no platform: the planner is still asked when the answer before used a connected one.
    const previousPlatforms = list.candidates
      .filter((one) => one.connected && input.previousPlatforms?.includes(one.slug) === true)
      .map((one) => one.slug);
    if (previousPlatforms.length === 0 && !mightNeedPlatform(input.text, list.candidates)) {
      return NO_PLATFORM_DECISION;
    }
    const verdict = await this.planner.askPlanner(
      buildPlatformNeedPrompt({
        text: input.text,
        previousText: input.previousText ?? '',
        previousPlatforms,
        candidates: list.candidates,
      }),
      PLATFORM_NEED_MAX_OUTPUT_TOKENS,
      parsePlatformVerdict,
    );
    // No planner model answered: the turn is exactly what it was. Never a keyword guess about the user's data.
    // Not remembered: the planner may well answer the next time (Regenerate).
    if (verdict === null) return { ...NO_PLATFORM_DECISION, transient: true };
    const chosen = guardPlatformVerdict(verdict, list.candidates, list.maxPerTurn);
    const refs: PluginRef[] = chosen.use.flatMap((candidate) =>
      candidate.installId === undefined
        ? []
        : [{ installId: candidate.installId, label: candidate.name }],
    );
    return chosen.connect === null
      ? { refs, notices: [] }
      : this.connectFirst(input, chosen.connect, refs);
  }

  private async connectFirst(
    input: PlatformTurnInput & { threadId: string },
    wanted: PlatformCandidate,
    refs: PluginRef[],
  ): Promise<PlatformDecision> {
    // A client that cannot show the card (the coding agent, a tab loaded before this existed) is never left waiting.
    if (input.context.platformCards !== true) {
      return {
        refs,
        notices: [{ code: PluginNoticeCode.CONNECT_UNAVAILABLE, pluginSlug: wanted.slug }],
        transient: true,
      };
    }
    const result = await this.connect.connect({
      userId: input.userId,
      threadId: input.threadId,
      messageId: input.messageId,
      surface: input.surface,
      slug: wanted.slug,
      stopSignal: input.context.userStopSignal,
    });
    // A new connection changes what plugin-service would list: forget this user's cached list.
    this.lists.delete(this.listKey(input.userId, input.threadId));
    const slug = wanted.slug;
    switch (result.outcome) {
      case PluginConnectOutcome.CONNECTED: {
        const installId = result.installId ?? (await this.installIdOf(input, slug));
        if (installId === undefined) {
          return {
            refs,
            notices: [{ code: PluginNoticeCode.CONNECT_UNAVAILABLE, pluginSlug: slug }],
            transient: true,
          };
        }
        return {
          refs: [...refs, { installId, label: wanted.name }],
          notices: [{ code: PluginNoticeCode.CONNECTED, pluginSlug: slug }],
        };
      }
      case PluginConnectOutcome.DECLINED: {
        return { refs, notices: [{ code: PluginNoticeCode.CONNECT_DECLINED, pluginSlug: slug }] };
      }
      case PluginConnectOutcome.EXPIRED: {
        return { refs, notices: [{ code: PluginNoticeCode.CONNECT_EXPIRED, pluginSlug: slug }] };
      }
      case PluginConnectOutcome.UNAVAILABLE: {
        return {
          refs,
          notices: [{ code: PluginNoticeCode.CONNECT_UNAVAILABLE, pluginSlug: slug }],
          transient: true,
        };
      }
      case PluginConnectOutcome.STOPPED: {
        return { refs, notices: [], stopSignal: result.stopSignal, transient: true };
      }
      default: {
        // SKIPPED: the user already said no to this platform, or it cannot be offered. Say nothing.
        return { refs, notices: [] };
      }
    }
  }

  /** The install of a platform that just became connected, read fresh from plugin-service. */
  private async installIdOf(input: PlatformTurnInput, slug: string): Promise<string | undefined> {
    const list = await this.candidates(input.userId, input.threadId ?? undefined, true);
    return list?.candidates.find((candidate) => candidate.slug === slug && candidate.connected)
      ?.installId;
  }

  private apply(
    context: AssembledContext,
    decision: PlatformDecision,
    turn: PluginTurn,
  ): AssembledContext {
    const withStop =
      decision.stopSignal === undefined
        ? context
        : { ...context, userStopSignal: decision.stopSignal };
    const withNotices = this.withNotices(withStop, decision.notices);
    if (decision.refs.length === 0) return withNotices;
    return {
      ...withPluginRefs(withNotices, decision.refs, turn),
      platformAuto: true,
    };
  }

  private withNotices(
    context: AssembledContext,
    notices: readonly PluginNotice[],
  ): AssembledContext {
    if (notices.length === 0) return context;
    const instruction = platformNoticeInstruction(notices);
    const existing = context.systemPrompt;
    return {
      ...context,
      platformNotices: [...(context.platformNotices ?? []), ...notices],
      ...(instruction.length === 0
        ? {}
        : {
            systemPrompt:
              existing === null || existing.length === 0
                ? instruction
                : `${existing}\n\n${instruction}`,
          }),
    };
  }

  private listKey(userId: string, threadId: string | undefined): string {
    return `${userId}|${threadId ?? ''}`;
  }

  /** The platform list, from a short cache. Null when plugin-service cannot answer (the turn goes on as before). */
  private async candidates(
    userId: string,
    threadId: string | undefined,
    fresh = false,
  ): Promise<PlatformCandidates | null> {
    const key = this.listKey(userId, threadId);
    const ttl =
      readChatSetting(this.settings, chatSettingsRegistry.settings.platformCandidatesCacheSeconds) *
      MS_PER_SECOND;
    const cached = this.lists.get(key);
    if (!fresh && cached !== undefined && Date.now() - cached.at < ttl) return cached.value;
    try {
      const value = await this.port.candidates({ userId, conversationId: threadId });
      this.lists.set(key, { at: Date.now(), value });
      this.trim(this.lists, PLATFORM_NEED_CANDIDATE_CACHE_MAX);
      return value;
    } catch (error: unknown) {
      this.logger.warn(
        `candidates: plugin-service unavailable - ${error instanceof Error ? error.message : 'unknown'}`,
      );
      return null;
    }
  }

  /** Drops the oldest entries past `max`; a Map iterates in insertion order. */
  private trim<T>(map: Map<string, T>, max: number): void {
    while (map.size > max) {
      const oldest = map.keys().next();
      if (oldest.done === true) return;
      map.delete(oldest.value);
    }
  }
}
