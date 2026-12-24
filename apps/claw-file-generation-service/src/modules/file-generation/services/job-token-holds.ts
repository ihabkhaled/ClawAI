import { Logger } from '@nestjs/common';

import {
  createQuotaTokenMeter,
  type TokenFinalize,
  type TokenReservation,
  type TokenSettlement,
  type TranslationTokenMeterPort,
} from '../../document-translation';
import { type FileGenerationRepository } from '../repositories/file-generation.repository';
import { type TokenHoldPayload } from '../types/file-generation-queue.types';
import { type FileGenerationRecord } from '../types/file-generation.types';
import { tokenHoldId } from '../utilities/job-hold.utility';

/**
 * The token quota a translation holds, written on the job's event log before it is taken and before it is settled. A
 * server that stops or dies in between therefore never leaves the user's day, week and month charged for nothing: the
 * next attempt, or the sweep once the job is finished, settles what is still open. auth-service settles one hold once,
 * so a late settlement of the first attempt changes nothing.
 */
export class JobTokenHolds implements TranslationTokenMeterPort {
  private readonly logger = new Logger(JobTokenHolds.name);
  /** The event of every hold this server is working under. */
  private readonly live = new Map<string, { eventId: string; payload: TokenHoldPayload }>();
  private readonly working = new Map<string, Promise<unknown>>();

  constructor(
    private readonly repository: FileGenerationRepository,
    private readonly meter: TranslationTokenMeterPort = createQuotaTokenMeter(),
  ) {}

  /** Runs one attempt of a job; its hold is settled, or left on record, when this ends. */
  async track<T>(job: FileGenerationRecord, attempt: Date, work: () => Promise<T>): Promise<T> {
    const running = this.runTracked(job, attempt, work);
    this.working.set(job.id, running);
    try {
      return await running;
    } finally {
      if (this.working.get(job.id) === running) {
        this.working.delete(job.id);
      }
    }
  }

  /** Waits until the job's own attempt has settled its tokens. Never rejects. */
  async idle(generationId: string): Promise<void> {
    try {
      await this.working.get(generationId);
    } catch {
      // The attempt's own failure is recorded on the job.
    }
  }

  /** Settles every hold a finished attempt left open. Never throws: what fails stays open for the sweep. */
  async settleLeft(generationId: string, userId: string): Promise<void> {
    try {
      for (const { eventId, payload } of await this.repository.findOpenTokenHolds(generationId)) {
        if (!this.live.has(payload.tokenHold)) {
          await this.settleOne(eventId, payload, userId);
        }
      }
    } catch (error: unknown) {
      this.logger.warn(`settleLeft: ${generationId} pending - ${(error as Error).message}`);
    }
  }

  async reserve(
    userId: string,
    estimatedTokens: number,
    holdId: string,
  ): Promise<TokenReservation> {
    await this.write(holdId, { estimate: estimatedTokens });
    const answer = await this.meter.reserve(userId, estimatedTokens, holdId);
    if (!answer.ok) {
      await this.write(holdId, { tokensOpen: false });
    }
    return answer;
  }

  async finalize(usage: TokenFinalize, holdId: string): Promise<TokenSettlement> {
    // Only the first line of a job settles its hold; the others just add what they used.
    if (usage.reservationId === undefined && usage.estimatedTokens === 0) {
      return this.meter.finalize(usage, holdId);
    }
    await this.write(holdId, { usage });
    const answer = await this.meter.finalize(usage, holdId);
    await this.write(holdId, { tokensOpen: false });
    return answer;
  }

  async release(
    userId: string,
    estimatedTokens: number,
    holdId: string,
    reservationId?: string,
  ): Promise<TokenSettlement> {
    const answer = await this.meter.release(userId, estimatedTokens, holdId, reservationId);
    await this.write(holdId, { tokensOpen: false });
    return answer;
  }

  private async runTracked<T>(
    job: FileGenerationRecord,
    attempt: Date,
    work: () => Promise<T>,
  ): Promise<T> {
    await this.settleLeft(job.id, job.userId);
    const holdId = tokenHoldId(job.id, attempt);
    const payload: TokenHoldPayload = { tokenHold: holdId, tokensOpen: true };
    const eventId = await this.repository.openTokenHold(job.id, payload);
    this.live.set(holdId, { eventId, payload });
    try {
      return await work();
    } finally {
      this.live.delete(holdId);
      await this.settleLeft(job.id, job.userId);
    }
  }

  private async settleOne(
    eventId: string,
    payload: TokenHoldPayload,
    userId: string,
  ): Promise<void> {
    const { tokenHold, estimate, usage } = payload;
    if (usage !== undefined) {
      await this.meter.finalize(usage, tokenHold);
    } else if (estimate !== undefined) {
      await this.meter.release(userId, estimate, tokenHold, tokenHold);
    }
    await this.repository.updateEventPayload(eventId, { ...payload, tokensOpen: false });
  }

  private async write(holdId: string, change: Partial<TokenHoldPayload>): Promise<void> {
    const hold = this.live.get(holdId);
    if (hold !== undefined) {
      hold.payload = { ...hold.payload, ...change };
      await this.repository.updateEventPayload(hold.eventId, hold.payload);
    }
  }
}
