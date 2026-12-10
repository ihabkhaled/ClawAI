import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';

import {
  SCANNER_ALERT_EMPTY_TRACK,
  SCANNER_ALERT_MAX_ATTEMPTS,
  SCANNER_ALERT_RETRY_MS,
  SCANNER_ALERT_TARGETS,
  SCANNER_ALERT_TICK_MS,
} from '../constants/scanner-alert.constants';
import { ScannerNotice } from '../enums/scanner-notice.enum';
import { ScannerNoticeManager } from '../managers/scanner-notice.manager';
import { type ServiceHealthResult } from '../types/health.types';
import { type ScannerAlertState, type ScannerAlertTarget } from '../types/scanner-alert.types';
import {
  dueScannerNotice,
  readScannerRow,
  trackScannerReading,
} from '../utilities/scanner-alert.utility';
import { HealthSnapshotService } from './health-snapshot.service';

/**
 * Watches the virus scanner rows of the shared health snapshot and mails the
 * operator when one stays down, and again when it recovers (ADR-268). No alert
 * manager exists in this stack, so the evaluation lives here.
 */
@Injectable()
export class ScannerAlertService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ScannerAlertService.name);
  private readonly states = new Map<string, ScannerAlertState>();
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly snapshots: HealthSnapshotService,
    private readonly notices: ScannerNoticeManager,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.tick(), SCANNER_ALERT_TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** One evaluation. Never overlaps itself and never throws. */
  async tick(now: number = Date.now()): Promise<void> {
    if (this.running) {
      return;
    }
    this.running = true;
    try {
      const { health } = await this.snapshots.current(now);
      for (const target of SCANNER_ALERT_TARGETS) {
        await this.evaluate(target, health.services, now);
      }
    } catch (error: unknown) {
      this.logger.warn(`tick: failed (${(error as Error).name})`);
    } finally {
      this.running = false;
    }
  }

  private async evaluate(
    target: ScannerAlertTarget,
    services: readonly ServiceHealthResult[],
    now: number,
  ): Promise<void> {
    const isUp = readScannerRow(target, services);
    if (isUp === null) {
      return;
    }
    const state = this.stateFor(target.row);
    state.track = trackScannerReading(state.track, isUp, now);
    const notice = dueScannerNotice(state.track, isUp, now);
    if (notice === null || notice === state.delivered) {
      return;
    }
    if (notice !== state.attempted) {
      Object.assign(state, { attempted: notice, attempts: 0, retryAtMs: 0 });
    }
    if (now < state.retryAtMs) {
      return;
    }
    await this.attempt(target, state, notice, now);
  }

  private async attempt(
    target: ScannerAlertTarget,
    state: ScannerAlertState,
    notice: ScannerNotice,
    now: number,
  ): Promise<void> {
    const settled = await this.notices.deliver({
      target,
      notice,
      downSinceMs: state.track.downSinceMs,
      upSinceMs: state.track.upSinceMs,
      sentDownHere: state.delivered === ScannerNotice.DOWN,
      nowMs: now,
    });
    state.attempts += 1;
    state.retryAtMs = now + SCANNER_ALERT_RETRY_MS;
    if (settled) {
      state.delivered = notice;
    } else if (state.attempts >= SCANNER_ALERT_MAX_ATTEMPTS) {
      this.logger.error(`scanner alert: gave up on the ${notice} notice for ${target.row}`);
      state.delivered = notice;
    }
  }

  private stateFor(row: string): ScannerAlertState {
    let state = this.states.get(row);
    if (state === undefined) {
      state = {
        track: SCANNER_ALERT_EMPTY_TRACK,
        delivered: null,
        attempted: null,
        attempts: 0,
        retryAtMs: 0,
      };
      this.states.set(row, state);
    }
    return state;
  }
}
