import { HttpStatus, Logger } from '@nestjs/common';
import axios from 'axios';

import { AppConfig } from '../../../app/config/app.config';
import { buildInterServiceAuthHeader, httpPost } from '../../../common/utilities';
import { FILE_ALLOWANCE_FEATURE } from '../constants/file-generation-queue.constants';
import { type FileGenerationRepository } from '../repositories/file-generation.repository';
import {
  type FileAllowanceFeature,
  type FileAllowanceOutcome,
  type FileAllowanceReservation,
  type FileAllowanceSettlement,
  type PendingReservation,
} from '../types/file-generation-queue.types';

/**
 * A file takes its allowance only when it is delivered. The caller reserves, this service consumes on
 * a verified file and releases on every failure. The reservation lives on the job's event log, so a
 * settle that fails is tried again by the sweep. One job never costs more than one slot, however many
 * holds its retries left behind.
 */
export class FileGenerationAllowance {
  private readonly logger = new Logger(FileGenerationAllowance.name);

  constructor(private readonly repository: FileGenerationRepository) {}

  /**
   * The holds open now. Read them BEFORE the status that decides their fate and pass them on: a retry may add its own
   * hold in between, and that one belongs to the job that runs next.
   */
  async open(generationId: string): Promise<PendingReservation[]> {
    return this.repository.findPendingReservations(generationId);
  }

  /**
   * Never throws: a failed settle stays pending and must not change the job's result. Only `seen` holds, when given.
   * `turnedAway`: the job was never started, for want of a place. It is written on the hold first, so a settle that is
   * tried again later still knows it; left out, what is written there stands.
   * `code`: how a failed job ended (its error code), said to auth-service with the release; it decides whether the
   * model tokens of the try are given back (ADR-319).
   */
  async settle(
    generationId: string,
    outcome: FileAllowanceOutcome,
    seen?: readonly PendingReservation[],
    turnedAway?: boolean,
    code?: string,
  ): Promise<void> {
    try {
      const pending = await this.marked(
        this.among(await this.open(generationId), seen),
        turnedAway,
      );
      const charged =
        pending.find((hold) => hold.delivered) ??
        (outcome === 'CONSUME' ? pending.at(-1) : undefined);
      if (charged?.delivered === false) {
        await this.repository.updateEventPayload(charged.eventId, {
          ...this.identity(charged),
          pending: true,
          delivered: true,
        });
      }
      // The spare holds go back first: if that fails, no later sweep can find one alone and charge it.
      const holds = new Set(pending.map((hold) => hold.reservationId));
      for (const id of holds) {
        if (id !== charged?.reservationId) {
          await this.close(generationId, id, pending, 'RELEASE', code);
        }
      }
      if (charged !== undefined) {
        await this.close(generationId, charged.reservationId, pending, 'CONSUME');
      }
    } catch (error: unknown) {
      this.logger.warn(`settle: ${generationId} ${outcome} pending - ${(error as Error).message}`);
    }
  }

  /**
   * A retry of a job that was counted takes the allowance again; what the failed attempt still holds
   * goes back first. The key is stable per retry, so a double click holds one. Auth unreachable fails
   * open (ADR-110). The caller writes the hold together with the requeue.
   *
   * It is the allowance the job was made under: a conversion never costs an AI file, or the other way round. `seen`
   * are the holds from before the failed status was read; one another click added since is left alone.
   */
  async reserveForRetry(
    generationId: string,
    userId: string,
    retry: number,
    seen?: readonly PendingReservation[],
  ): Promise<FileAllowanceReservation> {
    const last = await this.repository.findReservationFeature(generationId);
    const feature = last?.feature ?? FILE_ALLOWANCE_FEATURE;
    const free = { allowed: true, reservationId: null, feature } as const;
    if (last === null) {
      return free;
    }
    const old = seen ?? (await this.open(generationId));
    await this.settle(generationId, 'RELEASE', old);
    // Auth did not take the old hold back, so the retry runs on it; or the file was delivered once and
    // only its rebuild failed, so its slot is already spent.
    const held = this.among(await this.open(generationId), old);
    if (
      held.length > 0 ||
      (await this.repository.countFlaggedEvents(generationId, 'delivered')) > 0
    ) {
      return free;
    }
    try {
      const decision = await this.post<FileAllowanceReservation>('reserve', {
        userId,
        feature,
        requestId: `file:${generationId}:retry:${String(retry)}`,
      });
      if (!decision.allowed) {
        return decision;
      }
      // Auth already counted this retry: a second hold could never be settled.
      return decision.existing === 'CONSUMED' ? free : { ...decision, feature };
    } catch (error: unknown) {
      this.logger.warn(`reserveForRetry: auth unreachable - ${(error as Error).message}`);
      return free;
    }
  }

  /**
   * Gives back the slot of a retry that did not queue the job; no file failed, so it is not counted as one. A second click shares the hold of the
   * first, which is then on the job's log and settles with the job. Never throws: auth-service frees a
   * hold nobody settles.
   */
  async releaseUnused(generationId: string, reservationId: string): Promise<void> {
    try {
      if (!(await this.repository.hasReservation(generationId, reservationId))) {
        await this.releaseAs('HANDED_OVER', reservationId);
      }
    } catch (error: unknown) {
      this.logger.warn(`releaseUnused: ${generationId} - ${(error as Error).message}`);
    }
  }

  private async marked(
    pending: readonly PendingReservation[],
    turnedAway: boolean | undefined,
  ): Promise<readonly PendingReservation[]> {
    if (turnedAway === undefined) {
      return pending;
    }
    for (const hold of pending) {
      if (hold.turnedAway !== turnedAway) {
        await this.repository.updateEventPayload(hold.eventId, {
          ...this.identity(hold),
          pending: true,
          delivered: hold.delivered,
          turnedAway,
        });
      }
    }
    return pending.map((hold) => ({ ...hold, turnedAway }));
  }

  private among(
    pending: readonly PendingReservation[],
    seen: readonly PendingReservation[] | undefined,
  ): readonly PendingReservation[] {
    const ids = seen === undefined ? null : new Set(seen.map((hold) => hold.reservationId));
    return ids === null ? pending : pending.filter((hold) => ids.has(hold.reservationId));
  }

  /** What an event keeps through every change of its hold. */
  private identity({ reservationId, feature }: PendingReservation): {
    reservationId: string;
    feature?: FileAllowanceFeature;
  } {
    return { reservationId, ...(feature === undefined ? {} : { feature }) };
  }

  /** Settles one hold with auth-service, then on every event that carries it. */
  private async close(
    generationId: string,
    reservationId: string,
    pending: readonly PendingReservation[],
    outcome: FileAllowanceOutcome,
    code?: string,
  ): Promise<void> {
    const isTurnedAway = pending.some(
      (hold) => hold.reservationId === reservationId && hold.turnedAway,
    );
    const answer =
      outcome === 'RELEASE'
        ? await this.releaseAs(isTurnedAway ? 'BUSY' : undefined, reservationId, code)
        : await this.post<FileAllowanceSettlement>('settle', { reservationId, outcome });
    if (outcome === 'CONSUME' && answer?.settled === false) {
      this.logger.warn(`settle: ${generationId} delivered, not counted now - its hold was closed`);
    }
    const delivered = outcome === 'CONSUME';
    for (const hold of pending.filter((one) => one.reservationId === reservationId)) {
      await this.repository.updateEventPayload(hold.eventId, {
        ...this.identity(hold),
        pending: false,
        outcome,
        delivered,
      });
    }
  }

  /**
   * An auth-service from before the reason or the code refuses the call: it is asked again with less, down to none,
   * since the hold must still be given back.
   */
  private async releaseAs(
    reason: 'BUSY' | 'HANDED_OVER' | undefined,
    reservationId: string,
    code?: string,
  ): Promise<FileAllowanceSettlement> {
    const base = { reservationId, outcome: 'RELEASE' };
    const because = reason === undefined ? {} : { reason };
    const bodies =
      code === undefined
        ? [{ ...base, ...because }]
        : [
            { ...base, ...because, code },
            { ...base, ...because },
          ];
    if (reason !== undefined) {
      bodies.push(base);
    }
    for (const [index, body] of bodies.entries()) {
      try {
        return await this.post<FileAllowanceSettlement>('settle', body);
      } catch (error: unknown) {
        const refused =
          axios.isAxiosError(error) && error.response?.status === HttpStatus.BAD_REQUEST;
        if (!refused || index === bodies.length - 1) {
          throw error;
        }
      }
    }
    return undefined;
  }

  private async post<T>(action: 'reserve' | 'settle', body: unknown): Promise<T> {
    return httpPost<T>(
      `${AppConfig.get().AUTH_SERVICE_URL}/api/v1/internal/quota/features/${action}`,
      body,
      {
        headers: { Authorization: buildInterServiceAuthHeader() },
      },
    );
  }
}
