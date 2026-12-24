import { Inject, Injectable, Logger } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import {
  INCIDENT_CONFIG,
  INCIDENT_METRICS,
} from '../../incidents/constants/incident-tokens.constants';
import { IncidentConfigKey } from '../../incidents/enums/incident-config-key.enum';
import { IncidentErrorCode } from '../../incidents/enums/incident-error-code.enum';
import { IncidentMetric } from '../../incidents/enums/incident-metric.enum';
import { IncidentOutcome } from '../../incidents/enums/incident-stored.enum';
import type {
  IncidentConfigPort,
  IncidentMetricsPort,
} from '../../incidents/types/incident-ports.types';
import { incidentException } from '../../incidents/utilities/incident-error.utility';
import { incidentSettingsRegistry } from '../../tunable-settings/settings/incident.settings';
import { INCIDENT_FEATURE_OVERFLOW } from '../constants/incident-grouping.constants';
import { incidentStoredMessageSchema } from '../dto/incident-stored-message.dto';
import { IncidentCardinalityRepository } from '../repositories/incident-cardinality.repository';
import { IncidentGroupingRepository } from '../repositories/incident-grouping.repository';
import type {
  IncidentGroup,
  IncidentGroupingEvent,
  IncidentPlacement,
} from '../types/incident-grouping.types';
import {
  addToIncidentGroups,
  computeIncidentIdentity,
  incidentFeatureKey,
  incidentIdentityKey,
  overflowIncidentIdentity,
  utcDay,
} from '../utilities/incident-fingerprint.utility';

/**
 * Turns stored events into incidents. It starts nothing else: no model, job, ticket or deploy reads this path.
 * Any failure is thrown, so the message is retried and then dead-lettered; events already grouped stay grouped.
 */
@Injectable()
export class IncidentGroupingService {
  private readonly logger = new Logger(IncidentGroupingService.name);

  constructor(
    private readonly events: IncidentGroupingRepository,
    private readonly cardinality: IncidentCardinalityRepository,
    private readonly settings: CachedSettingsReader,
    @Inject(INCIDENT_CONFIG) private readonly config: IncidentConfigPort,
    @Inject(INCIDENT_METRICS) private readonly metrics: IncidentMetricsPort,
  ) {}

  /** Returns how many events this delivery grouped; 0 for a duplicate delivery and while grouping is off. */
  async handle(message: unknown): Promise<number> {
    const parsed = incidentStoredMessageSchema.safeParse(message);
    if (!parsed.success) throw incidentException(IncidentErrorCode.REQUEST_INVALID);
    this.logger.debug(`handle: events=${String(parsed.data.eventIds.length)}`);
    if (!(await this.config.isOn(IncidentConfigKey.GROUPING))) {
      this.logger.debug('handle: grouping is off; the events wait for the sweeper');
      return 0;
    }
    const waiting = await this.events.findWaiting(parsed.data.eventIds);
    const groups = new Map<string, IncidentGroup>();
    for (const event of waiting) {
      addToIncidentGroups(groups, await this.place(event), event);
    }
    return this.applyAll([...groups.values()]);
  }

  /** The event's own group, or the overflow keys once its account opened too many that day. */
  private async place(event: IncidentGroupingEvent): Promise<IncidentPlacement> {
    const feature = incidentFeatureKey(event.eventType, event.extensionVersion);
    const featureKey = (await this.admit(event, feature)) ? feature : INCIDENT_FEATURE_OVERFLOW;
    if (event.outcome === IncidentOutcome.SUCCESS) return { incident: null, feature: featureKey };
    const identity = computeIncidentIdentity(event);
    const admitted = await this.admit(event, incidentIdentityKey(identity));
    return { incident: admitted ? identity : overflowIncidentIdentity(), feature: featureKey };
  }

  private async admit(event: IncidentGroupingEvent, key: string): Promise<boolean> {
    const admitted = await this.cardinality.admit(
      event.userId,
      utcDay(event.receivedAt),
      key,
      this.settings.get(incidentSettingsRegistry.settings.fingerprintsPerAccountPerDay),
    );
    if (admitted === null) throw incidentException(IncidentErrorCode.UNAVAILABLE);
    return admitted;
  }

  /** One failing group does not hold back the others; the retry then finds only the failed one waiting. */
  private async applyAll(groups: readonly IncidentGroup[]): Promise<number> {
    const groupedAt = new Date();
    let grouped = 0;
    let failed = 0;
    for (const group of groups) {
      try {
        grouped += await this.events.applyGroup(group, groupedAt);
      } catch (error) {
        failed += 1;
        this.logger.error(
          `applyAll: a group failed (${error instanceof Error ? error.name : 'unknown'})`,
        );
      }
    }
    if (grouped > 0) {
      this.metrics.increment(IncidentMetric.EVENTS_GROUPED, grouped);
      this.logger.log(`applyAll: grouped ${String(grouped)} event(s)`);
    }
    if (failed > 0) throw incidentException(IncidentErrorCode.UNAVAILABLE);
    return grouped;
  }
}
