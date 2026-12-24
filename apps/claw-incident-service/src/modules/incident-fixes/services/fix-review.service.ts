import { Inject, Injectable, Logger } from '@nestjs/common';

import { INCIDENT_AUDIT } from '../../incidents/constants/incident-tokens.constants';
import type { FixReviewDto } from '../../incidents/dto/incident-fix.dto';
import type { IncidentRowPageDto } from '../../incidents/dto/incident-page.dto';
import { IncidentAuditAction } from '../../incidents/enums/incident-audit-action.enum';
import { IncidentErrorCode } from '../../incidents/enums/incident-error-code.enum';
import { FixReviewDecision } from '../../incidents/enums/incident-fix.enum';
import { FixRequestState } from '../../incidents/enums/incident-stored.enum';
import type { FixRequestView } from '../../incidents/types/incident-fix.types';
import type {
  IncidentAuditPort,
  IncidentFixReviewPort,
} from '../../incidents/types/incident-ports.types';
import type { IncidentPage } from '../../incidents/types/incident-view.types';
import { incidentException } from '../../incidents/utilities/incident-error.utility';
import { toIncidentPage } from '../../incidents/utilities/incident-page.utility';
import { FixRequestRepository } from '../repositories/fix-request.repository';
import { toFixRequestView } from '../utilities/fix-request.utility';

/** The reviewer's side. Accepting a fix changes this record only: landing the diff stays a person's own step. */
@Injectable()
export class FixReviewService implements IncidentFixReviewPort {
  private readonly logger = new Logger(FixReviewService.name);

  constructor(
    private readonly repository: FixRequestRepository,
    @Inject(INCIDENT_AUDIT) private readonly audit: IncidentAuditPort,
  ) {}

  async list(actorId: string, page: IncidentRowPageDto): Promise<IncidentPage<FixRequestView>> {
    const position = page.cursor === undefined ? null : await this.repository.findById(page.cursor);
    if (page.cursor !== undefined && position === null) {
      throw incidentException(IncidentErrorCode.NOT_FOUND);
    }
    const rows = await this.repository.findPage(position, page.limit + 1);
    await this.audit.record({
      actorId,
      action: IncidentAuditAction.FIX_REQUESTS_LISTED,
      target: 'list',
    });
    return toIncidentPage(rows, page.limit, ({ id }) => id, toFixRequestView);
  }

  async review(actorId: string, id: string, dto: FixReviewDto): Promise<FixRequestView> {
    const accepted = dto.decision === FixReviewDecision.REVIEWED;
    const row = await this.repository.review({
      id,
      actorId,
      from: accepted
        ? [FixRequestState.PREPARED]
        : [FixRequestState.PREPARED, FixRequestState.PROPOSED, FixRequestState.CLAIMED],
      to: accepted ? FixRequestState.REVIEWED : FixRequestState.REJECTED,
      reason: dto.reason,
    });
    if (row === null) throw incidentException(IncidentErrorCode.FIX_STATE_CONFLICT);
    this.logger.log(`review: id=${id} state=${row.state}`);
    return toFixRequestView(row);
  }
}
