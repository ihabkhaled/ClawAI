import { ConflictException, Injectable, Optional } from '@nestjs/common';

import { BreakerDecision } from '../../../common/enums/breaker-decision.enum';
import { CallEffect } from '../../../common/enums/call-effect.enum';
import { ConsentDecision } from '../../../common/enums/consent-decision.enum';
import { InvokeErrorCode } from '../../../common/enums/invoke-error-code.enum';
import { InvokeOutcome } from '../../../common/enums/invoke-outcome.enum';
import { QuotaSettlement } from '../../../common/enums/quota-settlement.enum';
import { RiskLevel } from '../../../common/enums/risk-level.enum';
import { RuntimeKind } from '../../../common/enums/runtime-kind.enum';
import { TargetKind } from '../../../common/enums/target-kind.enum';
import { ConsentFlowManager } from '../../consent-requests/managers/consent-flow.manager';
import { type ConsentReview } from '../../consent-requests/types/consent-request.types';
import { McpServerHealthManager } from '../../mcp-servers/managers/mcp-server-health.manager';
import {
  RUN_IN_PROGRESS_TEXT,
  RUN_REPLAY_NO_RESULT_TEXT,
  RUN_REPLAY_NOTE,
  RUN_SENT_UNKNOWN_TEXT,
  RUN_UNKNOWN_TEXT,
} from '../../run-ledger/constants/run-ledger.constants';
import { RunLedgerManager } from '../../run-ledger/managers/run-ledger.manager';
import { effectIsUnknown } from '../../run-ledger/utilities/claim-disposition.utility';
import {
  type ClaimDecision,
  type RunTag,
  type UnknownReason,
} from '../../run-ledger/types/run-ledger.types';
import { RuntimeSettingsManager } from '../../runtime-settings/managers/runtime-settings.manager';
import { type RuntimeSettings } from '../../runtime-settings/types/runtime-settings.types';
import { NATIVE_TOOL_PREFIX, TOOL_TIMEOUT_MAX_MS } from '../../catalog/constants/catalog.constants';
import { type InvokeBody } from '../dto/invoke.dto';
import { BuiltinExecutorManager } from '../managers/builtin-executor.manager';
import { CallLimiterManager } from '../managers/call-limiter.manager';
import { ConsentGateManager } from '../managers/consent-gate.manager';
import { InvocationAuditManager } from '../managers/invocation-audit.manager';
import { InvokeTargetManager } from '../managers/invoke-target.manager';
import { McpExecutorManager } from '../managers/mcp-executor.manager';
import { PluginCallsQuotaManager } from '../managers/plugin-calls-quota.manager';
import { RuntimePlanGateManager } from '../managers/runtime-plan-gate.manager';
import { ToolArgumentsManager } from '../managers/tool-arguments.manager';
import {
  type CallContext,
  type ExecutionContext,
  type ExecutionResult,
  type InvokeExtras,
  type InvokeResponse,
  type InvokeTarget,
  type QuotaDetail,
} from '../types/invoke.types';
import { buildArgsPreview, hashArguments } from '../utilities/build-args-preview.utility';
import { fenceToolResult } from '../utilities/fence-tool-result.utility';
import { mayCarryTextOutside } from '../utilities/sends-text-outside.utility';
import { HARD_TIMEOUT_GRACE_MS } from '../constants/runtime.constants';

/**
 * POST /plugins/invoke. One call, in this order, and each step can end it:
 *
 *  1. duplicate call id (same user) -> 409
 *  2. the target is the caller's and has the tool -> else 404 (same answer for "not yours")
 *  3. the plan allows plugins -> else 403, or 503 when the plan cannot be read (fail closed)
 *  4. arguments valid against the tool's schema -> else 400
 *  5. target switched off / withdrawn / awaiting review -> BLOCKED
 *  6. consent: READ never asks; WRITE asks until granted; DESTRUCTIVE every call; a tainted turn
 *     asks for every non-READ call -> CONSENT_REQUIRED (no quota held, no audit row, so the same
 *     call id can be sent again once the user said yes). The question is stored as a consent
 *     request; the resumed call names it (`consentRequestId`) and spends it once, bound to the
 *     call id and the argument hash. A request the user denied or let lapse refuses the call.
 *  7. per-user rate and concurrency -> RATE_LIMITED
 *  8. server circuit breaker -> BLOCKED
 *  8b. a non-READ call of a user request (chat-service sends `run`) claims its place in the run ledger: the first
 *     call of the request runs; any other call of the same request (another lane, a fallback, a tier, a
 *     redelivery) is answered with the first call's stored outcome and sends nothing. An unknown outcome is
 *     never repeated.
 *  9. hold one PLUGIN_CALLS run with auth-service -> QUOTA_EXCEEDED (idempotent per call id)
 * 10. run under a deadline and a result cap; settle the hold (consume on OK, release otherwise)
 * 11. fence the result as untrusted data, write the audit row (no payloads), answer
 */
@Injectable()
export class PluginInvokeService {
  private readonly inFlightCalls = new Set<string>();

  constructor(
    private readonly targets: InvokeTargetManager,
    private readonly planGate: RuntimePlanGateManager,
    private readonly argumentsManager: ToolArgumentsManager,
    private readonly consent: ConsentGateManager,
    private readonly settings: RuntimeSettingsManager,
    private readonly limiter: CallLimiterManager,
    private readonly quota: PluginCallsQuotaManager,
    private readonly builtin: BuiltinExecutorManager,
    private readonly mcp: McpExecutorManager,
    private readonly health: McpServerHealthManager,
    private readonly audit: InvocationAuditManager,
    @Optional() private readonly consentFlow?: ConsentFlowManager,
    @Optional() private readonly ledger?: RunLedgerManager,
  ) {}

  async invoke(
    userId: string,
    body: InvokeBody & InvokeExtras,
    signal: AbortSignal,
  ): Promise<InvokeResponse> {
    const key = `${userId}:${body.callId}`;
    if (this.inFlightCalls.has(key)) throw this.duplicate();
    this.inFlightCalls.add(key);
    try {
      if (await this.audit.alreadyRecorded(userId, body.callId)) throw this.duplicate();
      return await this.run(userId, body, signal);
    } finally {
      this.inFlightCalls.delete(key);
    }
  }

  private async run(
    userId: string,
    body: InvokeBody & InvokeExtras,
    signal: AbortSignal,
  ): Promise<InvokeResponse> {
    const started = Date.now();
    const { target, blocked } = await this.targets.resolve(userId, body);
    await this.planGate.assertAllowed(userId);
    const args = this.argumentsManager.prepare(target.inputSchema, body.args);
    const context = this.contextOf(userId, body, target, args, started);
    if (blocked !== null) {
      return this.refuse(context, InvokeOutcome.BLOCKED, blocked, ConsentDecision.NOT_REQUIRED);
    }
    // Another loop of this request already made (or is making) this change: its outcome is the answer, no card.
    if (this.guardedByLedger(context)) {
      const earlier = await this.earlierAnswer(context);
      if (earlier !== null) return earlier;
    }
    return this.decideConsent(context, body, args, signal);
  }

  private contextOf(
    userId: string,
    body: InvokeBody & InvokeExtras,
    target: InvokeTarget,
    args: Record<string, unknown>,
    started: number,
  ): CallContext {
    return {
      userId,
      callId: body.callId,
      surface: body.surface,
      conversationId: body.conversationId,
      messageId: body.messageId,
      tainted: body.tainted,
      target,
      argsHash: hashArguments(args),
      started,
      ...(body.run === undefined ? {} : { run: body.run }),
      keepResult: body.zeroRetention !== true,
    };
  }

  /** Step 6: asks the user, refuses, or lets the call through. */
  private async decideConsent(
    context: CallContext,
    body: InvokeBody & InvokeExtras,
    args: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<InvokeResponse> {
    const { target } = context;
    // Only a connected account's READ looks at the setting; every other call adds no extra step.
    const readAsk =
      target.riskLevel === RiskLevel.READ && target.accountConnected === true
        ? await this.askBeforeRead()
        : false;
    // A READ that could carry text out of a tainted turn asks too (a connected account does not excuse it unless the
    // catalogue says the platform is the only recipient), so it needs the same card handling.
    const outboundText =
      target.riskLevel === RiskLevel.READ && body.tainted && mayCarryTextOutside(target);
    const review = await this.reviewConsent(context.userId, body, context, readAsk || outboundText);
    if (review.refusal !== null) {
      return this.refuse(
        context,
        InvokeOutcome.BLOCKED,
        review.refusal,
        ConsentDecision.NOT_REQUIRED,
      );
    }
    const verdict = this.consent.decide({
      riskLevel: target.riskLevel,
      consentGranted: target.consentGranted,
      tainted: body.tainted,
      userApproved: body.userApproved || review.redeemed,
      extraGrant: review.extraGrant,
      askBeforeRead: readAsk,
      accountConnected: target.accountConnected === true,
      outboundText,
    });
    return verdict.required
      ? this.askConsent(context, verdict.decision, args)
      : this.admitted(context, args, verdict.decision, signal);
  }

  private async admitted(
    context: CallContext,
    args: Record<string, unknown>,
    decision: ConsentDecision,
    signal: AbortSignal,
  ): Promise<InvokeResponse> {
    const settings = await this.settings.load();
    const slot = await this.limiter.acquire(context.userId, {
      ratePerMinute: settings.ratePerMinute,
      concurrentPerUser: settings.concurrentPerUser,
    });
    if (!slot.ok) return this.refuse(context, InvokeOutcome.RATE_LIMITED, slot.errorCode, decision);
    try {
      return await this.guarded(context, args, decision, settings, signal);
    } finally {
      slot.release();
    }
  }

  private async guarded(
    context: CallContext,
    args: Record<string, unknown>,
    decision: ConsentDecision,
    settings: RuntimeSettings,
    signal: AbortSignal,
  ): Promise<InvokeResponse> {
    if ((await this.admitServer(context.target)) === BreakerDecision.OPEN) {
      return this.refuse(context, InvokeOutcome.BLOCKED, InvokeErrorCode.BREAKER_OPEN, decision);
    }
    // No await at all for a call the ledger does not guard: the path of a plain call is unchanged.
    const claim = this.guardedByLedger(context) ? await this.claimRun(context) : null;
    if (claim !== null && claim.kind !== 'PROCEED')
      return this.answerFromLedger(context, claim, decision);
    const hold = await this.quota.reserve(context.userId, context.callId);
    if (!hold.allowed) {
      await this.releaseClaim(context, claim);
      return this.refuse(
        context,
        InvokeOutcome.QUOTA_EXCEEDED,
        hold.errorCode,
        decision,
        hold.detail,
      );
    }
    const result = await this.execute(context, args, settings, signal);
    if (claim !== null) await this.endClaim(context, claim, result, settings);
    if (hold.reservationId !== null) {
      await this.quota.settle(
        hold.reservationId,
        result.outcome === InvokeOutcome.OK ? QuotaSettlement.CONSUME : QuotaSettlement.RELEASE,
      );
    }
    await this.recordHealth(context.target, result);
    return this.finish(context, this.reported(context, result), decision, settings);
  }

  /**
   * What the caller is told. A change (a non-READ call) that was sent but whose end is not known is answered with
   * RUN_OUTCOME_UNKNOWN, never as a plain failure: it may have happened. A READ changes nothing and keeps its own code.
   */
  private reported(context: CallContext, result: ExecutionResult): ExecutionResult {
    if (context.target.riskLevel === RiskLevel.READ) return result;
    if (!effectIsUnknown(result.outcome, result.errorCode, result.effect)) return result;
    return {
      ...result,
      errorCode: InvokeErrorCode.RUN_OUTCOME_UNKNOWN,
      text: RUN_SENT_UNKNOWN_TEXT,
    };
  }

  /** The ledger key of a call: the install or server it goes to. */
  private targetKeyOf(target: InvokeTarget): string {
    return target.installId ?? target.serverId ?? target.slug;
  }

  /** True for a call the ledger guards: a non-READ call of a user request, with the ledger wired. */
  private guardedByLedger(context: CallContext): context is CallContext & { run: RunTag } {
    return (
      this.ledger !== undefined &&
      context.run !== undefined &&
      context.target.riskLevel !== RiskLevel.READ
    );
  }

  /** Before consent: an outcome already stored by another loop of this request, or null. A broken ledger asks nothing here. */
  private async earlierAnswer(context: CallContext): Promise<InvokeResponse | null> {
    if (!this.guardedByLedger(context) || this.ledger === undefined) return null;
    try {
      const seen = await this.ledger.peek({
        userId: context.userId,
        run: context.run,
        targetKey: this.targetKeyOf(context.target),
        toolName: context.target.toolName,
        callId: context.callId,
      });
      return seen === null
        ? null
        : await this.answerFromLedger(context, seen, ConsentDecision.NOT_REQUIRED);
    } catch {
      return null;
    }
  }

  /**
   * Claims this call's place in the run ledger. Null: the call is not guarded. PROCEED: it may run and must end the
   * claim. Anything else answers the call. A ledger that cannot be read refuses the change: nothing is made unguarded.
   */
  private async claimRun(context: CallContext): Promise<ClaimDecision | null> {
    if (!this.guardedByLedger(context) || this.ledger === undefined) return null;
    try {
      return await this.ledger.claim({
        userId: context.userId,
        run: context.run,
        targetKey: this.targetKeyOf(context.target),
        toolName: context.target.toolName,
        callId: context.callId,
      });
    } catch {
      return { kind: 'UNKNOWN', reason: 'LEDGER_UNAVAILABLE' };
    }
  }

  private async releaseClaim(context: CallContext, claim: ClaimDecision | null): Promise<void> {
    if (claim?.kind !== 'PROCEED' || this.ledger === undefined) return;
    await this.ledger.release(context.userId, claim.claimId).catch(() => undefined);
  }

  /** Stores what the call that held the claim ended with, for the other loops of the request. Never throws. */
  private async endClaim(
    context: CallContext,
    claim: ClaimDecision | null,
    result: ExecutionResult,
    settings: RuntimeSettings,
  ): Promise<void> {
    if (claim?.kind !== 'PROCEED' || this.ledger === undefined) return;
    await this.ledger
      .finish(context.userId, claim.claimId, {
        outcome: result.outcome,
        errorCode: result.errorCode,
        effect: result.effect,
        text: result.text,
        truncated: result.truncated,
        slug: context.target.slug,
        toolName: context.target.toolName,
        maxBytes: this.resultCap(context.target, settings),
        keepResult: context.keepResult !== false,
      })
      .catch(() => undefined);
  }

  /** The call is answered from the first call of this request; nothing is sent to the platform and no quota is held. */
  private async answerFromLedger(
    context: CallContext,
    claim: Exclude<ClaimDecision, { kind: 'PROCEED' }>,
    decision: ConsentDecision,
  ): Promise<InvokeResponse> {
    const durationMs = Date.now() - context.started;
    const answered = this.ledgerAnswer(claim);
    await this.audit.record({
      userId: context.userId,
      target: context.target,
      callId: context.callId,
      surface: context.surface,
      conversationId: context.conversationId,
      messageId: context.messageId,
      status: answered.outcome,
      consentDecision: decision,
      tainted: context.tainted,
      argsHash: context.argsHash,
      resultBytes: null,
      truncated: answered.truncated,
      errorCode: answered.auditCode,
      durationMs,
    });
    return this.response(context, answered.outcome, {
      content: answered.content,
      truncated: answered.truncated,
      errorCode: answered.errorCode,
      durationMs,
    });
  }

  private ledgerAnswer(claim: Exclude<ClaimDecision, { kind: 'PROCEED' }>): {
    outcome: InvokeOutcome;
    content: string;
    truncated: boolean;
    errorCode: string | null;
    auditCode: string;
  } {
    if (claim.kind === 'REPLAY') {
      const { replay } = claim;
      return {
        outcome: this.outcomeOf(replay.outcome),
        content: `${RUN_REPLAY_NOTE}\n${replay.content ?? RUN_REPLAY_NO_RESULT_TEXT}`,
        truncated: replay.truncated,
        errorCode: replay.errorCode,
        auditCode: InvokeErrorCode.RUN_REPLAYED,
      };
    }
    const code = this.unknownCode(claim.reason);
    return {
      outcome: InvokeOutcome.ERROR,
      content: claim.reason === 'IN_PROGRESS' ? RUN_IN_PROGRESS_TEXT : RUN_UNKNOWN_TEXT,
      truncated: false,
      errorCode: code,
      auditCode: code,
    };
  }

  private unknownCode(reason: UnknownReason): InvokeErrorCode {
    if (reason === 'IN_PROGRESS') return InvokeErrorCode.RUN_IN_PROGRESS;
    return reason === 'LEDGER_UNAVAILABLE'
      ? InvokeErrorCode.RUN_LEDGER_UNAVAILABLE
      : InvokeErrorCode.RUN_OUTCOME_UNKNOWN;
  }

  private outcomeOf(stored: string): InvokeOutcome {
    return Object.values(InvokeOutcome).find((value) => value === stored) ?? InvokeOutcome.ERROR;
  }

  /** Runs the tool. Never throws: whatever happens becomes a result, so the hold is always settled. */
  private async execute(
    context: CallContext,
    args: Record<string, unknown>,
    settings: RuntimeSettings,
    signal: AbortSignal,
  ): Promise<ExecutionResult> {
    const target = context.target;
    const timeoutMs = Math.min(target.timeoutMs ?? settings.callTimeoutMs, TOOL_TIMEOUT_MAX_MS);
    const controller = new AbortController();
    const state = { timedOut: false };
    const onAbort = (): void => {
      controller.abort();
    };
    signal.addEventListener('abort', onAbort, { once: true });
    let hardTimer: NodeJS.Timeout | undefined;
    const deadline = new Promise<ExecutionResult>((resolve) => {
      hardTimer = setTimeout(() => {
        state.timedOut = true;
        controller.abort();
        resolve(this.timedOut());
      }, timeoutMs + HARD_TIMEOUT_GRACE_MS);
    });
    const executionContext: ExecutionContext = {
      userId: context.userId,
      signal: controller.signal,
      timeoutMs,
      maxResultBytes: this.resultCap(target, settings),
    };
    try {
      const result = await Promise.race([this.dispatch(target, args, executionContext), deadline]);
      return state.timedOut ? this.timedOut() : result;
    } catch {
      return this.unexpected();
    } finally {
      clearTimeout(hardTimer);
      signal.removeEventListener('abort', onAbort);
    }
  }

  private dispatch(
    target: InvokeTarget,
    args: Record<string, unknown>,
    context: ExecutionContext,
  ): Promise<ExecutionResult> {
    return target.kind === TargetKind.CATALOG && target.runtimeKind === RuntimeKind.BUILTIN
      ? this.builtin.execute(target, args, context)
      : this.mcp.execute(target, args, context);
  }

  private async admitServer(target: InvokeTarget): Promise<BreakerDecision> {
    if (target.kind !== TargetKind.SERVER || target.serverId === null) return BreakerDecision.ALLOW;
    return this.health.admit({
      id: target.serverId,
      failureCount: target.failureCount,
      breakerOpenedAt: target.breakerOpenedAt,
    });
  }

  private async recordHealth(target: InvokeTarget, result: ExecutionResult): Promise<void> {
    if (target.kind !== TargetKind.SERVER || target.serverId === null) return;
    if (result.serverFault) {
      await this.health.failed(target.serverId, result.errorCode ?? InvokeErrorCode.TOOL_FAILED);
    } else if (
      result.outcome === InvokeOutcome.OK ||
      result.errorCode === InvokeErrorCode.TOOL_FAILED
    ) {
      await this.health.succeeded(target.serverId);
    }
  }

  private async finish(
    context: CallContext,
    result: ExecutionResult,
    decision: ConsentDecision,
    settings: RuntimeSettings,
  ): Promise<InvokeResponse> {
    const fenced = fenceToolResult({
      slug: context.target.slug,
      toolName: context.target.toolName,
      text: result.text,
      maxBytes: this.resultCap(context.target, settings),
      alreadyTruncated: result.truncated,
    });
    const durationMs = Date.now() - context.started;
    await this.audit.record({
      userId: context.userId,
      target: context.target,
      callId: context.callId,
      surface: context.surface,
      conversationId: context.conversationId,
      messageId: context.messageId,
      status: result.outcome,
      consentDecision: decision,
      tainted: context.tainted,
      argsHash: context.argsHash,
      resultBytes: fenced.bytes,
      truncated: fenced.truncated,
      errorCode: result.errorCode,
      durationMs,
    });
    return this.response(context, result.outcome, {
      content: fenced.content,
      truncated: fenced.truncated,
      errorCode: result.errorCode,
      durationMs,
    });
  }

  private async refuse(
    context: CallContext,
    outcome: InvokeOutcome,
    errorCode: InvokeErrorCode,
    decision: ConsentDecision,
    quota: QuotaDetail | null = null,
  ): Promise<InvokeResponse> {
    const durationMs = Date.now() - context.started;
    await this.audit.record({
      userId: context.userId,
      target: context.target,
      callId: context.callId,
      surface: context.surface,
      conversationId: context.conversationId,
      messageId: context.messageId,
      status: outcome,
      consentDecision: decision,
      tainted: context.tainted,
      argsHash: context.argsHash,
      resultBytes: null,
      truncated: false,
      errorCode,
      durationMs,
    });
    return this.response(context, outcome, {
      content: null,
      truncated: false,
      errorCode,
      durationMs,
      quota,
    });
  }

  /** Reading a connected account opens private data, so it asks too while the admin setting is on. */
  private async askBeforeRead(): Promise<boolean> {
    return (await this.settings.load()).askBeforeRead === true;
  }

  private async reviewConsent(
    userId: string,
    body: InvokeBody,
    context: CallContext,
    readAsk: boolean,
  ): Promise<ConsentReview> {
    const flow = this.consentFlow;
    return (context.target.riskLevel === RiskLevel.READ && !readAsk) || flow === undefined
      ? { redeemed: false, extraGrant: false, refusal: null }
      : flow.review(userId, body, context.target, context.argsHash);
  }

  /**
   * A question, not a result: nothing is held, nothing is audited, the same call id can be sent
   * again. The question is stored as a consent request so the chat card can show it, survive a
   * reload and be answered by the user.
   */
  private async askConsent(
    context: CallContext,
    reason: ConsentDecision,
    args: Record<string, unknown>,
  ): Promise<InvokeResponse> {
    const base = { reason, argsHash: context.argsHash, argsPreview: buildArgsPreview(args) };
    const request =
      this.consentFlow === undefined ? null : await this.consentFlow.open(context, reason, args);
    const reply = this.response(context, InvokeOutcome.CONSENT_REQUIRED, {
      content: null,
      truncated: false,
      errorCode: null,
      durationMs: Date.now() - context.started,
      consent:
        request === null
          ? base
          : {
              ...base,
              requestId: request.id,
              expiresAt: request.expiresAt,
              options: request.options,
            },
    });
    return request === null ? reply : { ...reply, callId: request.callId };
  }

  private response(
    context: CallContext,
    status: InvokeOutcome,
    parts: {
      content: string | null;
      truncated: boolean;
      errorCode: string | null;
      durationMs: number;
      quota?: QuotaDetail | null;
      consent?: InvokeResponse['consent'];
    },
  ): InvokeResponse {
    return {
      callId: context.callId,
      status,
      content: parts.content,
      truncated: parts.truncated,
      untrusted: true,
      durationMs: parts.durationMs,
      riskLevel: context.target.riskLevel,
      nativeName: `${NATIVE_TOOL_PREFIX}_${context.target.slug}_${context.target.toolName}`,
      errorCode: parts.errorCode,
      consent: parts.consent ?? null,
      quota: parts.quota ?? null,
    };
  }

  private resultCap(target: InvokeTarget, settings: RuntimeSettings): number {
    return Math.min(target.maxResultBytes ?? settings.maxResultBytes, settings.maxResultBytes);
  }

  private timedOut(): ExecutionResult {
    return {
      outcome: InvokeOutcome.TIMEOUT,
      text: 'The tool took too long and was stopped.',
      errorCode: InvokeErrorCode.TIMED_OUT,
      serverFault: true,
      truncated: false,
      // Our own deadline fired: whether the platform acted on the request is not known.
      effect: CallEffect.UNKNOWN,
    };
  }

  private unexpected(): ExecutionResult {
    return {
      outcome: InvokeOutcome.ERROR,
      text: 'The tool failed.',
      errorCode: InvokeErrorCode.ADAPTER_FAILED,
      serverFault: false,
      truncated: false,
    };
  }

  private duplicate(): ConflictException {
    return new ConflictException({
      message: 'This call id was already used',
      errorCode: InvokeErrorCode.CALL_DUPLICATE,
    });
  }
}
