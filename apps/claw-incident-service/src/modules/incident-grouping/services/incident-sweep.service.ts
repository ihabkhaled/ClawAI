import { randomUUID } from 'node:crypto';

import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import {
  INCIDENT_CONFIG,
  INCIDENT_METRICS,
  INCIDENT_QUEUE,
} from '../../incidents/constants/incident-tokens.constants';
import { IncidentConfigKey } from '../../incidents/enums/incident-config-key.enum';
import { IncidentMetric } from '../../incidents/enums/incident-metric.enum';
import type {
  IncidentConfigPort,
  IncidentMetricsPort,
  IncidentQueuePort,
} from '../../incidents/types/incident-ports.types';
import { incidentSettingsRegistry } from '../../tunable-settings/settings/incident.settings';
import {
  INCIDENT_SWEEP_TICK_MS,
  MS_PER_DAY,
  MS_PER_MINUTE,
  MS_PER_SECOND,
} from '../constants/incident-sweep.constants';
import { IncidentRetentionRepository } from '../repositories/incident-retention.repository';
import { IncidentSweepLockRepository } from '../repositories/incident-sweep-lock.repository';
import type { IncidentScanPosition, IncidentSweepReport } from '../types/incident-grouping.types';

/**
 * Deletes events at their `expiresAt`, deletes counts and groups past their own retention, and queues again the events
 * no delivery grouped. The purge runs whatever the kill switches say: the retention promise holds while intake is off.
 *
 * Several replicas may run it: a Redis lock lets one work at a time, and every step is harmless when repeated. If
 * Redis cannot answer, the run is skipped and tried again a minute later, never run without the lock.
 */
@Injectable()
export class IncidentSweepService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(IncidentSweepService.name);
  private timer: ReturnType<typeof setInterval> | undefined;
  private running = false;
  private lastRunAt: number | null = null;

  constructor(
    private readonly retention: IncidentRetentionRepository,
    private readonly lock: IncidentSweepLockRepository,
    private readonly settings: CachedSettingsReader,
    @Inject(INCIDENT_CONFIG) private readonly config: IncidentConfigPort,
    @Inject(INCIDENT_QUEUE) private readonly queue: IncidentQueuePort,
    @Inject(INCIDENT_METRICS) private readonly metrics: IncidentMetricsPort,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.tick(), INCIDENT_SWEEP_TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Runs when the configured interval has passed. A failed run leaves it due, so the next tick tries again. */
  async tick(): Promise<void> {
    const interval =
      this.settings.get(incidentSettingsRegistry.settings.sweepIntervalMinutes) * MS_PER_MINUTE;
    const startedAt = Date.now();
    if (this.running || (this.lastRunAt !== null && startedAt - this.lastRunAt < interval)) return;
    this.running = true;
    try {
      await this.runLocked();
      this.lastRunAt = startedAt;
    } catch (error) {
      this.logger.error(
        `tick: sweep failed (${error instanceof Error ? error.name : 'unknown'}); it will run again`,
      );
    } finally {
      this.running = false;
    }
  }

  /** One bounded pass. Null when another replica holds the lock. */
  async runLocked(): Promise<IncidentSweepReport | null> {
    const ownerToken = randomUUID();
    const lockSeconds = this.settings.get(incidentSettingsRegistry.settings.sweepLockSeconds);
    if (!(await this.lock.acquire(ownerToken, lockSeconds))) {
      this.logger.debug('runLocked: another replica is sweeping');
      return null;
    }
    try {
      return await this.sweep(new Date());
    } finally {
      await this.release(ownerToken);
    }
  }

  private async sweep(now: Date): Promise<IncidentSweepReport> {
    const { settings } = incidentSettingsRegistry;
    const take = this.settings.get(settings.sweepBatchSize);
    const deadline =
      now.getTime() + this.settings.get(settings.sweepRunBudgetSeconds) * MS_PER_SECOND;
    const keysBefore = new Date(
      now.getTime() - this.settings.get(settings.inactiveKeyRetentionDays) * MS_PER_DAY,
    );
    const countsBefore = new Date(
      now.getTime() - this.settings.get(settings.counterRetentionDays) * MS_PER_DAY,
    );
    const purgedEvents = await this.drain(take, deadline, () =>
      this.retention.deleteExpiredEvents(now, take),
    );
    if (purgedEvents > 0) this.metrics.increment(IncidentMetric.EVENTS_PURGED, purgedEvents);
    const purgedCounters = await this.drain(take, deadline, () =>
      this.retention.deleteOldCounters(countsBefore, take),
    );
    const purgedIncidents = await this.drain(take, deadline, () =>
      this.retention.deleteOldIncidents(countsBefore, take),
    );
    // Replaced and revoked keys carry the account id; they go after their own retention, not with the account.
    const purgedKeys = await this.drain(take, deadline, () =>
      this.retention.deleteInactiveKeys(keysBefore, take),
    );
    const requeuedEvents = await this.requeue(now, take, deadline);
    const report = { purgedEvents, purgedCounters, purgedIncidents, purgedKeys, requeuedEvents };
    if (Object.values(report).some((count) => count > 0)) {
      this.logger.log(`sweep: ${JSON.stringify(report)}`);
    }
    return report;
  }

  /** Repeats a step until it comes back short, the time is up, or the step cap is reached. */
  private async drain(
    take: number,
    deadline: number,
    step: () => Promise<number>,
  ): Promise<number> {
    let total = 0;
    const maxSteps = this.settings.get(incidentSettingsRegistry.settings.sweepMaxSteps);
    for (let steps = 0; steps < maxSteps && Date.now() < deadline; steps += 1) {
      const handled = await step();
      total += handled;
      if (handled < take) return total;
    }
    this.logger.warn('drain: stopped at the run limit; the next run carries on');
    return total;
  }

  private async requeue(now: Date, take: number, deadline: number): Promise<number> {
    if (!(await this.config.isOn(IncidentConfigKey.GROUPING))) return 0;
    const waitMinutes = this.settings.get(incidentSettingsRegistry.settings.regroupAfterMinutes);
    const before = new Date(now.getTime() - waitMinutes * MS_PER_MINUTE);
    let position: IncidentScanPosition | null = null;
    return this.drain(take, deadline, async () => {
      const rows = await this.retention.findUngrouped(before, position, take);
      position = rows.at(-1) ?? position;
      if (rows.length > 0) await this.queue.announceStored(rows.map(({ eventId }) => eventId));
      return rows.length;
    });
  }

  private async release(ownerToken: string): Promise<void> {
    try {
      if (!(await this.lock.release(ownerToken))) {
        this.logger.warn('release: the lock was no longer ours');
      }
    } catch {
      this.logger.warn('release: failed; the lock ends by itself');
    }
  }
}
