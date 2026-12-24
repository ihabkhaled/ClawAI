import { timingSafeEqual } from 'node:crypto';

import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';

import { AppConfig } from '../../../app/config/app.config';
import { IncidentErrorCode } from '../../incidents/enums/incident-error-code.enum';
import { incidentException } from '../../incidents/utilities/incident-error.utility';
import { sha256Hex } from '../../incidents/utilities/incident-signature.utility';

/**
 * `Authorization: Service <INCIDENT_HEAL_TOKEN>`. A secret of its own, not the inter-service token: a stolen runner
 * secret opens these two routes and nothing else (ADR-229, separate credentials). No secret configured: nobody.
 */
@Injectable()
export class HealRunnerTokenGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const expected = AppConfig.get().INCIDENT_HEAL_TOKEN;
    const header = context
      .switchToHttp()
      .getRequest<{ headers: Record<string, string | undefined> }>().headers['authorization'];
    if (expected === undefined || header?.startsWith('Service ') !== true) {
      throw incidentException(IncidentErrorCode.UNAUTHORIZED);
    }
    // Both sides are hashed first, so the comparison takes the same time whatever the length.
    const same = timingSafeEqual(
      Buffer.from(sha256Hex(header.slice('Service '.length))),
      Buffer.from(sha256Hex(expected)),
    );
    if (!same) throw incidentException(IncidentErrorCode.UNAUTHORIZED);
    return true;
  }
}
