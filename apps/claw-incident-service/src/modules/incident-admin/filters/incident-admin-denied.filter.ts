import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import type { Request } from 'express';

import { IncidentErrorFilter } from '../../../app/filters/incident-error.filter';
import { failureName } from '../../incident-guard/utilities/incident-unavailable.utility';
import { INCIDENT_AUDIT } from '../../incidents/constants/incident-tokens.constants';
import { IncidentAuditAction } from '../../incidents/enums/incident-audit-action.enum';
import type { IncidentAuditPort } from '../../incidents/types/incident-ports.types';
import { adminDeniedTarget, isForbidden } from '../utilities/incident-admin-denied.utility';

/**
 * A signed-in account that is not allowed on an admin route is answered like every other refusal, and the attempt is
 * written to the audit log (threat K03, ADV-025, ADV-216). The global role and permission guards refuse before the
 * controller runs, so the controller cannot write the row itself. The answer is sent first: a failed audit write is
 * logged and never changes it. Only the account id and the route pattern are written, never the URL or the body.
 */
@Catch()
@Injectable()
export class IncidentAdminDeniedFilter implements ExceptionFilter {
  private readonly logger = new Logger(IncidentAdminDeniedFilter.name);
  private readonly answer = new IncidentErrorFilter();

  constructor(@Inject(INCIDENT_AUDIT) private readonly audit: IncidentAuditPort) {}

  async catch(exception: unknown, host: ArgumentsHost): Promise<void> {
    this.answer.catch(exception, host);
    if (!isForbidden(exception)) return;
    const request = host.switchToHttp().getRequest<Request & { user?: { id?: unknown } }>();
    const actorId = request.user?.id;
    // No account means the token guard refused first: there is nobody to name.
    if (typeof actorId !== 'string' || actorId === '') return;
    try {
      await this.audit.record({
        actorId,
        action: IncidentAuditAction.ADMIN_DENIED,
        target: adminDeniedTarget(request.method, request.route),
      });
    } catch (error: unknown) {
      this.logger.error(`catch: denied-call audit write failed: ${failureName(error)}`);
    }
  }
}
