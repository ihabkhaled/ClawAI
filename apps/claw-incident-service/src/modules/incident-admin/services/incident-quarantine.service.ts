import { Inject, Injectable, Logger } from '@nestjs/common';

import {
  INCIDENT_AUDIT,
  INCIDENT_QUEUE,
  INCIDENT_SANITIZER,
} from '../../incidents/constants/incident-tokens.constants';
import type { IncidentEventPageDto } from '../../incidents/dto/incident-page.dto';
import { IncidentAuditAction } from '../../incidents/enums/incident-audit-action.enum';
import { IncidentErrorCode } from '../../incidents/enums/incident-error-code.enum';
import { IncidentTrustStatus } from '../../incidents/enums/incident-stored.enum';
import type {
  IncidentAuditPort,
  IncidentQueuePort,
  IncidentSanitizerPort,
} from '../../incidents/types/incident-ports.types';
import type { IncidentPage, QuarantinedEventView } from '../../incidents/types/incident-view.types';
import { incidentException } from '../../incidents/utilities/incident-error.utility';
import { toIncidentPage } from '../../incidents/utilities/incident-page.utility';
import { INCIDENT_LIST_AUDIT_TARGET } from '../constants/incident-admin.constants';
import { IncidentQuarantineRepository } from '../repositories/incident-quarantine.repository';
import type { QuarantineReleaseView } from '../types/incident-admin.types';
import { toQuarantinedEventView } from '../utilities/incident-admin-view.utility';

@Injectable()
export class IncidentQuarantineService {
  private readonly logger = new Logger(IncidentQuarantineService.name);

  constructor(
    private readonly repository: IncidentQuarantineRepository,
    @Inject(INCIDENT_AUDIT) private readonly audit: IncidentAuditPort,
    @Inject(INCIDENT_SANITIZER) private readonly sanitizer: IncidentSanitizerPort,
    @Inject(INCIDENT_QUEUE) private readonly queue: IncidentQueuePort,
  ) {}

  async list(
    actorId: string,
    page: IncidentEventPageDto,
  ): Promise<IncidentPage<QuarantinedEventView>> {
    this.logger.debug(`list: limit=${String(page.limit)}`);
    const position = page.cursor === undefined ? null : await this.repository.findOne(page.cursor);
    if (page.cursor !== undefined && position === null) {
      throw incidentException(IncidentErrorCode.NOT_FOUND);
    }
    const rows = await this.repository.findPage(position, page.limit + 1);
    await this.audit.record({
      actorId,
      action: IncidentAuditAction.QUARANTINE_LISTED,
      target: INCIDENT_LIST_AUDIT_TARGET,
    });
    return toIncidentPage(rows, page.limit, ({ eventId }) => eventId, toQuarantinedEventView);
  }

  async read(actorId: string, eventId: string): Promise<QuarantinedEventView> {
    this.logger.debug(`read: event=${eventId}`);
    const row = await this.repository.findOne(eventId);
    if (row === null) throw incidentException(IncidentErrorCode.NOT_FOUND);
    await this.audit.record({
      actorId,
      action: IncidentAuditAction.QUARANTINE_READ,
      target: eventId,
    });
    return toQuarantinedEventView(row);
  }

  /**
   * An operator's word is not enough: the stored text goes through the sanitizer again, and an event it still refuses
   * stays in quarantine. Both answers are audited with the reason. A released event is only put on the grouping queue.
   */
  async release(actorId: string, eventId: string, reason: string): Promise<QuarantineReleaseView> {
    const row = await this.repository.findOne(eventId);
    if (row === null) throw incidentException(IncidentErrorCode.NOT_FOUND);
    const text = this.sanitizer.sanitize({ message: row.sanitizedMessage, logTail: row.logTail });
    const decided = await this.repository.decide({
      eventId,
      text: { ...text, flags: [...new Set([...row.sanitizerFlags, ...text.flags])] },
      audit: (transaction) =>
        this.audit.record(
          {
            actorId,
            action: IncidentAuditAction.QUARANTINE_RELEASED,
            target: eventId,
            before: IncidentTrustStatus.QUARANTINED,
            after: text.trustStatus,
            reason,
          },
          transaction,
        ),
    });
    if (!decided) throw incidentException(IncidentErrorCode.NOT_FOUND);
    if (text.trustStatus === IncidentTrustStatus.VALIDATED) {
      await this.queue.announceStored([eventId]);
    }
    this.logger.log(`release: event=${eventId} result=${text.trustStatus}`);
    return { eventId, trustStatus: text.trustStatus, quarantineReason: text.quarantineReason };
  }
}
