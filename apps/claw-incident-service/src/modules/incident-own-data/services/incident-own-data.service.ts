import { Inject, Injectable, Logger } from '@nestjs/common';

import { INCIDENT_AUDIT, INCIDENT_KEYS } from '../../incidents/constants/incident-tokens.constants';
import type { IncidentEventPageDto } from '../../incidents/dto/incident-page.dto';
import { IncidentAuditAction } from '../../incidents/enums/incident-audit-action.enum';
import { IncidentErrorCode } from '../../incidents/enums/incident-error-code.enum';
import type {
  IncidentAuditPort,
  IncidentKeyPort,
} from '../../incidents/types/incident-ports.types';
import type {
  IncidentPage,
  OwnIncidentDeletionView,
  OwnIncidentEventView,
} from '../../incidents/types/incident-view.types';
import { incidentException } from '../../incidents/utilities/incident-error.utility';
import { toIncidentPage } from '../../incidents/utilities/incident-page.utility';
import { INCIDENT_OWN_DATA_AUDIT_TARGET } from '../constants/incident-own-data.constants';
import { userDeletedEventSchema } from '../dto/user-deleted-event.dto';
import { IncidentOwnDataRepository } from '../repositories/incident-own-data.repository';
import { toOwnIncidentEventView } from '../utilities/own-incident-view.utility';

/**
 * What an account sent, and its removal. No kill switch covers these routes: a user may read and delete their data
 * also while intake is off.
 */
@Injectable()
export class IncidentOwnDataService {
  private readonly logger = new Logger(IncidentOwnDataService.name);

  constructor(
    private readonly repository: IncidentOwnDataRepository,
    @Inject(INCIDENT_AUDIT) private readonly audit: IncidentAuditPort,
    @Inject(INCIDENT_KEYS) private readonly keys: IncidentKeyPort,
  ) {}

  async list(
    userId: string,
    page: IncidentEventPageDto,
  ): Promise<IncidentPage<OwnIncidentEventView>> {
    this.logger.debug(`list: limit=${String(page.limit)}`);
    const position =
      page.cursor === undefined ? null : await this.repository.findPosition(userId, page.cursor);
    if (page.cursor !== undefined && position === null) {
      throw incidentException(IncidentErrorCode.NOT_FOUND);
    }
    const rows = await this.repository.findPage(userId, position, page.limit + 1);
    return toIncidentPage(rows, page.limit, ({ eventId }) => eventId, toOwnIncidentEventView);
  }

  async deleteAll(userId: string): Promise<OwnIncidentDeletionView> {
    const deletedEvents = await this.repository.deleteEvents(userId, (transaction, count) =>
      this.audit.record(
        {
          actorId: userId,
          action: IncidentAuditAction.OWN_DATA_DELETED,
          target: INCIDENT_OWN_DATA_AUDIT_TARGET,
          after: String(count),
        },
        transaction,
      ),
    );
    this.logger.log(`deleteAll: deleted ${String(deletedEvents)} event(s)`);
    return { deletedEvents };
  }

  /** Account erasure. Repeats are harmless; any failure is thrown so the durable event is delivered again. */
  async eraseAccount(event: unknown): Promise<void> {
    const parsed = userDeletedEventSchema.safeParse(event);
    if (!parsed.success) throw incidentException(IncidentErrorCode.REQUEST_INVALID);
    const { userId } = parsed.data;
    // The keys first: without one, no new event of this account can be accepted.
    const keys = await this.keys.deleteAllForUser(userId);
    const events = await this.repository.eraseAccount(userId);
    if (!(await this.repository.removeEnrolment(userId))) {
      throw incidentException(IncidentErrorCode.VERSION_CONFLICT);
    }
    this.logger.log(`eraseAccount: deleted ${String(events)} event(s) and ${String(keys)} key(s)`);
  }
}
