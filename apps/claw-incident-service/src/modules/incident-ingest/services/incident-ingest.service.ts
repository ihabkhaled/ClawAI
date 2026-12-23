import { Inject, Injectable, Logger } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import {
  INCIDENT_CONFIG,
  INCIDENT_METRICS,
  INCIDENT_QUEUE,
} from '../../incidents/constants/incident-tokens.constants';
import { IncidentConfigKey } from '../../incidents/enums/incident-config-key.enum';
import { IncidentErrorCode } from '../../incidents/enums/incident-error-code.enum';
import { IncidentMetric, IncidentRefusalReason } from '../../incidents/enums/incident-metric.enum';
import { IncidentTrustStatus } from '../../incidents/enums/incident-stored.enum';
import type {
  IncidentBatchReceipt,
  IncidentEventToStore,
  IncidentStoreResult,
} from '../../incidents/types/incident-event.types';
import type {
  IncidentConfigPort,
  IncidentMetricsPort,
  IncidentQueuePort,
} from '../../incidents/types/incident-ports.types';
import { sha256Hex } from '../../incidents/utilities/incident-signature.utility';
import { incidentSettingsRegistry } from '../../tunable-settings/settings/incident.settings';
import { IncidentAuthenticityManager } from '../managers/incident-authenticity.manager';
import { IncidentBatchManager } from '../managers/incident-batch.manager';
import { IncidentEventRepository } from '../repositories/incident-event.repository';
import type { IncidentIngestRequest } from '../types/incident-ingest.types';
import { readRawBody } from '../utilities/incident-ingest-request.utility';
import { IncidentRefusalService } from './incident-refusal.service';

/**
 * `POST /incidents/events`, cheapest check first: size and type, token (the global guard), switches, budgets,
 * freshness, signature, nonce, contract, sanitizer, store, queue. It stores and announces ids. It starts nothing.
 */
@Injectable()
export class IncidentIngestService {
  private readonly logger = new Logger(IncidentIngestService.name);

  constructor(
    @Inject(INCIDENT_CONFIG) private readonly config: IncidentConfigPort,
    @Inject(INCIDENT_QUEUE) private readonly queue: IncidentQueuePort,
    @Inject(INCIDENT_METRICS) private readonly metrics: IncidentMetricsPort,
    private readonly settings: CachedSettingsReader,
    private readonly authenticity: IncidentAuthenticityManager,
    private readonly batches: IncidentBatchManager,
    private readonly events: IncidentEventRepository,
    private readonly refusals: IncidentRefusalService,
  ) {}

  async receive(request: IncidentIngestRequest): Promise<IncidentBatchReceipt> {
    const now = new Date();
    const bytes = await this.readBytes(request);
    await this.assertEnabled(request.userId);

    const batchHash = sha256Hex(bytes);
    const sender = await this.authenticity.authenticate(request, batchHash, now);
    const batch = await this.batches.read(bytes, sender, now);
    const rows = await this.batches.toRows(batch, sender, batchHash, now);

    const result = await this.refusals.orUnavailable('event store', () =>
      this.events.storeOnce(rows),
    );
    await this.announce(rows, result);
    this.logger.log(
      `receive: received=${String(rows.length)} stored=${String(result.storedIds.length)}`,
    );
    return {
      accepted: result.storedIds.length,
      duplicates: rows.length - result.storedIds.length,
    };
  }

  private async readBytes(request: IncidentIngestRequest): Promise<Buffer> {
    const bytes = readRawBody(request);
    if (bytes === null) {
      throw this.refusals.refuse(
        IncidentErrorCode.UNSUPPORTED_MEDIA_TYPE,
        IncidentRefusalReason.MEDIA_TYPE,
      );
    }
    const maxBytes = await this.refusals.orUnavailable('body limit setting', () =>
      this.settings.get(incidentSettingsRegistry.settings.maxBodyBytes),
    );
    if (bytes.byteLength > maxBytes) {
      throw this.refusals.refuse(IncidentErrorCode.BODY_TOO_LARGE, IncidentRefusalReason.TOO_LARGE);
    }
    return bytes;
  }

  /** Off and not enrolled give the same answer; only the metric tells them apart. */
  private async assertEnabled(userId: string): Promise<void> {
    const reason = await this.refusals.orUnavailable('intake switches', async () => {
      if (!(await this.config.isOn(IncidentConfigKey.INGEST))) {
        return IncidentRefusalReason.DISABLED;
      }
      // The uploads switch is what tells honest clients to stop sending; the intake enforces it here.
      if (!(await this.config.isOn(IncidentConfigKey.UPLOADS))) {
        return IncidentRefusalReason.UPLOADS_OFF;
      }
      return (await this.config.isEnrolled(userId)) ? null : IncidentRefusalReason.NOT_ENROLLED;
    });
    if (reason !== null) throw this.refusals.refuse(IncidentErrorCode.DISABLED, reason);
  }

  /** Only new and unsuspicious events are queued. A quarantined one waits in the store for an operator. */
  private async announce(
    rows: readonly IncidentEventToStore[],
    result: IncidentStoreResult,
  ): Promise<void> {
    // Reversed, so of two events with one id the first, which is the stored one, decides.
    const trustById = new Map(
      [...rows].reverse().map((row) => [row.event.event_id, row.text.trustStatus]),
    );
    const stored = result.storedIds.length;
    const validated = result.storedIds.filter(
      (id) => trustById.get(id) === IncidentTrustStatus.VALIDATED,
    );
    this.metrics.increment(IncidentMetric.BATCHES_ACCEPTED);
    this.metrics.increment(IncidentMetric.EVENTS_STORED, stored);
    this.metrics.increment(IncidentMetric.EVENTS_DUPLICATE, rows.length - stored);
    this.metrics.increment(IncidentMetric.EVENTS_MISMATCHED, result.mismatchedIds.length);
    this.metrics.increment(IncidentMetric.EVENTS_QUARANTINED, stored - validated.length);
    if (validated.length > 0) await this.queue.announceStored(validated);
  }
}
