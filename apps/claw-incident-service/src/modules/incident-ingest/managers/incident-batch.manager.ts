import { type HttpException, Inject, Injectable } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { INCIDENT_BUDGETS } from '../../incidents/constants/incident-tokens.constants';
import {
  type IncidentBatchDto,
  incidentBatchSchema,
  type IncidentEventDto,
} from '../../incidents/dto/incident-event.dto';
import { IncidentErrorCode } from '../../incidents/enums/incident-error-code.enum';
import { IncidentConsentCategory } from '../../incidents/enums/incident-event-contract.enum';
import { IncidentRefusalReason } from '../../incidents/enums/incident-metric.enum';
import { IncidentSanitizerFlag } from '../../incidents/enums/incident-sanitizer-flag.enum';
import { IncidentTrustStatus } from '../../incidents/enums/incident-stored.enum';
import type {
  IncidentEventToStore,
  IncidentSender,
  SanitizedIncidentText,
} from '../../incidents/types/incident-event.types';
import type { IncidentBudgetPort } from '../../incidents/types/incident-ports.types';
import { sha256Hex } from '../../incidents/utilities/incident-signature.utility';
import { incidentSettingsRegistry } from '../../tunable-settings/settings/incident.settings';
import { MS_PER_DAY } from '../constants/incident-ingest.constants';
import { IncidentRefusalService } from '../services/incident-refusal.service';
import { IncidentSanitizerService } from '../services/incident-sanitizer.service';
import { dropSecretIdentifiers, identifierReasons } from '../utilities/event-identifiers.utility';
import {
  chargeableEventCount,
  claimedEventCount,
  isPlausibleObservation,
  withLowerCaseId,
} from '../utilities/incident-batch.utility';
import { firstReason } from '../utilities/quarantine-reason.utility';
import { parseStrictJson } from '../utilities/strict-json.utility';

/** From authenticated bytes to rows: strict JSON, the event budget, the contract, then the sanitizer. */
@Injectable()
export class IncidentBatchManager {
  constructor(
    @Inject(INCIDENT_BUDGETS) private readonly budgets: IncidentBudgetPort,
    private readonly settings: CachedSettingsReader,
    private readonly sanitizer: IncidentSanitizerService,
    private readonly refusals: IncidentRefusalService,
  ) {}

  /** The batch is charged before it is judged, so a batch of bad events is not free (ADV-060). */
  async read(bytes: Buffer, sender: IncidentSender, now: Date): Promise<IncidentBatchDto> {
    const parsed = parseStrictJson(bytes);
    const claimed = claimedEventCount(parsed);
    await this.refusals.charge('event budget', () =>
      this.budgets.consumeEvents({
        userId: sender.userId,
        eventCount: chargeableEventCount(claimed),
      }),
    );
    const { maxEvents, skewSeconds } = await this.limits();
    // Counted before the schema looks at a single event (ADV-058).
    if (!parsed.ok || claimed > maxEvents) throw this.invalid();
    const batch = incidentBatchSchema.safeParse(parsed.value);
    if (!batch.success) throw this.invalid();
    if (batch.data.installation_id.toLowerCase() !== sender.installationId.toLowerCase()) {
      throw this.refusals.unauthorized(IncidentRefusalReason.UNKNOWN_KEY);
    }
    const isPlausible = batch.data.events.every((event) =>
      isPlausibleObservation(event.observed_at, now.getTime(), skewSeconds),
    );
    if (!isPlausible) throw this.invalid();
    return batch.data;
  }

  /** The retention setting is read inside the refusal wrapper: a setting that cannot be read is the 503, not a 500. */
  async toRows(
    batch: IncidentBatchDto,
    sender: IncidentSender,
    batchHash: string,
    receivedAt: Date,
  ): Promise<IncidentEventToStore[]> {
    const retentionDays = await this.refusals.orUnavailable('event retention setting', () =>
      this.settings.get(incidentSettingsRegistry.settings.eventRetentionDays),
    );
    const expiresAt = new Date(receivedAt.getTime() + retentionDays * MS_PER_DAY);
    return batch.events.map((received) => {
      const event = withLowerCaseId(received);
      return {
        event: dropSecretIdentifiers(event),
        sender,
        text: this.clean(event),
        contentHash: sha256Hex(JSON.stringify(event)),
        batchHash,
        receivedAt,
        expiresAt,
      };
    });
  }

  private clean(event: IncidentEventDto): SanitizedIncidentText {
    const mayKeepLogTail =
      event.consent_category === IncidentConsentCategory.DIAGNOSTICS_WITH_LOG_TAIL;
    const isLogTailDropped = event.log_tail !== undefined && !mayKeepLogTail;
    const text = this.sanitizer.sanitize({
      message: event.message ?? null,
      logTail: mayKeepLogTail ? (event.log_tail ?? null) : null,
    });
    const quarantineReason = firstReason([
      ...(text.quarantineReason === null ? [] : [text.quarantineReason]),
      ...identifierReasons(event),
    ]);
    return {
      ...text,
      flags: isLogTailDropped
        ? [...text.flags, IncidentSanitizerFlag.LOG_TAIL_DROPPED]
        : text.flags,
      trustStatus:
        quarantineReason === null ? IncidentTrustStatus.VALIDATED : IncidentTrustStatus.QUARANTINED,
      quarantineReason,
    };
  }

  private async limits(): Promise<{ maxEvents: number; skewSeconds: number }> {
    const { settings } = incidentSettingsRegistry;
    return this.refusals.orUnavailable('batch limit settings', () => ({
      maxEvents: this.settings.get(settings.maxEventsPerBatch),
      skewSeconds: this.settings.get(settings.signatureSkewSeconds),
    }));
  }

  private invalid(): HttpException {
    return this.refusals.refuse(IncidentErrorCode.REQUEST_INVALID, IncidentRefusalReason.SCHEMA);
  }
}
