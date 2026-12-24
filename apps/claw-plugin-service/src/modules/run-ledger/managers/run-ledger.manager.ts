import { randomUUID } from 'node:crypto';

import { Injectable } from '@nestjs/common';

import { RunClaimState } from '../../../generated/prisma';
import { fenceToolResult } from '../../runtime/utilities/fence-tool-result.utility';
import { RUN_LEDGER_MAX_ATTEMPTS, RUN_LEDGER_POLL_MS } from '../constants/run-ledger.constants';
import { RunLedgerRepository } from '../repositories/run-ledger.repository';
import type {
  Answered,
  ClaimDecision,
  ClaimInput,
  ClaimRow,
  ClaimStep,
  EndedCall,
  RunKey,
  RunLedgerSettings,
  SettleClaim,
} from '../types/run-ledger.types';
import { dispositionOf } from '../utilities/claim-disposition.utility';
import { ownerKeyOf } from '../utilities/run-key.utility';
import { RunLedgerSettingsManager } from './run-ledger-settings.manager';

/**
 * A change happens once per user request. Before a non-READ tool call is sent, `claim` records it under
 * (user, run, target, tool). The first loop to claim owns the tool for that run: it may make further deliberate
 * calls (its next ordinal), and every other loop (a Compare lane, a fallback model, an escalation tier, a lab step,
 * a redelivered event) only ever gets the first call's stored outcome, waiting a bounded time while it is running.
 * A call whose end is not known is never repeated. Rows hold no arguments and expire by a setting.
 */
@Injectable()
export class RunLedgerManager {
  constructor(
    private readonly rows: RunLedgerRepository,
    private readonly settings: RunLedgerSettingsManager,
  ) {}

  /** May this call run? PROCEED holds the claim: the caller must `settle` or `release` it. */
  async claim(input: ClaimInput): Promise<ClaimDecision> {
    const settings = await this.settings.load();
    for (let attempt = 0; attempt < RUN_LEDGER_MAX_ATTEMPTS; attempt += 1) {
      const step = await this.step(input, settings, true);
      if (step !== 'RETRY' && step !== 'NONE') return step;
    }
    return { kind: 'UNKNOWN', reason: 'IN_PROGRESS' };
  }

  /**
   * Before a consent question: when ANOTHER loop already claimed this change, its outcome is the answer and no
   * card is raised for a call that would only be replayed. Null when there is nothing to replay.
   */
  async peek(input: ClaimInput): Promise<Answered | null> {
    const settings = await this.settings.load();
    for (let attempt = 0; attempt < RUN_LEDGER_MAX_ATTEMPTS; attempt += 1) {
      const step = await this.step(input, settings, false);
      if (step === 'NONE') return null;
      if (step !== 'RETRY') return step.kind === 'PROCEED' ? null : step;
    }
    return null;
  }

  /**
   * The call that held a claim has ended. A call that never left frees the claim; one whose end is not known is kept
   * as such (never repeated); every other outcome is stored for later calls, with a capped, fenced result excerpt
   * unless the turn keeps no data or the setting keeps none.
   */
  async finish(userId: string, claimId: string, ended: EndedCall): Promise<void> {
    const disposition = dispositionOf(ended.outcome, ended.errorCode, ended.effect);
    if (disposition === 'RELEASE') {
      await this.rows.release(userId, claimId);
      return;
    }
    const settings = await this.settings.load();
    const keep = ended.keepResult && settings.replayMaxBytes > 0;
    const fenced = keep
      ? fenceToolResult({
          slug: ended.slug,
          toolName: ended.toolName,
          text: ended.text,
          maxBytes: Math.min(settings.replayMaxBytes, ended.maxBytes),
          alreadyTruncated: ended.truncated,
        })
      : null;
    const settle: SettleClaim = {
      outcome: ended.outcome,
      errorCode: ended.errorCode,
      unknown: disposition === 'KEEP_UNKNOWN',
      content: fenced?.content ?? null,
      truncated: fenced?.truncated ?? false,
    };
    await this.rows.settle(userId, claimId, settle, new Date());
  }

  /** A claim whose call was refused before it was sent (no quota, for one): another call may take its place. */
  async release(userId: string, claimId: string): Promise<void> {
    await this.rows.release(userId, claimId);
  }

  private async step(
    input: ClaimInput,
    settings: RunLedgerSettings,
    mayClaim: boolean,
  ): Promise<ClaimStep> {
    const key = this.keyOf(input);
    const ownerKey = ownerKeyOf(key);
    const now = new Date();
    let owner = await this.rows.findOwnerRow(ownerKey);
    if (owner !== null && owner.expiresAt <= now) {
      // Only what is expired at THIS caller's now goes: another caller may have cleared it and claimed again since.
      await this.rows.deleteExpiredRunTool(key, now);
      owner = await this.rows.findOwnerRow(ownerKey);
      if (owner === null) {
        // No owner left. A live row of the same run (a crash can leave one) still says the change was made.
        const left = await this.rows.findLatest(key);
        if (left !== null) return this.answer(left, settings);
      }
    }
    if (owner === null) return mayClaim ? this.elect(input, settings, ownerKey, now) : 'NONE';
    if (owner.ownerId === input.run.owner) {
      return this.ownLoop(input, settings, key, ownerKey, mayClaim, now);
    }
    const row =
      (await this.rows.findByOrdinal(key, input.run.ordinal)) ?? (await this.rows.findLatest(key));
    return row === null ? 'RETRY' : this.answer(row, settings);
  }

  /** First call of the run for this tool: it takes the claim and becomes the owner. */
  private async elect(
    input: ClaimInput,
    settings: RunLedgerSettings,
    ownerKey: string,
    now: Date,
  ): Promise<ClaimStep> {
    const id = randomUUID();
    const won = await this.rows.insert({
      id,
      ...this.keyOf(input),
      ordinal: input.run.ordinal,
      ownerId: input.run.owner,
      callId: input.callId,
      expiresAt: new Date(now.getTime() + settings.retentionMs),
      ownerKey,
    });
    return won ? { kind: 'PROCEED', claimId: id } : 'RETRY';
  }

  /** The owning loop again: a new ordinal is a deliberate further call; a known ordinal is its own earlier call. */
  private async ownLoop(
    input: ClaimInput,
    settings: RunLedgerSettings,
    key: RunKey,
    ownerKey: string,
    mayClaim: boolean,
    now: Date,
  ): Promise<ClaimStep> {
    const same = await this.rows.findByOrdinal(key, input.run.ordinal);
    if (same !== null) return mayClaim ? this.answer(same, settings) : 'NONE';
    if (!mayClaim) return 'NONE';
    const id = randomUUID();
    const expiresAt = new Date(now.getTime() + settings.retentionMs);
    // The owner row must outlive every call of its loop, or the run could be elected again while it is still going.
    await this.rows.extendOwner(ownerKey, expiresAt, now);
    const won = await this.rows.insert({
      id,
      ...key,
      ordinal: input.run.ordinal,
      ownerId: input.run.owner,
      callId: input.callId,
      expiresAt,
      ownerKey: null,
    });
    return won ? { kind: 'PROCEED', claimId: id } : 'RETRY';
  }

  /** What an existing claim says: its stored outcome, or (while it runs) a bounded wait for one. */
  private async answer(row: ClaimRow, settings: RunLedgerSettings): Promise<ClaimStep> {
    let current: ClaimRow | null = row;
    const deadline = Date.now() + settings.waitMs;
    for (;;) {
      if (current === null) return 'RETRY';
      if (current.state === RunClaimState.SETTLED) return this.settled(current);
      if (Date.now() - current.createdAt.getTime() >= settings.staleMs) {
        await this.rows.markUnknown(current.userId, current.id, new Date());
        return { kind: 'UNKNOWN', reason: 'OUTCOME_UNKNOWN' };
      }
      if (Date.now() >= deadline) return { kind: 'UNKNOWN', reason: 'IN_PROGRESS' };
      await new Promise<void>((resolve) => {
        setTimeout(resolve, RUN_LEDGER_POLL_MS);
      });
      current = await this.rows.findById(current.userId, current.id);
    }
  }

  private settled(row: ClaimRow): ClaimDecision {
    if (row.unknown) return { kind: 'UNKNOWN', reason: 'OUTCOME_UNKNOWN' };
    return {
      kind: 'REPLAY',
      replay: {
        outcome: row.outcome ?? 'OK',
        errorCode: row.errorCode,
        content: row.content,
        truncated: row.truncated,
      },
    };
  }

  private keyOf(input: ClaimInput): RunKey {
    return {
      userId: input.userId,
      runId: input.run.id,
      targetKey: input.targetKey,
      toolName: input.toolName,
    };
  }
}
